import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import {
  getPresetFrameSpec,
  clampCustomSize,
  type CustomFrameSize,
  type ArtifactPreset,
  type BoardAppPayload,
  type BoardManifest,
  type BoardPage,
  type CommentPin,
  type DeviceKind,
  type ReferenceEntry,
  type StickyEntry,
  type StyleOverrideEntry,
  type TokenOverrideEntry,
  type TrashedVariantEntry,
  type VariantEntry,
} from './types.js';
import {
  DESIGN_LIBRARY_PROJECTS_DIR,
  DESIGN_LIBRARY_ROOT,
  createLibraryProject,
  hideProjectFromLibrary,
  listLibrarySummary,
  loadLibraryRegistry,
  loadLibraryUpstreams,
  registerProjectInLibrary,
  saveKitOrPatternFile,
  setLibraryProjectMeta,
} from './library.js';
import { buildMobileMockupShowcaseHtml } from './mobile-mockup-page.js';
import { buildZip, killExportChromes, withExportChrome } from './export-png.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const APP_URI = 'ui://design-board/app.html';
const APP_HTML_PATH = process.env.DESIGN_BOARD_HTML || path.join(__dirname, 'index.html');
const OVERLAY_JS_PATH = path.join(__dirname, 'overlay.js');

const dataDirArg = process.argv.find((a) => a.startsWith('--data_dir='));
const PLUGIN_DATA_DIR = dataDirArg
  ? dataDirArg.slice('--data_dir='.length)
  : path.join(__dirname, '.data');

fs.mkdirSync(PLUGIN_DATA_DIR, { recursive: true });
const ACTIVE_WS_FILE = path.join(PLUGIN_DATA_DIR, 'active-workspace.json');

let boundPort = 4580;
let activeUpstreamOrigin = 'http://127.0.0.1:4173';
const upstreamByVariant = new Map<string, string>();
const upstreamByProject = new Map<string, string>();

const sseClients = new Map<string, Set<http.ServerResponse>>();
const projectPreviewWatchers = new Map<string, fs.FSWatcher[]>();
const MANAGED_UPSTREAMS_FILE = path.join(PLUGIN_DATA_DIR, 'managed-upstreams.json');
const HTTP_OWNER_FILE = path.join(PLUGIN_DATA_DIR, 'http-server.json');
const CHROME_MAC_BIN = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const LSOF_BIN = fs.existsSync('/usr/sbin/lsof') ? '/usr/sbin/lsof' : 'lsof';
const UPSTREAM_IDLE_TIMEOUT_MS = 10 * 60 * 1000;
const UPSTREAM_SWEEP_INTERVAL_MS = 15_000;

interface ManagedUpstreamEntry {
  pid: number;
  cmdMatch: string;
  lastActiveMs: number;
}

const managedUpstreams = new Map<string, ChildProcess>();
const inFlightUpstreamStarts = new Map<string, Promise<boolean>>();
const lastUpstreamActivityMs = new Map<string, number>();

interface HeadlessCaptureJob {
  key: string;
  projectDir: string;
  variantId: string;
  device: DeviceKind;
  url: string;
  width: number;
  height: number;
}

const headlessQueue: HeadlessCaptureJob[] = [];
const queuedCaptureKeys = new Set<string>();
let headlessWorkerRunning = false;
let activeHeadlessProc: ChildProcess | null = null;

function getTotalOpenBoardTabs(): number {
  let count = 0;
  for (const subs of sseClients.values()) {
    count += subs.size;
  }
  return count;
}

function readManagedPidMap(): Record<string, ManagedUpstreamEntry> {
  try {
    if (fs.existsSync(MANAGED_UPSTREAMS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(MANAGED_UPSTREAMS_FILE, 'utf8')) as Record<
        string,
        Partial<ManagedUpstreamEntry>
      >;
      const out: Record<string, ManagedUpstreamEntry> = {};
      for (const [origin, info] of Object.entries(parsed)) {
        if (info && typeof info.pid === 'number' && info.pid > 1) {
          out[origin] = {
            pid: info.pid,
            cmdMatch: typeof info.cmdMatch === 'string' ? info.cmdMatch : '',
            lastActiveMs:
              typeof info.lastActiveMs === 'number' && info.lastActiveMs > 0
                ? info.lastActiveMs
                : Date.now(),
          };
        }
      }
      return out;
    }
  } catch {
    // ignore
  }
  return {};
}

function writeManagedPidMap(map: Record<string, ManagedUpstreamEntry>): void {
  try {
    if (Object.keys(map).length === 0) {
      if (fs.existsSync(MANAGED_UPSTREAMS_FILE)) fs.unlinkSync(MANAGED_UPSTREAMS_FILE);
    } else {
      fs.writeFileSync(MANAGED_UPSTREAMS_FILE, JSON.stringify(map, null, 2), 'utf8');
    }
  } catch {
    // ignore
  }
}

function isPidMatchingCommand(pid: number, cmdMatch: string): boolean {
  if (!pid || pid <= 1) return false;
  try {
    const out = execFileSync('/bin/ps', ['-p', String(pid), '-o', 'command='], {
      encoding: 'utf8',
      timeout: 1000,
    }).trim();
    return Boolean(out && (!cmdMatch || out.includes(cmdMatch)));
  } catch {
    return false;
  }
}

function getLivePpid(pid: number): number {
  try {
    const out = execFileSync('/bin/ps', ['-p', String(pid), '-o', 'ppid='], {
      encoding: 'utf8',
      timeout: 1000,
    }).trim();
    return Number(out) || 0;
  } catch {
    return 0;
  }
}

function killManagedPidSafely(pid: number, cmdMatch: string): void {
  if (isPidMatchingCommand(pid, cmdMatch)) {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // already exited
    }
  }
}

function touchUpstreamActivity(rawOrigin: string): void {
  const cleanOrigin = rawOrigin.replace(/\/+$/, '');
  const rules = loadLibraryUpstreams();
  if (!rules.some((r) => r.origin.replace(/\/+$/, '') === cleanOrigin)) {
    return;
  }
  const now = Date.now();
  lastUpstreamActivityMs.set(cleanOrigin, now);
  const saved = readManagedPidMap();
  if (saved[cleanOrigin]) {
    saved[cleanOrigin].lastActiveMs = now;
    writeManagedPidMap(saved);
  }
}

function adoptExistingUpstreams(): void {
  const rules = loadLibraryUpstreams();
  if (rules.length === 0) return;
  const saved = readManagedPidMap();
  let changed = false;

  for (const rule of rules) {
    const cleanOrigin = rule.origin.replace(/\/+$/, '');
    const cmdMatch = rule.command[1] || rule.command[0] || '';
    if (!cmdMatch) continue;
    try {
      const u = new URL(cleanOrigin);
      const port = Number(u.port);
      if (!port) continue;
      const out = execFileSync(LSOF_BIN, ['-t', '-nP', `-iTCP:${port}`, '-sTCP:LISTEN'], {
        encoding: 'utf8',
        timeout: 1200,
      }).trim();
      const pid = Number(out.split(/\s+/)[0] || 0);
      if (pid > 1 && isPidMatchingCommand(pid, cmdMatch)) {
        const existing = saved[cleanOrigin];
        const lastActiveMs =
          lastUpstreamActivityMs.get(cleanOrigin) ||
          (existing && existing.pid === pid ? existing.lastActiveMs : Date.now());
        lastUpstreamActivityMs.set(cleanOrigin, lastActiveMs);
        if (!existing || existing.pid !== pid) {
          saved[cleanOrigin] = { pid, cmdMatch, lastActiveMs };
          changed = true;
        }
      } else if (saved[cleanOrigin] && !isPidMatchingCommand(saved[cleanOrigin].pid, cmdMatch)) {
        delete saved[cleanOrigin];
        lastUpstreamActivityMs.delete(cleanOrigin);
        changed = true;
      }
    } catch {
      if (saved[cleanOrigin] && !isPidMatchingCommand(saved[cleanOrigin].pid, cmdMatch)) {
        delete saved[cleanOrigin];
        lastUpstreamActivityMs.delete(cleanOrigin);
        changed = true;
      }
    }
  }

  if (changed) {
    writeManagedPidMap(saved);
  }
}

function stopAllManagedUpstreams(): void {
  const saved = readManagedPidMap();
  for (const [origin, child] of managedUpstreams.entries()) {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
    managedUpstreams.delete(origin);
    lastUpstreamActivityMs.delete(origin);
    delete saved[origin];
  }
  for (const [origin, info] of Object.entries(saved)) {
    killManagedPidSafely(info.pid, info.cmdMatch);
    lastUpstreamActivityMs.delete(origin);
    delete saved[origin];
  }
  writeManagedPidMap({});
}

function sweepIdleUpstreams(): void {
  if (headlessWorkerRunning || headlessQueue.length > 0) return;
  adoptExistingUpstreams();
  const saved = readManagedPidMap();
  const now = Date.now();
  let changed = false;

  const trackedOrigins = new Set<string>([
    ...managedUpstreams.keys(),
    ...Object.keys(saved),
  ]);

  for (const origin of trackedOrigins) {
    const info = saved[origin];
    const lastMs = lastUpstreamActivityMs.get(origin) ?? info?.lastActiveMs ?? now;
    if (now - lastMs < UPSTREAM_IDLE_TIMEOUT_MS) continue;

    const child = managedUpstreams.get(origin);
    if (child) {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
      managedUpstreams.delete(origin);
    }
    if (info) {
      killManagedPidSafely(info.pid, info.cmdMatch);
      delete saved[origin];
      changed = true;
    }
    lastUpstreamActivityMs.delete(origin);
  }

  if (changed) {
    writeManagedPidMap(saved);
  }
}

adoptExistingUpstreams();
const upstreamSweepTimer = setInterval(sweepIdleUpstreams, UPSTREAM_SWEEP_INTERVAL_MS);
upstreamSweepTimer.unref();

function isOriginListening(originUrl: string, timeoutMs = 350): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const u = new URL(originUrl);
      const port = Number(u.port) || (u.protocol === 'https:' ? 443 : 80);
      const host = u.hostname || '127.0.0.1';
      const sock = net.connect({ host, port });
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        sock.destroy();
        resolve(ok);
      };
      sock.setTimeout(timeoutMs);
      sock.once('connect', () => finish(true));
      sock.once('timeout', () => finish(false));
      sock.once('error', () => finish(false));
    } catch {
      resolve(false);
    }
  });
}

async function ensureUpstreamForOrigin(rawOrigin: string): Promise<boolean> {
  const cleanOrigin = rawOrigin.replace(/\/+$/, '');
  touchUpstreamActivity(cleanOrigin);

  // Never start a duplicate if port is already listening!
  if (await isOriginListening(cleanOrigin)) {
    adoptExistingUpstreams();
    touchUpstreamActivity(cleanOrigin);
    return true;
  }

  const inflight = inFlightUpstreamStarts.get(cleanOrigin);
  if (inflight) return inflight;

  const startPromise = (async (): Promise<boolean> => {
    try {
      if (await isOriginListening(cleanOrigin)) {
        adoptExistingUpstreams();
        touchUpstreamActivity(cleanOrigin);
        return true;
      }
      const rules = loadLibraryUpstreams();
      const rule = rules.find((r) => r.origin.replace(/\/+$/, '') === cleanOrigin);
      if (!rule || !fs.existsSync(rule.cwd) || rule.command.length === 0) {
        return false;
      }

      const child = spawn(rule.command[0], rule.command.slice(1), {
        cwd: rule.cwd,
        stdio: 'ignore',
        detached: false,
        env: {
          ...process.env,
          PATH: `/opt/homebrew/bin:/usr/local/bin:/usr/sbin:/sbin:${process.env.PATH || '/usr/bin:/bin'}`,
        },
      });

      const cmdMatch = rule.command[1] || rule.command[0];
      const now = Date.now();
      managedUpstreams.set(cleanOrigin, child);
      lastUpstreamActivityMs.set(cleanOrigin, now);
      if (child.pid) {
        const pidMap = readManagedPidMap();
        pidMap[cleanOrigin] = { pid: child.pid, cmdMatch, lastActiveMs: now };
        writeManagedPidMap(pidMap);
      }

      child.once('exit', () => {
        if (managedUpstreams.get(cleanOrigin) === child) {
          managedUpstreams.delete(cleanOrigin);
        }
        const pidMap = readManagedPidMap();
        if (pidMap[cleanOrigin]?.pid === child.pid) {
          delete pidMap[cleanOrigin];
          writeManagedPidMap(pidMap);
        }
      });

      const deadline = Date.now() + 4000;
      while (Date.now() < deadline) {
        if (await isOriginListening(cleanOrigin, 250)) {
          touchUpstreamActivity(cleanOrigin);
          return true;
        }
        await new Promise((r) => setTimeout(r, 90));
      }
      return await isOriginListening(cleanOrigin, 300);
    } catch {
      return false;
    } finally {
      inFlightUpstreamStarts.delete(cleanOrigin);
    }
  })();

  inFlightUpstreamStarts.set(cleanOrigin, startPromise);
  return startPromise;
}

function resolveLocalUrlSourceFile(projectDir: string, variantUrl: string): string | null {
  try {
    const parsed = new URL(variantUrl);
    const baseFile = path.basename(decodeURIComponent(parsed.pathname));
    if (!baseFile || baseFile === '/' || baseFile.includes('..')) return null;
    const { boardDir } = getBoardPaths(projectDir);
    const candidates = [
      path.join(boardDir, 'preview', baseFile),
      path.join(projectDir, 'design', baseFile),
    ];
    for (const cand of candidates) {
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
        return cand;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function enqueueHeadlessCapture(
  projectDir: string,
  variant: VariantEntry,
  device: DeviceKind
): void {
  if (!variant.url) return;
  const key = `${projectDir}::${variant.id}::${device}`;
  if (queuedCaptureKeys.has(key)) return;
  const spec = getPresetFrameSpec(variant.preset, device, variant);
  queuedCaptureKeys.add(key);
  headlessQueue.push({
    key,
    projectDir,
    variantId: variant.id,
    device,
    url: variant.url,
    width: spec.width,
    height: spec.height,
  });
  void drainHeadlessPreviewQueue();
}

function checkAndEnqueueStaleUrlPreviews(projectDir: string, manifest: BoardManifest): void {
  if (getTotalOpenBoardTabs() === 0) return;
  const { previewsDir } = getBoardPaths(projectDir);
  for (const v of manifest.variants) {
    if (v.kind !== 'url' || !v.url) continue;
    const srcFile = resolveLocalUrlSourceFile(projectDir, v.url);
    let srcMtimeMs = 0;
    if (srcFile) {
      try {
        srcMtimeMs = fs.statSync(srcFile).mtimeMs;
      } catch {
        srcMtimeMs = 0;
      }
    }

    if (v.devices === 'both' || v.devices === 'desktop') {
      const dJpg = path.join(previewsDir, `${v.id}-desktop.jpg`);
      const dMissing = !v.previewDesktopUrl || !fs.existsSync(dJpg);
      const dStale =
        srcMtimeMs > 0 && (!v.previewDesktopAt || srcMtimeMs > Date.parse(v.previewDesktopAt) + 500);
      if (dMissing || dStale) {
        enqueueHeadlessCapture(projectDir, v, 'desktop');
      }
    }

    if (v.devices === 'both' || v.devices === 'mobile') {
      const mJpg = path.join(previewsDir, `${v.id}-mobile.jpg`);
      const mMissing = !v.previewMobileUrl || !fs.existsSync(mJpg);
      const mStale =
        srcMtimeMs > 0 && (!v.previewMobileAt || srcMtimeMs > Date.parse(v.previewMobileAt) + 500);
      if (mMissing || mStale) {
        enqueueHeadlessCapture(projectDir, v, 'mobile');
      }
    }
  }
}

async function drainHeadlessPreviewQueue(): Promise<void> {
  if (headlessWorkerRunning || headlessQueue.length === 0) return;
  if (!fs.existsSync(CHROME_MAC_BIN)) {
    headlessQueue.length = 0;
    queuedCaptureKeys.clear();
    return;
  }

  headlessWorkerRunning = true;

  const profileDir = path.join(PLUGIN_DATA_DIR, `.headless-profile-${process.pid}`);
  fs.mkdirSync(profileDir, { recursive: true });

  let proc: ChildProcess | null = null;
  let ws: WebSocket | null = null;

  try {
    proc = spawn(
      CHROME_MAC_BIN,
      [
        '--headless=new',
        '--remote-debugging-port=0',
        `--user-data-dir=${profileDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-gpu',
        '--disable-extensions',
        '--disable-background-networking',
        '--disable-sync',
        '--mute-audio',
        '--hide-scrollbars',
        'about:blank',
      ],
      { stdio: ['ignore', 'ignore', 'pipe'], detached: false }
    );
    activeHeadlessProc = proc;

    const wsUrl = await new Promise<string>((resolve, reject) => {
      let stderrBuf = '';
      const timer = setTimeout(() => reject(new Error('Headless Chrome DevTools timeout')), 6500);
      proc?.stderr?.on('data', (chunk: Buffer) => {
        stderrBuf += chunk.toString('utf8');
        const m = stderrBuf.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[^\r\n]+)/);
        if (m?.[1]) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      });
      proc?.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Headless Chrome exited early (${code})`));
      });
    });

    ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP WebSocket open timeout')), 4000);
      ws!.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      });
      ws!.addEventListener('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    let nextCmdId = 1;
    const pendingCmds = new Map<
      number,
      { resolve: (val: Record<string, unknown>) => void; reject: (err: Error) => void }
    >();

    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as {
          id?: number;
          result?: Record<string, unknown>;
          error?: { message?: string };
        };
        if (msg.id && pendingCmds.has(msg.id)) {
          const entry = pendingCmds.get(msg.id)!;
          pendingCmds.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(msg.error.message || 'CDP error'));
          } else {
            entry.resolve(msg.result || {});
          }
        }
      } catch {
        // ignore
      }
    });

    const sendCdp = (
      method: string,
      params: Record<string, unknown> = {},
      sessionId?: string
    ): Promise<Record<string, unknown>> =>
      new Promise((resolve, reject) => {
        if (!ws || ws.readyState !== WebSocket.OPEN) {
          reject(new Error('CDP WebSocket closed'));
          return;
        }
        const id = nextCmdId++;
        const timer = setTimeout(() => {
          if (pendingCmds.has(id)) {
            pendingCmds.delete(id);
            reject(new Error(`CDP timeout: ${method}`));
          }
        }, 14000);
        pendingCmds.set(id, {
          resolve: (val) => {
            clearTimeout(timer);
            resolve(val);
          },
          reject: (err) => {
            clearTimeout(timer);
            reject(err);
          },
        });
        const payload: Record<string, unknown> = { id, method, params };
        if (sessionId) payload.sessionId = sessionId;
        ws.send(JSON.stringify(payload));
      });

    while (headlessQueue.length > 0) {
      const job = headlessQueue.shift()!;
      queuedCaptureKeys.delete(job.key);

      try {
        const parsedOrigin = new URL(job.url).origin;
        await ensureUpstreamForOrigin(parsedOrigin);

        const created = await sendCdp('Target.createTarget', { url: 'about:blank' });
        const targetId = String(created.targetId || '');
        if (!targetId) continue;

        try {
          const attached = await sendCdp('Target.attachToTarget', { targetId, flatten: true });
          const sessionId = String(attached.sessionId || '');
          await sendCdp('Page.enable', {}, sessionId);
          await sendCdp(
            'Emulation.setDeviceMetricsOverride',
            {
              width: job.width,
              height: job.height,
              deviceScaleFactor: 2,
              mobile: job.device === 'mobile',
            },
            sessionId
          );
          await sendCdp('Page.navigate', { url: job.url }, sessionId);
          await new Promise((r) => setTimeout(r, 2300));
          await sendCdp(
            'Runtime.evaluate',
            {
              expression: `new Promise((resolve) => {
                window.scrollTo(0, Math.min(document.body ? document.body.scrollHeight : 0, 1200));
                setTimeout(() => {
                  window.scrollTo(0, 0);
                  (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve())
                    .then(() => setTimeout(resolve, 250))
                    .catch(() => setTimeout(resolve, 250));
                }, 180);
              })`,
              awaitPromise: true,
            },
            sessionId
          );

          const shot = await sendCdp(
            'Page.captureScreenshot',
            {
              format: 'jpeg',
              quality: 86,
              clip: { x: 0, y: 0, width: job.width, height: job.height, scale: 1 },
            },
            sessionId
          );

          const b64 = typeof shot.data === 'string' ? shot.data : '';
          if (b64) {
            const { previewsDir } = getBoardPaths(job.projectDir);
            fs.mkdirSync(previewsDir, { recursive: true });
            const fileName = `${job.variantId}-${job.device}.jpg`;
            fs.writeFileSync(path.join(previewsDir, fileName), Buffer.from(b64, 'base64'));

            const srcFile = resolveLocalUrlSourceFile(job.projectDir, job.url);
            let stampMs = Date.now();
            if (srcFile) {
              try {
                stampMs = Math.max(stampMs, Math.ceil(fs.statSync(srcFile).mtimeMs) + 10);
              } catch {
                // ignore
              }
            }

            const mf = ensureBoardManifest(job.projectDir);
            const targetVar = mf.variants.find((v) => v.id === job.variantId);
            if (targetVar) {
              const previewUrl = `/__db/preview/${encodeURIComponent(
                fileName
              )}?project=${encodeURIComponent(job.projectDir)}&v=${stampMs}`;
              const stampIso = new Date(stampMs).toISOString();
              if (job.device === 'mobile') {
                targetVar.previewMobileUrl = previewUrl;
                targetVar.previewMobileAt = stampIso;
              } else {
                targetVar.previewDesktopUrl = previewUrl;
                targetVar.previewDesktopAt = stampIso;
              }
              saveBoardManifest(job.projectDir, mf, true);
            }
          }
        } finally {
          try {
            await sendCdp('Target.closeTarget', { targetId });
          } catch {
            // ignore
          }
        }
      } catch {
        // single job failure should not block remaining queue
      }
    }
  } catch {
    // ignore worker boot error
  } finally {
    if (ws) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
    if (proc) {
      await new Promise<void>((resolve) => {
        if (proc!.exitCode !== null) {
          resolve();
          return;
        }
        const killTimer = setTimeout(() => {
          try {
            proc?.kill('SIGKILL');
          } catch {
            // ignore
          }
          resolve();
        }, 900);
        proc!.once('exit', () => {
          clearTimeout(killTimer);
          resolve();
        });
        try {
          proc!.kill('SIGTERM');
        } catch {
          clearTimeout(killTimer);
          resolve();
        }
      });
    }
    activeHeadlessProc = null;
    headlessWorkerRunning = false;
    if (headlessQueue.length > 0) {
      void drainHeadlessPreviewQueue();
    }
  }
}

function closeProjectPreviewWatchers(projectDir: string): void {
  const list = projectPreviewWatchers.get(projectDir);
  if (!list) return;
  for (const w of list) {
    try {
      w.close();
    } catch {
      // ignore
    }
  }
  projectPreviewWatchers.delete(projectDir);
}

function ensureProjectPreviewWatchers(projectDir: string): void {
  if (projectPreviewWatchers.has(projectDir)) return;
  const { boardDir, boardsHtmlDir } = getBoardPaths(projectDir);
  const dirsToWatch = [path.join(boardDir, 'preview'), boardsHtmlDir].filter((d) => fs.existsSync(d));
  if (dirsToWatch.length === 0) return;

  let debounceTimer: NodeJS.Timeout | null = null;
  const watchers: fs.FSWatcher[] = [];
  for (const dir of dirsToWatch) {
    try {
      const watcher = fs.watch(dir, (_eventType, filename) => {
        if (filename && !/\.html?$/i.test(String(filename))) return;
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          debounceTimer = null;
          if ((sseClients.get(projectDir)?.size || 0) === 0) return;
          const mf = ensureBoardManifest(projectDir);
          checkAndEnqueueStaleUrlPreviews(projectDir, mf);
          broadcastSseState(projectDir);
        }, 350);
      });
      watchers.push(watcher);
    } catch {
      // ignore
    }
  }
  if (watchers.length > 0) {
    projectPreviewWatchers.set(projectDir, watchers);
  }
}

let handingOffHttp = false;

function cleanupHttpOwnerFile(): void {
  try {
    if (fs.existsSync(HTTP_OWNER_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(HTTP_OWNER_FILE, 'utf8')) as { pid?: number };
      if (parsed?.pid === process.pid) {
        fs.unlinkSync(HTTP_OWNER_FILE);
      }
    }
  } catch {
    // ignore
  }
}

process.on('SIGUSR2', () => {
  // Graceful handoff from standalone ppid=1 helper to official MCP-hosted server.mjs
  handingOffHttp = true;
  killExportChromes();
  cleanupHttpOwnerFile();
  if (activeHeadlessProc) {
    try {
      activeHeadlessProc.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
  process.exit(0);
});

process.on('exit', () => {
  killExportChromes();
  cleanupHttpOwnerFile();
  if (!handingOffHttp) {
    stopAllManagedUpstreams();
  }
  if (activeHeadlessProc) {
    try {
      activeHeadlessProc.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
});
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    killExportChromes();
    cleanupHttpOwnerFile();
    if (!handingOffHttp) {
      stopAllManagedUpstreams();
    }
    if (activeHeadlessProc) {
      try {
        activeHeadlessProc.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
    process.exit(0);
  });
}

const DEFAULT_PAGES: BoardPage[] = [
  { id: 'main', name: 'Main', icon: 'folder' },
  { id: 'lab', name: 'Lab', icon: 'lab' },
  { id: 'archive', name: 'Archive', icon: 'archive' },
];

const VALID_PRESETS = new Set<ArtifactPreset>([
  'site',
  'slide-16x9',
  'social-4x5',
  'reels-9x16',
  'component',
  'mobile-app',
  'youtube-16x9',
  'custom',
]);

function asValidPreset(val: unknown, fallback: ArtifactPreset = 'site'): ArtifactPreset {
  return typeof val === 'string' && VALID_PRESETS.has(val as ArtifactPreset)
    ? (val as ArtifactPreset)
    : fallback;
}

function getRememberedWorkspace(): string {
  try {
    if (fs.existsSync(ACTIVE_WS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(ACTIVE_WS_FILE, 'utf8'));
      if (parsed.projectDir && fs.existsSync(parsed.projectDir)) {
        return path.resolve(parsed.projectDir);
      }
    }
  } catch {
    // ignore
  }
  const cwd = path.resolve(process.cwd());
  if (
    cwd.startsWith(DESIGN_LIBRARY_PROJECTS_DIR + path.sep) ||
    fs.existsSync(path.join(cwd, '.board'))
  ) {
    return cwd;
  }
  const existingLib = loadLibraryRegistry();
  if (existingLib.length > 0) {
    return existingLib[0].projectDir;
  }
  return createLibraryProject({
    title: 'Быстрый холст',
    slug: 'quick-canvas',
    niche: 'Универсальные макеты',
    preset: 'site',
  }).projectDir;
}

function rememberWorkspace(projectDir: string): void {
  try {
    fs.writeFileSync(
      ACTIVE_WS_FILE,
      JSON.stringify({ projectDir: path.resolve(projectDir) }, null, 2),
      'utf8'
    );
  } catch {
    // ignore
  }
}

function resolveProjectDir(explicitDir?: string): string {
  if (explicitDir && explicitDir.trim()) {
    const resolved = path.resolve(explicitDir.trim());
    if (fs.existsSync(resolved)) {
      rememberWorkspace(resolved);
      return resolved;
    }
  }
  return getRememberedWorkspace();
}

function getBoardPaths(projectDir: string) {
  const resolved = path.resolve(projectDir);
  const isLibraryProject = resolved.startsWith(DESIGN_LIBRARY_PROJECTS_DIR + path.sep);
  const boardDir = isLibraryProject ? resolved : path.join(resolved, '.board');
  const boardsHtmlDir = path.join(boardDir, 'boards');
  const previewsDir = path.join(boardDir, 'previews');
  const refsDir = path.join(boardDir, 'references');
  const historyDir = path.join(boardDir, 'history');
  const manifestPath = path.join(boardDir, 'board.json');
  // v2.6: pictures replaced from Properties (kept on disk — ⌘Z / ⌘⇧Z just switch the reference)
  const mediaDir = path.join(boardDir, 'media');
  return { boardDir, boardsHtmlDir, previewsDir, refsDir, historyDir, manifestPath, mediaDir };
}

function ensureDataCids(html: string): string {
  // Continue after the highest existing number so new ids never collide with old ones
  let seq = 1;
  for (const m of html.matchAll(/data-cid="db-[a-z0-9]+-(\d+)"/gi)) {
    seq = Math.max(seq, Number(m[1]) + 1);
  }
  return html.replace(
    /<(h1|h2|h3|h4|h5|p|span|button|a|section|header|footer|article|nav|ul|li|div|img)(\s[^>]*?)?(\s*\/)?>/gi,
    (full, tag: string, attrs = '', selfClose = '') => {
      if (/data-cid=/i.test(attrs) || /data-db-ignore=/i.test(attrs)) return full;
      const cid = `db-${tag.toLowerCase()}-${seq++}`;
      // `<img ... />` — the id goes before the closing slash
      return `<${tag}${attrs} data-cid="${cid}"${selfClose || ''}>`;
    }
  );
}

interface UndoSnapshot {
  html: string;
  styleOverrides?: StyleOverrideEntry[];
  tokenOverrides?: TokenOverrideEntry[];
}

interface ProjectUndoEntry {
  label: string;
  kind: 'board' | 'html';
  activePageId: string;
  variants: VariantEntry[];
  trashedVariants: TrashedVariantEntry[];
  pins: CommentPin[];
  styleOverrides: StyleOverrideEntry[];
  tokenOverrides: TokenOverrideEntry[];
  /** Since v2.5.0 — older snapshots don't have these (restore only if present). */
  references?: ReferenceEntry[];
  stickies?: StickyEntry[];
  variantId?: string;
  htmlFile?: string;
  htmlContent?: string;
}

function buildProjectUndoEntry(
  manifest: BoardManifest,
  label: string,
  htmlSnap?: { variantId: string; htmlFile: string; htmlContent: string },
  variantIdHint?: string
): ProjectUndoEntry {
  return {
    label,
    kind: htmlSnap ? 'html' : 'board',
    activePageId: manifest.activePageId,
    variants: JSON.parse(JSON.stringify(manifest.variants)) as VariantEntry[],
    trashedVariants: JSON.parse(JSON.stringify(manifest.trashedVariants || [])) as TrashedVariantEntry[],
    pins: JSON.parse(JSON.stringify(manifest.pins)) as CommentPin[],
    styleOverrides: JSON.parse(JSON.stringify(manifest.styleOverrides)) as StyleOverrideEntry[],
    tokenOverrides: JSON.parse(JSON.stringify(manifest.tokenOverrides)) as TokenOverrideEntry[],
    references: JSON.parse(JSON.stringify(manifest.references || [])) as ReferenceEntry[],
    stickies: JSON.parse(JSON.stringify(manifest.stickies || [])) as StickyEntry[],
    ...(variantIdHint ? { variantId: variantIdHint } : {}),
    ...(htmlSnap ? htmlSnap : {}),
  };
}

type ProjectUndoStack = '_board' | '_board_redo';

function writeProjectUndoEntry(
  projectDir: string,
  stack: ProjectUndoStack,
  entry: ProjectUndoEntry
): void {
  const { historyDir } = getBoardPaths(projectDir);
  const stackDir = path.join(historyDir, stack);
  fs.mkdirSync(stackDir, { recursive: true });
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}.json`;
  fs.writeFileSync(path.join(stackDir, stamp), JSON.stringify(entry), 'utf8');
  const files = fs
    .readdirSync(stackDir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  while (files.length > 40) {
    const oldest = files.shift();
    if (oldest) {
      try {
        fs.unlinkSync(path.join(stackDir, oldest));
      } catch {
        // ignore
      }
    }
  }
}

function clearProjectRedo(projectDir: string): void {
  const { historyDir } = getBoardPaths(projectDir);
  const stackDir = path.join(historyDir, '_board_redo');
  if (!fs.existsSync(stackDir)) return;
  for (const f of fs.readdirSync(stackDir)) {
    if (!f.endsWith('.json')) continue;
    try {
      fs.unlinkSync(path.join(stackDir, f));
    } catch {
      // ignore
    }
  }
}

function pushProjectUndo(
  projectDir: string,
  manifest: BoardManifest,
  label: string,
  htmlSnap?: { variantId: string; htmlFile: string; htmlContent: string },
  variantIdHint?: string
): void {
  writeProjectUndoEntry(
    projectDir,
    '_board',
    buildProjectUndoEntry(manifest, label, htmlSnap, variantIdHint)
  );
  // Any new edit invalidates the redo branch (⌘⇧Z)
  clearProjectRedo(projectDir);
}

function popProjectStack(projectDir: string, stack: ProjectUndoStack): ProjectUndoEntry | null {
  const { historyDir } = getBoardPaths(projectDir);
  const stackDir = path.join(historyDir, stack);
  if (!fs.existsSync(stackDir)) return null;
  const files = fs
    .readdirSync(stackDir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  const latest = files.pop();
  if (!latest) return null;
  const full = path.join(stackDir, latest);
  const raw = fs.readFileSync(full, 'utf8');
  try {
    fs.unlinkSync(full);
  } catch {
    // ignore
  }
  try {
    return JSON.parse(raw) as ProjectUndoEntry;
  } catch {
    return null;
  }
}

function popProjectUndo(projectDir: string): ProjectUndoEntry | null {
  return popProjectStack(projectDir, '_board');
}

function saveHtmlHistory(
  projectDir: string,
  variantId: string,
  html: string,
  styleOverrides: StyleOverrideEntry[] = [],
  tokenOverrides: TokenOverrideEntry[] = []
): void {
  const { historyDir } = getBoardPaths(projectDir);
  const vDir = path.join(historyDir, variantId);
  fs.mkdirSync(vDir, { recursive: true });
  const snap: UndoSnapshot = {
    html,
    styleOverrides: styleOverrides.filter((s) => s.variantId === variantId),
    tokenOverrides: tokenOverrides.filter((t) => t.variantId === variantId),
  };
  const file = path.join(vDir, `${Date.now()}.json`);
  fs.writeFileSync(file, JSON.stringify(snap), 'utf8');
  // Keep latest 25 undo snapshots
  const files = fs
    .readdirSync(vDir)
    .filter((f) => f.endsWith('.json') || f.endsWith('.html'))
    .sort();
  while (files.length > 25) {
    const oldest = files.shift();
    if (oldest) {
      try {
        fs.unlinkSync(path.join(vDir, oldest));
      } catch {
        // ignore
      }
    }
  }
}

function popHtmlHistory(projectDir: string, variantId: string): UndoSnapshot | null {
  const { historyDir } = getBoardPaths(projectDir);
  const vDir = path.join(historyDir, variantId);
  if (!fs.existsSync(vDir)) return null;
  const files = fs
    .readdirSync(vDir)
    .filter((f) => f.endsWith('.json') || f.endsWith('.html'))
    .sort();
  const latest = files.pop();
  if (!latest) return null;
  const full = path.join(vDir, latest);
  const content = fs.readFileSync(full, 'utf8');
  try {
    fs.unlinkSync(full);
  } catch {
    // ignore
  }
  if (latest.endsWith('.json')) {
    try {
      return JSON.parse(content) as UndoSnapshot;
    } catch {
      return null;
    }
  }
  return { html: content };
}

function camelToKebab(prop: string): string {
  return prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

function buildOverridesCssBlock(
  variantId: string,
  styleOverrides: StyleOverrideEntry[],
  tokenOverrides: TokenOverrideEntry[]
): string {
  const rules: string[] = [];
  const tok = tokenOverrides.find((t) => t.variantId === variantId);
  if (tok && Object.keys(tok.tokens).length > 0) {
    const decls = Object.entries(tok.tokens)
      .filter(([, val]) => val && val.trim())
      .map(([name, val]) => `  ${name}: ${val} !important;`)
      .join('\n');
    if (decls) rules.push(`:root {\n${decls}\n}`);
  }

  const vStyles = styleOverrides.filter((s) => s.variantId === variantId);
  for (const item of vStyles) {
    const decls = Object.entries(item.styles)
      .filter(([, val]) => val !== undefined && String(val).trim() !== '')
      .map(([k, val]) => `  ${camelToKebab(k)}: ${val} !important;`)
      .join('\n');
    if (!decls) continue;
    const rule = `${item.selector} {\n${decls}\n}`;
    if (item.device === 'mobile') {
      rules.push(`@media (max-width: 520px) {\n${rule}\n}`);
    } else {
      rules.push(rule);
    }
  }
  return rules.join('\n');
}

function applyOverridesIntoHtmlFile(
  rawHtml: string,
  variantId: string,
  styleOverrides: StyleOverrideEntry[],
  tokenOverrides: TokenOverrideEntry[]
): string {
  let html = rawHtml.replace(/<style id="__db-persisted-overrides">[\s\S]*?<\/style>\n?/gi, '');
  const css = buildOverridesCssBlock(variantId, styleOverrides, tokenOverrides);
  if (!css.trim()) return html;
  const styleBlock = `<style id="__db-persisted-overrides">\n${css}\n</style>`;
  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `${styleBlock}\n</head>`);
  }
  return `${styleBlock}\n${html}`;
}

function sanitizeRichFragment(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\scontenteditable="[^"]*"/gi, '')
    .replace(/\sspellcheck="[^"]*"/gi, '')
    .replace(/\sdata-db-[a-z-]+="[^"]*"/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

function replaceTextByCidInHtml(
  rawHtml: string,
  cid: string,
  newText: string,
  newHtml?: string
): { html: string; matched: boolean } {
  const escapedCid = cid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `(<([a-zA-Z0-9]+)\\b[^>]*\\bdata-cid="${escapedCid}"[^>]*>)([\\s\\S]*?)(<\\/\\2>)`,
    'i'
  );
  let matched = false;
  const replacementInner =
    typeof newHtml === 'string' && newHtml.trim()
      ? sanitizeRichFragment(newHtml)
      : newText
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
  const updated = rawHtml.replace(re, (_m, openTag: string, _tag: string, _inner: string, closeTag: string) => {
    matched = true;
    return `${openTag}${replacementInner}${closeTag}`;
  });
  return { html: updated, matched };
}

function mimeFromExt(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.avif') return 'image/avif';
  if (ext === '.css') return 'text/css; charset=utf-8';
  if (ext === '.js' || ext === '.mjs') return 'application/javascript; charset=utf-8';
  if (ext === '.woff2') return 'font/woff2';
  if (ext === '.woff') return 'font/woff';
  return 'image/jpeg';
}

function resolveSafeLocalAsset(projectDir: string, relUrlPath: string): string | null {
  const cleanRel = decodeURIComponent(relUrlPath.split('?')[0]).replace(/^\/+/, '');
  if (!cleanRel || cleanRel.includes('..')) return null;
  const { boardDir, boardsHtmlDir, refsDir } = getBoardPaths(projectDir);
  const candidates = [
    path.join(projectDir, cleanRel),
    path.join(projectDir, 'assets', cleanRel),
    path.join(projectDir, 'public', cleanRel),
    path.join(boardDir, cleanRel),
    path.join(boardsHtmlDir, cleanRel),
    path.join(refsDir, path.basename(cleanRel)),
  ];
  for (const cand of candidates) {
    const resolved = path.resolve(cand);
    if (
      (resolved.startsWith(path.resolve(projectDir) + path.sep) ||
        resolved.startsWith(path.resolve(boardDir) + path.sep)) &&
      fs.existsSync(resolved) &&
      fs.statSync(resolved).isFile()
    ) {
      return resolved;
    }
  }
  return null;
}

const GOOGLE_FONTS_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const googleFontCssCache = new Map<string, string>();
const googleFontBinaryCache = new Map<string, string>();

function guessFontMime(fontUrl: string, contentType?: string | null): string {
  if (contentType && contentType.includes('font/')) return contentType.split(';')[0].trim();
  const clean = fontUrl.split('?')[0].toLowerCase();
  if (clean.endsWith('.woff2')) return 'font/woff2';
  if (clean.endsWith('.woff')) return 'font/woff';
  if (clean.endsWith('.otf')) return 'font/otf';
  return 'font/ttf';
}

async function fetchInlinedGoogleFontCss(rawHref: string): Promise<string | null> {
  const cleanUrl = rawHref.replace(/&amp;/g, '&').trim();
  const cached = googleFontCssCache.get(cleanUrl);
  if (cached) return cached;

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(cleanUrl, {
      headers: { 'User-Agent': GOOGLE_FONTS_UA },
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    let css = await res.text();

    const fontUrls = Array.from(
      new Set(
        Array.from(css.matchAll(/url\((['"]?)(https:\/\/fonts\.gstatic\.com\/[^)'"]+)\1\)/g)).map(
          (m) => m[2]
        )
      )
    );

    await Promise.all(
      fontUrls.map(async (fUrl) => {
        if (googleFontBinaryCache.has(fUrl)) return;
        try {
          const fCtrl = new AbortController();
          const fTimer = setTimeout(() => fCtrl.abort(), 5000);
          const fRes = await fetch(fUrl, {
            headers: { 'User-Agent': GOOGLE_FONTS_UA },
            signal: fCtrl.signal,
          });
          clearTimeout(fTimer);
          if (!fRes.ok) return;
          const buf = Buffer.from(await fRes.arrayBuffer());
          const mime = guessFontMime(fUrl, fRes.headers.get('content-type'));
          googleFontBinaryCache.set(fUrl, `data:${mime};base64,${buf.toString('base64')}`);
        } catch {
          // ignore single font subset failure
        }
      })
    );

    let replacedCount = 0;
    css = css.replace(
      /url\((['"]?)(https:\/\/fonts\.gstatic\.com\/[^)'"]+)\1\)/g,
      (full, _q: string, fUrl: string) => {
        const dataUri = googleFontBinaryCache.get(fUrl);
        if (!dataUri) return full;
        replacedCount++;
        return `url("${dataUri}")`;
      }
    );

    if (fontUrls.length > 0 && replacedCount === 0) {
      return null;
    }
    googleFontCssCache.set(cleanUrl, css);
    return css;
  } catch {
    return null;
  }
}

async function inlineGoogleFontsIntoHtml(rawHtml: string): Promise<{
  html: string;
  fontsInlined: boolean;
}> {
  const linkRe = /<link\b[^>]*\bhref=["'](https:\/\/fonts\.googleapis\.com\/css[^"']+)["'][^>]*>/gi;
  const matches = Array.from(rawHtml.matchAll(linkRe));
  if (matches.length === 0) {
    return { html: rawHtml, fontsInlined: true };
  }

  const cssBlocks: string[] = [];
  let allSucceeded = true;
  const inlinedTags = new Set<string>();

  for (const m of matches) {
    const fullTag = m[0];
    const href = m[1];
    const css = await fetchInlinedGoogleFontCss(href);
    if (css) {
      cssBlocks.push(css);
      inlinedTags.add(fullTag);
    } else {
      allSucceeded = false;
    }
  }

  if (cssBlocks.length === 0) {
    return { html: rawHtml, fontsInlined: false };
  }

  let out = rawHtml;
  for (const tag of inlinedTags) {
    out = out.split(tag).join('');
  }
  if (allSucceeded) {
    out = out.replace(
      /<link\b[^>]*\bhref=["']https:\/\/fonts\.(?:googleapis|gstatic)\.com\/?["'][^>]*>\s*/gi,
      ''
    );
  }

  const fontStyleBlock = `<style id="__db-offline-fonts">\n${cssBlocks.join('\n')}\n</style>`;
  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head[^>]*>/i, (m) => `${m}\n${fontStyleBlock}`);
  } else {
    out = `${fontStyleBlock}\n${out}`;
  }
  return { html: out, fontsInlined: allSucceeded };
}

async function loadExportAsset(
  refUrl: string,
  projectDir: string,
  baseUrl?: string
): Promise<{ buf: Buffer; mime: string } | null> {
  const cleanRel = decodeURIComponent(refUrl.split('?')[0].split('#')[0])
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');

  if (cleanRel && !cleanRel.includes('..')) {
    const { boardDir, refsDir, mediaDir } = getBoardPaths(projectDir);
    const localCandidates = [
      cleanRel.startsWith('__db/media/') ? path.join(mediaDir, path.basename(cleanRel)) : '',
      path.join(boardDir, 'preview', cleanRel),
      path.join(projectDir, 'design', cleanRel),
      cleanRel.startsWith('__db/ref/')
        ? path.join(refsDir, path.basename(cleanRel))
        : '',
      cleanRel.startsWith('__db/assets/')
        ? resolveSafeLocalAsset(projectDir, cleanRel.slice('__db/assets/'.length)) || ''
        : resolveSafeLocalAsset(projectDir, cleanRel) || '',
    ].filter(Boolean);

    for (const cand of localCandidates) {
      const resolved = path.resolve(cand);
      if (
        (resolved.startsWith(path.resolve(projectDir) + path.sep) ||
          resolved.startsWith(path.resolve(boardDir) + path.sep)) &&
        fs.existsSync(resolved) &&
        fs.statSync(resolved).isFile()
      ) {
        return { buf: fs.readFileSync(resolved), mime: mimeFromExt(resolved) };
      }
    }
  }

  if (baseUrl) {
    try {
      const target = new URL(refUrl, baseUrl);
      if (target.hostname === '127.0.0.1' || target.hostname === 'localhost') {
        const res = await fetch(target.toString());
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          const ct = res.headers.get('content-type')?.split(';')[0].trim();
          return { buf, mime: ct || mimeFromExt(target.pathname) };
        }
      }
    } catch {
      // ignore
    }
  }
  return null;
}

async function buildSelfContainedExportHtml(
  rawInputHtml: string,
  opts: {
    projectDir: string;
    variant: VariantEntry;
    manifest: BoardManifest;
    baseUrl?: string;
  }
): Promise<string> {
  const { projectDir, variant, manifest, baseUrl } = opts;

  // 1. Strip internal Design Board scripts & data-cid attributes — except the ids that saved
  //    Properties edits target via `[data-cid="…"]` selectors (otherwise those edits vanish in the export)
  const cidsInCss = new Set<string>();
  const overrideSelectors = [
    rawInputHtml,
    ...manifest.styleOverrides.filter((st) => st.variantId === variant.id).map((st) => st.selector),
  ].join('\n');
  for (const m of overrideSelectors.matchAll(/\[data-cid="([^"]+)"\]/g)) cidsInCss.add(m[1]);
  let html = rawInputHtml
    .replace(/<script\b[^>]*\bdata-db-ignore=["']1["'][^>]*>[\s\S]*?<\/script>\s*/gi, '')
    .replace(/\sdata-cid="([^"]*)"/g, (full, cid: string) => (cidsInCss.has(cid) ? full : ''));

  // 2. Inline Google Fonts (@font-face with base64 woff2) into <head>
  const fontRes = await inlineGoogleFontsIntoHtml(html);
  html = fontRes.html;

  // 3. Inline local / dev-server <script src="..."> (./vendor/react.js, ./vendor/react-dom.js, ./support.js, etc.)
  const scriptTagRe = /<script\b([^>]*?)\bsrc=["']([^"']+)["']([^>]*)>\s*<\/script>/gi;
  const scriptMatches = Array.from(html.matchAll(scriptTagRe));
  for (const m of scriptMatches) {
    const fullTag = m[0];
    const attrs = `${m[1]} ${m[3]}`;
    const srcVal = m[2];
    if (
      srcVal.startsWith('data:') ||
      (/^https?:\/\//i.test(srcVal) &&
        !/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//i.test(srcVal))
    ) {
      continue;
    }
    const loaded = await loadExportAsset(srcVal, projectDir, baseUrl);
    if (!loaded) continue;
    let jsBuf = loaded.buf;
    if (/(?:^|\/)support\.js(?:\?|$)/i.test(srcVal)) {
      jsBuf = Buffer.concat([Buffer.from('window.__resources=window.__resources||{};\n', 'utf8'), jsBuf]);
    }
    const isModule = /\btype=["']module["']/i.test(attrs);
    const b64Js = jsBuf.toString('base64');
    const replacementTag = isModule
      ? `<script type="module" src="data:text/javascript;base64,${b64Js}"></script>`
      : `<script src="data:text/javascript;base64,${b64Js}"></script>`;
    html = html.split(fullTag).join(replacementTag);
  }

  // 4. Inline local <link rel="stylesheet" href="...">
  const cssLinkRe = /<link\b([^>]*?)\bhref=["']([^"']+)["']([^>]*)>/gi;
  const cssMatches = Array.from(html.matchAll(cssLinkRe));
  for (const m of cssMatches) {
    const fullTag = m[0];
    const attrs = `${m[1]} ${m[3]}`;
    const hrefVal = m[2];
    if (!/\brel=["']stylesheet["']/i.test(attrs)) continue;
    if (
      hrefVal.startsWith('data:') ||
      (/^https?:\/\//i.test(hrefVal) &&
        !/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//i.test(hrefVal))
    ) {
      continue;
    }
    const loaded = await loadExportAsset(hrefVal, projectDir, baseUrl);
    if (!loaded) continue;
    const cssText = loaded.buf.toString('utf8');
    html = html.split(fullTag).join(`<style>\n${cssText}\n</style>`);
  }

  // 5. Inline all _blob/<file> references across <x-dc>, CSS url(...), and <script data-dc-script>
  const blobRe = /(?:\.\/|\/)?_blob\/([A-Za-z0-9._-]+)/g;
  const uniqueBlobRefs = Array.from(new Set(Array.from(html.matchAll(blobRe)).map((m) => m[1])));
  if (uniqueBlobRefs.length > 0) {
    const blobDataMap = new Map<string, string>();
    await Promise.all(
      uniqueBlobRefs.map(async (blobName) => {
        const loaded = await loadExportAsset(`./_blob/${blobName}`, projectDir, baseUrl);
        if (loaded && loaded.buf.length <= 12 * 1024 * 1024) {
          blobDataMap.set(blobName, `data:${loaded.mime};base64,${loaded.buf.toString('base64')}`);
        }
      })
    );
    html = html.replace(blobRe, (full, blobName: string) => blobDataMap.get(blobName) || full);
  }

  // 6. Inline remaining <img src="..."> (/__db/ref/..., ./assets/..., local public images)
  const imgTagRe = /(<img\b[^>]*?\bsrc=["'])([^"']+)(["'][^>]*>)/gi;
  const imgMatches = Array.from(html.matchAll(imgTagRe));
  for (const m of imgMatches) {
    const fullTag = m[0];
    const prefix = m[1];
    const srcVal = m[2];
    const suffix = m[3];
    if (
      srcVal.startsWith('data:') ||
      (/^https?:\/\//i.test(srcVal) &&
        !/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//i.test(srcVal))
    ) {
      continue;
    }
    const loaded = await loadExportAsset(srcVal, projectDir, baseUrl);
    if (!loaded || loaded.buf.length > 12 * 1024 * 1024) continue;
    const dataUri = `data:${loaded.mime};base64,${loaded.buf.toString('base64')}`;
    html = html.split(fullTag).join(`${prefix}${dataUri}${suffix}`);
  }

  // 7. Apply any unpersisted CSS / token / text overrides from Design Board
  const unpersistedStyles = manifest.styleOverrides.filter(
    (s) => s.variantId === variant.id && !s.persistedToHtml
  );
  const unpersistedTokens = manifest.tokenOverrides.filter(
    (t) => t.variantId === variant.id && !t.persistedToHtml
  );
  const liveCss = buildOverridesCssBlock(variant.id, unpersistedStyles, unpersistedTokens);
  if (liveCss.trim()) {
    const styleBlock = `<style id="__db-exported-overrides">\n${liveCss}\n</style>`;
    if (/<\/head>/i.test(html)) {
      html = html.replace(/<\/head>/i, `${styleBlock}\n</head>`);
    } else {
      html = `${styleBlock}\n${html}`;
    }
  }

  // 7b. Replaced pictures of `url` variants (client originals are never touched — applied at load)
  const imageEdits: Array<{ selector: string; kind: string; src: string }> = [];
  for (const st of unpersistedStyles) {
    if (!st.imageSrcOverride) continue;
    const loaded = await loadExportAsset(st.imageSrcOverride, projectDir);
    const src = loaded ? `data:${loaded.mime};base64,${loaded.buf.toString('base64')}` : st.imageSrcOverride;
    imageEdits.push({ selector: st.selector, kind: st.imageKind || 'img', src });
  }
  if (imageEdits.length > 0) {
    const imgScript = `<script>(() => { const edits = ${JSON.stringify(
      imageEdits
    ).replace(/</g, '\\u003c')}; const run = () => edits.forEach(it => { try { const el = document.querySelector(it.selector); if (!el) return; if (it.kind === 'bg') { el.style.setProperty('background-image', 'url("' + it.src + '")', 'important'); } else { el.removeAttribute('srcset'); const pic = el.closest('picture'); if (pic) pic.querySelectorAll('source').forEach(s => s.remove()); el.setAttribute('src', it.src); } } catch (e) {} }); if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { run(); setTimeout(run, 300); }); else { run(); setTimeout(run, 300); } window.addEventListener('load', run); })();</script>`;
    if (/<\/body>/i.test(html)) {
      html = html.replace(/<\/body>/i, `${imgScript}\n</body>`);
    } else {
      html = `${html}\n${imgScript}`;
    }
  }

  const textEdits = unpersistedStyles
    .filter((s) => s.textOverride !== undefined)
    .map((s) => ({ selector: s.selector, text: s.textOverride }));
  if (textEdits.length > 0) {
    const applyScript = `<script>(() => { const edits = ${JSON.stringify(
      textEdits
    )}; const run = () => edits.forEach(it => { try { const el = document.querySelector(it.selector); if (el && it.text !== undefined) el.innerText = it.text; } catch (e) {} }); if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { run(); setTimeout(run, 120); }); else { run(); setTimeout(run, 120); } })();</script>`;
    if (/<\/body>/i.test(html)) {
      html = html.replace(/<\/body>/i, `${applyScript}\n</body>`);
    } else {
      html = `${html}\n${applyScript}`;
    }
  }

  // 8. Inline local /__db/(assets|ref|media)/... inside CSS url(...) (background-image stays offline)
  const cssUrlRe =
    /url\((['"]?)((?:https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?)?\/__db\/(?:assets|ref|media)\/[^)'"\s]+)\1\)/g;
  const cssUrls = Array.from(new Set(Array.from(html.matchAll(cssUrlRe)).map((m) => m[2])));
  if (cssUrls.length > 0) {
    const cssDataMap = new Map<string, string>();
    await Promise.all(
      cssUrls.map(async (u) => {
        const rel = u.replace(/^https?:\/\/[^/]+/, '').replace(/&amp;/g, '&');
        const loaded = await loadExportAsset(rel, projectDir);
        if (loaded && loaded.buf.length <= 12 * 1024 * 1024) {
          cssDataMap.set(u, `data:${loaded.mime};base64,${loaded.buf.toString('base64')}`);
        }
      })
    );
    html = html.replace(cssUrlRe, (full, _q: string, u: string) => {
      const data = cssDataMap.get(u);
      return data ? `url("${data}")` : full;
    });
  }

  return html;
}

function buildStarterHtmlForPreset(
  preset: ArtifactPreset = 'site',
  title = 'Стартовый макет',
  custom?: CustomFrameSize | null
): string {
  const spec = getPresetFrameSpec(preset, 'desktop', custom);
  const safeTitle = title.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const isSingleFrame = preset !== 'site';
  // Narrow single frames (Mobile App 390 × 844, tall custom sizes) get phone paddings and no horizontal scroll
  const isNarrow = isSingleFrame && spec.width <= 520;

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <style>
    :root {
      --bg: #f4efe6;
      --surface: #fbf8f3;
      --ink: #18181d;
      --muted: #57555d;
      --accent: #d93829;
      --radius: 14px;
    }
    * { box-sizing: border-box; margin: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif;
      background: var(--bg);
      color: var(--ink);
      padding: ${preset === 'component' ? '32px' : isNarrow ? '32px 20px' : 'clamp(28px, 5vw, 64px)'};
      min-height: ${isSingleFrame ? `${spec.height}px` : '100vh'};
      overflow-x: hidden;
      display: ${isSingleFrame ? 'flex' : 'block'};
      align-items: ${isSingleFrame ? 'center' : 'stretch'};
      line-height: 1.45;
    }
    .wrap { width: 100%; max-width: 1160px; margin: 0 auto; display: grid; gap: 24px; }
    .eyebrow {
      display: inline-flex; width: fit-content; padding: 6px 12px;
      border-radius: 999px; background: rgba(217, 56, 41, 0.12); color: var(--accent);
      font-size: 12px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase;
    }
    h1 { font-size: clamp(30px, 4.6vw, 56px); line-height: 1.04; letter-spacing: -0.03em; max-width: 18ch; }
    p.lead { font-size: clamp(16px, 2vw, 19px); color: var(--muted); max-width: 52ch; }
    .actions { display: flex; flex-wrap: wrap; gap: 12px; padding-top: 8px; }
    .btn {
      padding: 14px 24px; border-radius: 10px; font-weight: 700; font-size: 15px;
      border: 1.5px solid var(--ink); background: var(--accent); color: #fff; cursor: pointer;
    }
    .btn.alt { background: #fff; color: var(--ink); }
    .grid { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(${isNarrow ? '0' : '220px'}, 1fr)); padding-top: 12px; }
    .card {
      background: var(--surface); border: 1.5px solid rgba(24, 24, 29, 0.14);
      border-radius: var(--radius); padding: 24px; display: grid; gap: 8px;
    }
    .card h3 { font-size: 18px; }
    .card p { font-size: 14px; color: var(--muted); }
  </style>
</head>
<body>
  <div class="wrap">
    <span class="eyebrow">Design Board · ${spec.label}</span>
    <h1>${safeTitle}</h1>
    <p class="lead">Выберите любой блок стрелкой V или инструментом текста T, чтобы править типографику, отступы и токены темы прямо на холсте.</p>
    <div class="actions">
      <button class="btn">Целевое действие</button>
      <button class="btn alt">Второй шаг</button>
    </div>
    <div class="grid">
      <article class="card">
        <h3>Универсальный артефакт</h3>
        <p>Хранится в общей библиотеке Design-Library и открывается в любом чате Antigravity.</p>
      </article>
      <article class="card">
        <h3>Чистый экспорт</h3>
        <p>Готов к скачиванию одним HTML-файлом или снимком JPG для отправки клиенту.</p>
      </article>
    </div>
  </div>
</body>
</html>`;
}

function normalizeManifest(raw: Partial<BoardManifest>, projectDir: string): BoardManifest {
  const pages =
    Array.isArray(raw.pages) && raw.pages.length > 0
      ? raw.pages
      : DEFAULT_PAGES.map((p) => ({ ...p }));
  const activePageId =
    raw.activePageId && pages.some((p) => p.id === raw.activePageId)
      ? raw.activePageId
      : pages[0].id;
  const defaultPreset = asValidPreset(raw.defaultPreset, 'site');
  const defaultCustomWidth =
    raw.defaultCustomWidth !== undefined ? clampCustomSize(raw.defaultCustomWidth, 1080) : undefined;
  const defaultCustomHeight =
    raw.defaultCustomHeight !== undefined ? clampCustomSize(raw.defaultCustomHeight, 1080) : undefined;
  const encodedDir = encodeURIComponent(projectDir);
  const rewriteProjectQuery = (u?: string): string | undefined => {
    if (!u || !u.startsWith('/__db/')) return u;
    return u.replace(/([?&]project=)[^&]+/, `$1${encodedDir}`);
  };

  const { boardsHtmlDir } = getBoardPaths(projectDir);
  const variants = (Array.isArray(raw.variants) ? raw.variants : []).map((v, i) => {
    const preset = asValidPreset(v.preset, defaultPreset);
    const customSize: CustomFrameSize =
      preset === 'custom'
        ? {
            customWidth: clampCustomSize(v.customWidth ?? defaultCustomWidth, 1080),
            customHeight: clampCustomSize(v.customHeight ?? defaultCustomHeight, 1080),
          }
        : {};
    const dSpec = getPresetFrameSpec(preset, 'desktop', customSize);
    const mSpec = getPresetFrameSpec(preset, 'mobile', customSize);
    const devices: VariantEntry['devices'] =
      preset !== 'site'
        ? 'desktop'
        : v.devices === 'desktop' || v.devices === 'mobile'
          ? v.devices
          : 'both';

    let previewDesktopUrl = rewriteProjectQuery(v.previewDesktopUrl);
    let previewMobileUrl = rewriteProjectQuery(v.previewMobileUrl);
    let previewDesktopAt = v.previewDesktopAt;
    let previewMobileAt = v.previewMobileAt;

    // Auto-invalidate stale sleeping snapshots when the underlying .html file was edited on disk
    if (v.kind === 'html' && v.file) {
      const htmlPath = path.join(boardsHtmlDir, v.file);
      if (fs.existsSync(htmlPath)) {
        try {
          const mtimeMs = fs.statSync(htmlPath).mtimeMs;
          if (previewDesktopAt && mtimeMs > Date.parse(previewDesktopAt) + 500) {
            previewDesktopUrl = undefined;
            previewDesktopAt = undefined;
          }
          if (previewMobileAt && mtimeMs > Date.parse(previewMobileAt) + 500) {
            previewMobileUrl = undefined;
            previewMobileAt = undefined;
          }
        } catch {
          // ignore
        }
      }
    }

    const out: VariantEntry = {
      ...v,
      preset,
      devices,
      previewDesktopUrl,
      previewMobileUrl,
      previewDesktopAt,
      previewMobileAt,
      pageId: v.pageId && pages.some((p) => p.id === v.pageId) ? v.pageId : 'main',
      x: Number.isFinite(v.x) ? v.x : 100 + i * 1980,
      y: Number.isFinite(v.y) ? v.y : 120,
      desktopHeight: dSpec.height,
      mobileHeight: mSpec.height,
    };
    if (preset === 'custom') {
      out.customWidth = customSize.customWidth;
      out.customHeight = customSize.customHeight;
    } else {
      delete out.customWidth;
      delete out.customHeight;
    }
    return out;
  });

  const references = (Array.isArray(raw.references) ? raw.references : []).map((r) => ({
    ...r,
    imageUrl: rewriteProjectQuery(r.imageUrl),
    pageId: r.pageId && pages.some((p) => p.id === r.pageId) ? r.pageId : 'main',
  }));

  const stickies = Array.isArray(raw.stickies) ? raw.stickies : [];
  const pins = Array.isArray(raw.pins) ? raw.pins : [];
  const styleOverrides = Array.isArray(raw.styleOverrides) ? raw.styleOverrides : [];
  const tokenOverrides = Array.isArray(raw.tokenOverrides) ? raw.tokenOverrides : [];
  const trashedVariants = Array.isArray(raw.trashedVariants) ? raw.trashedVariants : [];
  const maxPin = pins.reduce((m, p) => Math.max(m, p.number || 0), 0);

  return {
    version: 2,
    projectName: raw.projectName || path.basename(projectDir) || 'Project',
    projectDir,
    defaultPreset,
    ...(defaultCustomWidth !== undefined ? { defaultCustomWidth } : {}),
    ...(defaultCustomHeight !== undefined ? { defaultCustomHeight } : {}),
    activePageId,
    pages,
    pageViewports: raw.pageViewports || {},
    viewport: raw.viewport || { panX: 60, panY: 80, scale: 0.24 },
    wheelMode: raw.wheelMode === 'zoom' ? 'zoom' : 'pan',
    variants,
    trashedVariants,
    pins,
    references,
    stickies,
    styleOverrides,
    tokenOverrides,
    nextPinNumber: Math.max(raw.nextPinNumber || 1, maxPin + 1),
  };
}

function ensureBoardManifest(projectDir: string): BoardManifest {
  const { boardDir, boardsHtmlDir, previewsDir, refsDir, historyDir, manifestPath } =
    getBoardPaths(projectDir);
  fs.mkdirSync(boardDir, { recursive: true });
  fs.mkdirSync(boardsHtmlDir, { recursive: true });
  fs.mkdirSync(previewsDir, { recursive: true });
  fs.mkdirSync(refsDir, { recursive: true });
  fs.mkdirSync(historyDir, { recursive: true });

  if (fs.existsSync(manifestPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Partial<BoardManifest>;
      return normalizeManifest(parsed, projectDir);
    } catch {
      // recreate below
    }
  }

  let inferredTitle = path.basename(projectDir) || 'Project';
  let inferredPreset: ArtifactPreset = 'site';
  const projMdPath = path.join(projectDir, 'PROJECT.md');
  if (fs.existsSync(projMdPath)) {
    try {
      const md = fs.readFileSync(projMdPath, 'utf8');
      const h1 = md.split('\n')[0] || '';
      const mTitle = h1.match(/^#\s*(?:PROJECT\s*[—-]\s*)?(.+)$/i);
      if (mTitle?.[1]) inferredTitle = mTitle[1].trim();
      const mPreset = md.match(/\*\*Формат:\*\*\s*`([a-z0-9-]+)`/i);
      if (mPreset?.[1]) inferredPreset = asValidPreset(mPreset[1], 'site');
    } catch {
      // ignore
    }
  }

  const starterFile = 'Main_1.html';
  fs.writeFileSync(
    path.join(boardsHtmlDir, starterFile),
    ensureDataCids(buildStarterHtmlForPreset(inferredPreset, inferredTitle)),
    'utf8'
  );
  const dSpec = getPresetFrameSpec(inferredPreset, 'desktop');
  const mSpec = getPresetFrameSpec(inferredPreset, 'mobile');

  const fresh = normalizeManifest(
    {
      projectName: inferredTitle,
      defaultPreset: inferredPreset,
      variants: [
        {
          id: 'Main_1',
          pageId: 'main',
          title: inferredTitle,
          kind: 'html',
          preset: inferredPreset,
          file: starterFile,
          devices: inferredPreset === 'site' ? 'both' : 'desktop',
          x: 100,
          y: 120,
          desktopHeight: dSpec.height,
          mobileHeight: mSpec.height,
          updatedAt: new Date().toISOString(),
        },
      ],
    },
    projectDir
  );
  fs.writeFileSync(manifestPath, JSON.stringify(fresh, null, 2), 'utf8');
  return fresh;
}

function saveBoardManifest(projectDir: string, manifest: BoardManifest, broadcast = true): void {
  const { manifestPath } = getBoardPaths(projectDir);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  if (broadcast) broadcastSseState(projectDir);
}

function buildAppPayload(
  projectDir: string,
  focusVariantId?: string,
  forceUnhide = false
): BoardAppPayload {
  const manifest = ensureBoardManifest(projectDir);
  const libraryProjects = registerProjectInLibrary({
    projectDir,
    title: manifest.projectName,
    preset: manifest.defaultPreset || 'site',
    forceUnhide,
  });
  const pageVariants = manifest.variants.filter((v) => v.pageId === manifest.activePageId);
  return {
    serverOrigin: `http://127.0.0.1:${boundPort}`,
    focusVariantId: focusVariantId || pageVariants[0]?.id || manifest.variants[0]?.id || '',
    manifest,
    libraryProjects,
    libraryRoot: DESIGN_LIBRARY_ROOT,
  };
}

function broadcastSseState(projectDir: string): void {
  const subs = sseClients.get(projectDir);
  if (!subs || subs.size === 0) return;
  const payload = JSON.stringify(buildAppPayload(projectDir));
  for (const res of subs) {
    try {
      res.write(`event: state\ndata: ${payload}\n\n`);
    } catch {
      subs.delete(res);
    }
  }
}

function safeExportName(raw: string): string {
  return (
    raw
      .normalize('NFKD')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'board'
  );
}

function buildExportRenderUrl(projectDir: string, variantId: string, device: DeviceKind): string {
  return `http://127.0.0.1:${boundPort}/__db/render/${encodeURIComponent(
    variantId
  )}?device=${device}&mode=play&export=1&project=${encodeURIComponent(projectDir)}`;
}

function injectOverlayIntoHtml(
  rawHtml: string,
  opts: {
    variantId: string;
    device: string;
    projectDir: string;
    snapshot: boolean;
    mode: string;
    frameWidth?: number;
    frameHeight?: number;
    replaceUrl?: string;
    liveOverridesCss?: string;
    textOverridesJson?: string;
    imageOverridesJson?: string;
    exportMode?: boolean;
  }
): string {
  let html = rawHtml.replace(
    /<link\b([^>]*href=["']https:\/\/fonts\.googleapis\.com[^>]*)>/gi,
    (full, attrs: string) =>
      /crossorigin/i.test(attrs) ? full : `<link${attrs} crossorigin="anonymous">`
  );
  const headInjections: string[] = [];

  if (opts.replaceUrl) {
    headInjections.push(
      `<script data-db-ignore="1">try{history.replaceState(null,'',${JSON.stringify(
        opts.replaceUrl
      )})}catch(e){}</script>`
    );
  }
  if (opts.liveOverridesCss && opts.liveOverridesCss.trim()) {
    headInjections.push(
      `<style id="__db-live-overrides" data-db-ignore="1">\n${opts.liveOverridesCss}\n</style>`
    );
  }

  if (headInjections.length > 0) {
    const joined = headInjections.join('\n');
    if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head[^>]*>/i, (m) => `${m}\n${joined}`);
    } else {
      html = `${joined}\n${html}`;
    }
  }

  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const fw = opts.frameWidth || (opts.device === 'mobile' ? 390 : 1440);
  const fh = opts.frameHeight || (opts.device === 'mobile' ? 844 : 900);
  const scriptTag = `<script id="__db-overlay-script" src="/__db/overlay.js" data-db-ignore="1" data-variant-id="${esc(
    opts.variantId
  )}" data-device="${esc(opts.device)}" data-width="${fw}" data-height="${fh}" data-project="${esc(
    opts.projectDir
  )}" data-snapshot="${opts.snapshot ? '1' : '0'}" data-initial-mode="${esc(
    opts.mode
  )}" data-text-overrides="${esc(opts.textOverridesJson || '[]')}" data-image-overrides="${esc(
    opts.imageOverridesJson || '[]'
  )}" data-export="${opts.exportMode ? '1' : '0'}"></script>`;

  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, `${scriptTag}\n</body>`);
  }
  return `${html}\n${scriptTag}`;
}

function readJsonBody(
  req: http.IncomingMessage,
  maxBytes = 15 * 1024 * 1024
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  cookieHeader.split(';').forEach((part) => {
    const eq = part.indexOf('=');
    if (eq > 0) {
      out[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim());
    }
  });
  return out;
}

// ============================================================================
// UNIFIED BOARD ACTIONS (PAGES, FULL-HEIGHT VARIANTS, PROPERTIES, TWEAKS, PINS)
// ============================================================================
function executeBoardAction(action: string, args: Record<string, unknown>): Record<string, unknown> {
  if (action === 'switch_project') {
    const rawTarget = String(args.targetProjectDir || '').trim();
    const targetDir = rawTarget ? path.resolve(rawTarget) : getRememberedWorkspace();
    if (fs.existsSync(targetDir)) {
      rememberWorkspace(targetDir);
      return buildAppPayload(targetDir, undefined, true) as unknown as Record<string, unknown>;
    }
    throw new Error(`Папка проекта не найдена: ${targetDir}`);
  }

  if (action === 'set_project_meta') {
    const targetDir = path.resolve(String(args.targetProjectDir || '').trim());
    const status =
      args.status === 'archived'
        ? 'archived'
        : args.status === 'active'
          ? 'active'
          : undefined;
    const group =
      args.group === null
        ? null
        : typeof args.group === 'string'
          ? args.group
          : undefined;
    setLibraryProjectMeta(targetDir, { status, group });
    const curDir = resolveProjectDir(typeof args.projectDir === 'string' ? args.projectDir : undefined);
    return buildAppPayload(curDir) as unknown as Record<string, unknown>;
  }

  if (action === 'hide_library_project') {
    const targetDir = path.resolve(String(args.targetProjectDir || '').trim());
    const remaining = hideProjectFromLibrary(targetDir);
    const curDir = resolveProjectDir(typeof args.projectDir === 'string' ? args.projectDir : undefined);
    if (path.resolve(curDir) === targetDir && remaining.length > 0) {
      rememberWorkspace(remaining[0].projectDir);
      return buildAppPayload(remaining[0].projectDir) as unknown as Record<string, unknown>;
    }
    return buildAppPayload(curDir) as unknown as Record<string, unknown>;
  }

  if (action === 'create_library_project') {
    const title = String(args.title || '').trim() || 'Новый дизайн-проект';
    const niche = String(args.niche || '').trim() || 'Универсальный артефакт';
    const preset = asValidPreset(args.preset, 'site');
    const slug = typeof args.slug === 'string' ? args.slug : undefined;
    const group = typeof args.group === 'string' && args.group.trim() ? args.group.trim() : undefined;
    const status = args.status === 'archived' ? 'archived' : 'active';
    const created = createLibraryProject({ title, slug, niche, preset, group, status });
    rememberWorkspace(created.projectDir);

    if (typeof args.promise === 'string' && args.promise.trim()) {
      const projMdPath = path.join(created.projectDir, 'PROJECT.md');
      if (fs.existsSync(projMdPath)) {
        const cur = fs.readFileSync(projMdPath, 'utf8');
        fs.writeFileSync(
          projMdPath,
          cur.replace('(заполняется перед макетом)', args.promise.trim()),
          'utf8'
        );
      }
    }

    const { manifestPath: newManifestPath, boardsHtmlDir: newHtmlDir } = getBoardPaths(created.projectDir);
    const isBrandNewBoard = !fs.existsSync(newManifestPath);
    const freshManifest = ensureBoardManifest(created.projectDir);
    freshManifest.projectName = title;
    freshManifest.defaultPreset = preset;
    if (preset === 'custom') {
      const cw = clampCustomSize(args.width ?? args.customWidth, freshManifest.defaultCustomWidth || 1080);
      const ch = clampCustomSize(args.height ?? args.customHeight, freshManifest.defaultCustomHeight || 1080);
      freshManifest.defaultCustomWidth = cw;
      freshManifest.defaultCustomHeight = ch;
      if (isBrandNewBoard) {
        const starter = freshManifest.variants.find((v) => v.id === 'Main_1');
        if (starter && starter.preset === 'custom') {
          starter.customWidth = cw;
          starter.customHeight = ch;
          starter.desktopHeight = ch;
          if (starter.file) {
            fs.writeFileSync(
              path.join(newHtmlDir, starter.file),
              ensureDataCids(buildStarterHtmlForPreset('custom', title, starter)),
              'utf8'
            );
          }
        }
      }
    }
    saveBoardManifest(created.projectDir, freshManifest, false);
    return buildAppPayload(created.projectDir, 'Main_1') as unknown as Record<string, unknown>;
  }

  const projectDir = resolveProjectDir(typeof args.projectDir === 'string' ? args.projectDir : undefined);
  const manifest = ensureBoardManifest(projectDir);
  const { boardsHtmlDir, previewsDir, refsDir } = getBoardPaths(projectDir);

  if (action === 'get_state') {
    const focusVariantId = typeof args.focusVariantId === 'string' ? args.focusVariantId : undefined;
    return buildAppPayload(projectDir, focusVariantId) as unknown as Record<string, unknown>;
  }

  if (action === 'save_viewport') {
    const vp = {
      panX: Number.isFinite(Number(args.panX)) ? Number(args.panX) : manifest.viewport.panX,
      panY: Number.isFinite(Number(args.panY)) ? Number(args.panY) : manifest.viewport.panY,
      scale: Math.min(2.0, Math.max(0.04, Number(args.scale) || 0.24)),
    };
    manifest.viewport = vp;
    manifest.pageViewports = manifest.pageViewports || {};
    manifest.pageViewports[manifest.activePageId] = vp;
    if (args.wheelMode === 'pan' || args.wheelMode === 'zoom') {
      manifest.wheelMode = args.wheelMode;
    }
    saveBoardManifest(projectDir, manifest, false);
    return { ok: true };
  }

  // ---- PAGES MANAGEMENT (Main / Lab / Archive / Custom) ----
  if (action === 'switch_page') {
    const pageId = String(args.pageId || 'main');
    if (manifest.pages.some((p) => p.id === pageId)) {
      manifest.activePageId = pageId;
      const savedVp = manifest.pageViewports?.[pageId];
      if (savedVp) manifest.viewport = savedVp;
      saveBoardManifest(projectDir, manifest);
    }
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  if (action === 'create_page') {
    const name = String(args.name || '').trim() || `Page ${manifest.pages.length + 1}`;
    const id = `page-${Date.now()}`;
    const icon = (
      args.icon === 'lab' || args.icon === 'archive' || args.icon === 'star' ? args.icon : 'folder'
    ) as BoardPage['icon'];
    manifest.pages.push({ id, name, icon });
    manifest.activePageId = id;
    saveBoardManifest(projectDir, manifest);
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  if (action === 'rename_page') {
    const page = manifest.pages.find((p) => p.id === String(args.pageId));
    if (page && typeof args.name === 'string' && args.name.trim()) {
      page.name = args.name.trim();
      saveBoardManifest(projectDir, manifest);
    }
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  if (action === 'delete_page') {
    const pageId = String(args.pageId || '');
    if (manifest.pages.length > 1 && pageId !== 'main') {
      manifest.pages = manifest.pages.filter((p) => p.id !== pageId);
      // Move orphaned variants to Archive (or Main) so user work is never lost!
      const fallback = manifest.pages.some((p) => p.id === 'archive') ? 'archive' : manifest.pages[0].id;
      manifest.variants.forEach((v) => {
        if (v.pageId === pageId) v.pageId = fallback;
      });
      if (manifest.activePageId === pageId) manifest.activePageId = manifest.pages[0].id;
      saveBoardManifest(projectDir, manifest);
    }
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  if (action === 'move_variant_to_page') {
    const v = manifest.variants.find((it) => it.id === String(args.variantId));
    const targetPage = manifest.pages.find((p) => p.id === String(args.pageId || 'main'));
    if (v && targetPage && v.pageId !== targetPage.id) {
      pushProjectUndo(projectDir, manifest, `перенос «${v.title}» → ${targetPage.name}`);
      const countOnDest = manifest.variants.filter((it) => it.pageId === targetPage.id).length;
      v.pageId = targetPage.id;
      v.x = 100 + countOnDest * 1980;
      v.y = 120;
      saveBoardManifest(projectDir, manifest);
    }
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  if (action === 'rename_variant') {
    const id = String(args.variantId || '');
    const nextTitle = String(args.title || '').trim();
    const v = manifest.variants.find((it) => it.id === id);
    if (v && nextTitle && nextTitle !== v.title) {
      pushProjectUndo(projectDir, manifest, `переименование «${v.title}» → «${nextTitle}»`);
      v.title = nextTitle;
      v.updatedAt = new Date().toISOString();
      saveBoardManifest(projectDir, manifest);
    }
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  // ---- CANVAS ITEMS POSITIONING ----
  if (action === 'move_item') {
    const kind = String(args.itemKind || 'variant');
    const id = String(args.id || '');
    const x = Math.round(Number(args.x) || 0);
    const y = Math.round(Number(args.y) || 0);
    const target: { x: number; y: number; title?: string } | undefined =
      kind === 'variant'
        ? manifest.variants.find((it) => it.id === id)
        : kind === 'reference'
          ? manifest.references.find((it) => it.id === id)
          : kind === 'sticky'
            ? manifest.stickies.find((it) => it.id === id)
            : undefined;
    // No-op moves (a plain click) must not create an undo step or wipe the redo branch
    if (target && (target.x !== x || target.y !== y)) {
      const what =
        kind === 'variant'
          ? `«${target.title || id}»`
          : kind === 'reference'
            ? `референса «${target.title || 'Референс'}»`
            : 'заметки';
      pushProjectUndo(projectDir, manifest, `перемещение ${what}`);
      target.x = x;
      target.y = y;
    }
    saveBoardManifest(projectDir, manifest);
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  // ---- VARIANTS ----
  if (action === 'upsert_variant') {
    const variantId = String(args.variantId || 'Main_1').replace(/[^a-zA-Z0-9._-]/g, '_');
    const title = String(args.title || variantId);
    const kind = (args.kind === 'url' ? 'url' : 'html') as 'html' | 'url';
    const pageId =
      typeof args.pageId === 'string' && manifest.pages.some((p) => p.id === args.pageId)
        ? args.pageId
        : manifest.activePageId || 'main';

    let existing = manifest.variants.find((v) => v.id === variantId);
    const preset = asValidPreset(
      args.preset,
      existing?.preset || manifest.defaultPreset || 'site'
    );
    const customSize: CustomFrameSize =
      preset === 'custom'
        ? {
            customWidth: clampCustomSize(
              args.width ?? args.customWidth ?? existing?.customWidth ?? manifest.defaultCustomWidth,
              1080
            ),
            customHeight: clampCustomSize(
              args.height ?? args.customHeight ?? existing?.customHeight ?? manifest.defaultCustomHeight,
              1080
            ),
          }
        : {};
    const dSpec = getPresetFrameSpec(preset, 'desktop', customSize);
    const mSpec = getPresetFrameSpec(preset, 'mobile', customSize);
    const devices: 'both' | 'desktop' | 'mobile' =
      preset !== 'site'
        ? 'desktop'
        : args.devices === 'desktop' || args.devices === 'mobile'
          ? args.devices
          : 'both';

    const stepX = preset === 'site' ? 1980 : dSpec.width + 160;
    const idxOnPage = manifest.variants.filter((v) => v.pageId === pageId).length;
    if (!existing) {
      pushProjectUndo(projectDir, manifest, `создание «${title}»`);
      existing = {
        id: variantId,
        pageId,
        title,
        kind,
        preset,
        devices,
        x: 100 + idxOnPage * stepX,
        y: 120,
        desktopHeight: dSpec.height,
        mobileHeight: mSpec.height,
        updatedAt: new Date().toISOString(),
      };
      manifest.variants.push(existing);
    } else if (typeof args.pageId === 'string' && manifest.pages.some((p) => p.id === args.pageId)) {
      existing.pageId = args.pageId;
    }

    existing.title = title;
    existing.kind = kind;
    existing.preset = preset;
    existing.devices = devices;
    if (preset === 'custom') {
      existing.customWidth = customSize.customWidth;
      existing.customHeight = customSize.customHeight;
    } else {
      delete existing.customWidth;
      delete existing.customHeight;
    }
    if (typeof args.notes === 'string') existing.notes = args.notes;
    existing.updatedAt = new Date().toISOString();
    existing.desktopHeight = dSpec.height;
    existing.mobileHeight = mSpec.height;
    delete existing.previewDesktopUrl;
    delete existing.previewMobileUrl;
    delete existing.previewDesktopAt;
    delete existing.previewMobileAt;

    if (kind === 'html') {
      const fileName = `${variantId}.html`;
      const fullPath = path.join(boardsHtmlDir, fileName);
      if (typeof args.htmlContent === 'string' && args.htmlContent.trim()) {
        if (fs.existsSync(fullPath)) {
          const prevRaw = fs.readFileSync(fullPath, 'utf8');
          pushProjectUndo(projectDir, manifest, `обновление HTML «${title}»`, {
            variantId,
            htmlFile: fileName,
            htmlContent: prevRaw,
          });
          saveHtmlHistory(
            projectDir,
            variantId,
            prevRaw,
            manifest.styleOverrides,
            manifest.tokenOverrides
          );
        }
        fs.writeFileSync(fullPath, ensureDataCids(args.htmlContent), 'utf8');
      } else if (!fs.existsSync(fullPath)) {
        fs.writeFileSync(
          fullPath,
          ensureDataCids(buildStarterHtmlForPreset(preset, title, customSize)),
          'utf8'
        );
      }
      existing.file = fileName;
      delete existing.url;
    } else if (kind === 'url' && typeof args.url === 'string') {
      existing.url = args.url.trim();
      try {
        activeUpstreamOrigin = new URL(existing.url).origin;
      } catch {
        // ignore
      }
      delete existing.file;
    }

    saveBoardManifest(projectDir, manifest);
    return buildAppPayload(projectDir, variantId) as unknown as Record<string, unknown>;
  }

  if (action === 'duplicate_variant') {
    const src = manifest.variants.find((v) => v.id === String(args.variantId));
    if (!src) throw new Error('Variant not found');
    pushProjectUndo(projectDir, manifest, `дублирование «${src.title}»`);
    let n = 2;
    let newId = `${src.id}_v${n}`;
    while (manifest.variants.some((v) => v.id === newId)) {
      n++;
      newId = `${src.id}_v${n}`;
    }
    const clone: VariantEntry = {
      ...src,
      id: newId,
      title: `${src.title} v${n}`,
      x:
        Number.isFinite(Number(args.x)) && args.x !== undefined
          ? Math.round(Number(args.x))
          : src.x +
            (src.preset && src.preset !== 'site'
              ? getPresetFrameSpec(src.preset, 'desktop', src).width + 160
              : 1980),
      y: Number.isFinite(Number(args.y)) && args.y !== undefined ? Math.round(Number(args.y)) : src.y,
      updatedAt: new Date().toISOString(),
    };
    delete clone.previewDesktopUrl;
    delete clone.previewMobileUrl;

    if (src.kind === 'html' && src.file) {
      const srcPath = path.join(boardsHtmlDir, src.file);
      const dstFile = `${newId}.html`;
      if (fs.existsSync(srcPath)) {
        fs.copyFileSync(srcPath, path.join(boardsHtmlDir, dstFile));
      }
      clone.file = dstFile;
    }
    manifest.variants.push(clone);
    saveBoardManifest(projectDir, manifest);
    return buildAppPayload(projectDir, newId) as unknown as Record<string, unknown>;
  }

  if (action === 'delete_variant') {
    const id = String(args.variantId || '');
    const target = manifest.variants.find((v) => v.id === id);
    if (!target) return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
    pushProjectUndo(projectDir, manifest, `удаление «${target.title}»`);
    const vPins = manifest.pins.filter((p) => p.variantId === id);
    const vStyles = manifest.styleOverrides.filter((s) => s.variantId === id);
    const vTokens = manifest.tokenOverrides.filter((t) => t.variantId === id);
    manifest.trashedVariants = [
      {
        variant: { ...target },
        pins: vPins,
        styleOverrides: vStyles,
        tokenOverrides: vTokens,
        trashedAt: new Date().toISOString(),
      },
      ...(manifest.trashedVariants || []).filter((t) => t.variant.id !== id),
    ];
    manifest.variants = manifest.variants.filter((v) => v.id !== id);
    manifest.pins = manifest.pins.filter((p) => p.variantId !== id);
    manifest.styleOverrides = manifest.styleOverrides.filter((s) => s.variantId !== id);
    manifest.tokenOverrides = manifest.tokenOverrides.filter((t) => t.variantId !== id);
    saveBoardManifest(projectDir, manifest);
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  if (action === 'restore_trashed_variant') {
    const id = String(args.variantId || '');
    const trashedList = manifest.trashedVariants || [];
    const item = trashedList.find((t) => t.variant.id === id);
    if (!item) return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
    pushProjectUndo(projectDir, manifest, `возврат «${item.variant.title}» из корзины`);
    const destPageId = manifest.pages.some((p) => p.id === item.variant.pageId)
      ? item.variant.pageId
      : 'main';
    let restoredId = item.variant.id;
    let suffix = 2;
    while (manifest.variants.some((v) => v.id === restoredId)) {
      restoredId = `${item.variant.id}_r${suffix++}`;
    }
    manifest.variants.push({
      ...item.variant,
      id: restoredId,
      pageId: destPageId,
      updatedAt: new Date().toISOString(),
    });
    manifest.pins.push(...item.pins.map((p) => ({ ...p, variantId: restoredId })));
    manifest.styleOverrides.push(...item.styleOverrides.map((s) => ({ ...s, variantId: restoredId })));
    manifest.tokenOverrides.push(...item.tokenOverrides.map((t) => ({ ...t, variantId: restoredId })));
    manifest.trashedVariants = trashedList.filter((t) => t.variant.id !== id);
    manifest.activePageId = destPageId;
    saveBoardManifest(projectDir, manifest);
    return buildAppPayload(projectDir, restoredId) as unknown as Record<string, unknown>;
  }

  if (action === 'invalidate_preview') {
    const id = String(args.variantId || '');
    const device = args.device as DeviceKind | undefined;
    const target = manifest.variants.find((v) => v.id === id);
    if (target) {
      if (target.kind === 'url' && target.url) {
        if ((!device || device === 'desktop') && target.devices !== 'mobile') {
          enqueueHeadlessCapture(projectDir, target, 'desktop');
        }
        if ((!device || device === 'mobile') && target.devices !== 'desktop') {
          enqueueHeadlessCapture(projectDir, target, 'mobile');
        }
        target.updatedAt = new Date().toISOString();
        saveBoardManifest(projectDir, manifest);
      } else {
        if (!device || device === 'desktop') {
          target.desktopHeight = getPresetFrameSpec(target.preset, 'desktop', target).height;
          delete target.previewDesktopUrl;
          delete target.previewDesktopAt;
        }
        if (!device || device === 'mobile') {
          target.mobileHeight = getPresetFrameSpec(target.preset, 'mobile', target).height;
          delete target.previewMobileUrl;
          delete target.previewMobileAt;
        }
        target.updatedAt = new Date().toISOString();
        saveBoardManifest(projectDir, manifest);
      }
    }
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  // ---- LIVE PROPERTIES, INLINE TEXT & TWEAKS + UNDO ----
  if (action === 'apply_element_style') {
    const variantId = String(args.variantId || '');
    const device: DeviceKind = args.device === 'mobile' ? 'mobile' : 'desktop';
    const selector = String(args.selector || '');
    const cid = typeof args.cid === 'string' ? args.cid : undefined;
    const tagName = String(args.tagName || 'div');
    const prop = String(args.prop || '');
    const value = String(args.value ?? '');
    // v2.6: several properties as ONE undo step (e.g. picture fit: background-size + position + repeat)
    const multi: Array<[string, string]> =
      args.styles && typeof args.styles === 'object'
        ? Object.entries(args.styles as Record<string, unknown>).map(([k, v]) => [k, String(v ?? '')])
        : [];
    const changes: Array<[string, string]> = multi.length > 0 ? multi : prop ? [[prop, value]] : [];

    const variant = manifest.variants.find((v) => v.id === variantId);
    if (!variant || !selector || changes.length === 0) {
      return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
    }

    const htmlSnapPath =
      variant.kind === 'html' && variant.file ? path.join(boardsHtmlDir, variant.file) : null;
    pushProjectUndo(
      projectDir,
      manifest,
      typeof args.undoLabel === 'string' && args.undoLabel
        ? `${args.undoLabel} в «${variant.title}»`
        : prop === 'translate'
          ? `сдвиг элемента в «${variant.title}»`
          : `правка стиля в «${variant.title}»`,
      htmlSnapPath && fs.existsSync(htmlSnapPath)
        ? {
            variantId,
            htmlFile: variant.file!,
            htmlContent: fs.readFileSync(htmlSnapPath, 'utf8'),
          }
        : undefined,
      variantId
    );

    const entryId = `${variantId}:${device}:${selector}`;
    let entry = manifest.styleOverrides.find((s) => s.id === entryId);
    if (!entry) {
      entry = {
        id: entryId,
        variantId,
        device,
        selector,
        cid,
        tagName,
        styles: {},
        persistedToHtml: variant.kind === 'html',
        updatedAt: new Date().toISOString(),
      };
      manifest.styleOverrides.push(entry);
    }
    for (const [p, v] of changes) {
      if (v.trim() === '') {
        delete entry.styles[p];
      } else {
        entry.styles[p] = v.trim();
      }
    }
    entry.updatedAt = new Date().toISOString();

    if (variant.kind === 'html' && variant.file) {
      const fullPath = path.join(boardsHtmlDir, variant.file);
      if (fs.existsSync(fullPath)) {
        const curHtml = fs.readFileSync(fullPath, 'utf8');
        saveHtmlHistory(
          projectDir,
          variantId,
          curHtml,
          manifest.styleOverrides,
          manifest.tokenOverrides
        );
        const nextHtml = applyOverridesIntoHtmlFile(
          curHtml,
          variantId,
          manifest.styleOverrides,
          manifest.tokenOverrides
        );
        fs.writeFileSync(fullPath, nextHtml, 'utf8');
        entry.persistedToHtml = true;
      }
      delete variant.previewDesktopUrl;
      delete variant.previewMobileUrl;
    } else {
      entry.persistedToHtml = false;
    }

    saveBoardManifest(projectDir, manifest);
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  // v2.6: replace the picture of <img> or of a block with background-image: url(...)
  if (action === 'replace_element_image') {
    const variantId = String(args.variantId || '');
    const device: DeviceKind = args.device === 'mobile' ? 'mobile' : 'desktop';
    const selector = String(args.selector || '');
    const cid = typeof args.cid === 'string' ? args.cid : undefined;
    const tagName = String(args.tagName || 'img');
    const kind: 'img' | 'bg' = args.kind === 'bg' ? 'bg' : 'img';
    const dataUrl = String(args.dataUrl || '');
    const variant = manifest.variants.find((v) => v.id === variantId);
    const m = dataUrl.match(/^data:image\/(png|jpe?g|webp|gif|avif|svg\+xml);base64,(.+)$/i);
    if (!variant || !selector || !m) {
      throw new Error('Нужен выбранный элемент и картинка PNG / JPG / WebP / GIF / AVIF / SVG');
    }
    const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase().replace('+xml', '');
    const { mediaDir } = getBoardPaths(projectDir);
    fs.mkdirSync(mediaDir, { recursive: true });
    const fileName = `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${ext}`;
    const filePath = path.join(mediaDir, fileName);
    fs.writeFileSync(filePath, Buffer.from(m[2], 'base64'));
    const src = `/__db/media/${encodeURIComponent(fileName)}?project=${encodeURIComponent(projectDir)}`;

    const htmlPath =
      variant.kind === 'html' && variant.file ? path.join(boardsHtmlDir, variant.file) : null;
    const curHtml = htmlPath && fs.existsSync(htmlPath) ? fs.readFileSync(htmlPath, 'utf8') : null;

    if (kind === 'img' && curHtml !== null && htmlPath) {
      if (!cid) throw new Error('У картинки нет data-cid — откройте макет заново и выберите её ещё раз');
      const escapedCid = cid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const tagRe = new RegExp(`<img\\b[^>]*\\bdata-cid="${escapedCid}"[^>]*>`, 'i');
      const found = curHtml.match(tagRe);
      if (!found) throw new Error('Картинка не найдена в HTML макета');
      pushProjectUndo(projectDir, manifest, `замена фото в «${variant.title}»`, {
        variantId,
        htmlFile: variant.file!,
        htmlContent: curHtml,
      });
      // `srcset` would keep showing the old picture — drop it; <source> inside <picture> too
      let nextTag = found[0].replace(/\s(?:srcset|sizes)=("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
      nextTag = /\ssrc=("[^"]*"|'[^']*'|[^\s>]+)/i.test(nextTag)
        ? nextTag.replace(/\ssrc=("[^"]*"|'[^']*'|[^\s>]+)/i, ` src="${src}"`)
        : nextTag.replace(/^<img\b/i, `<img src="${src}"`);
      let nextHtml = curHtml.replace(found[0], nextTag);
      nextHtml = nextHtml.replace(/<picture\b[^>]*>[\s\S]*?<\/picture>/gi, (block) =>
        block.includes(`data-cid="${cid}"`) ? block.replace(/<source\b[^>]*>\s*/gi, '') : block
      );
      fs.writeFileSync(htmlPath, nextHtml, 'utf8');
      delete variant.previewDesktopUrl;
      delete variant.previewMobileUrl;
      variant.updatedAt = new Date().toISOString();
      saveBoardManifest(projectDir, manifest);
      return { ...buildAppPayload(projectDir), imageSrc: src } as unknown as Record<string, unknown>;
    }

    // background-image (any variant) or <img> of a `url` variant: board-side override, originals untouched
    pushProjectUndo(
      projectDir,
      manifest,
      `замена фото в «${variant.title}»`,
      curHtml !== null && htmlPath ? { variantId, htmlFile: variant.file!, htmlContent: curHtml } : undefined,
      variantId
    );
    const entryId = `${variantId}:${device}:${selector}`;
    let entry = manifest.styleOverrides.find((st) => st.id === entryId);
    if (!entry) {
      entry = {
        id: entryId,
        variantId,
        device,
        selector,
        cid,
        tagName,
        styles: {},
        persistedToHtml: false,
        updatedAt: new Date().toISOString(),
      };
      manifest.styleOverrides.push(entry);
    }
    if (kind === 'bg') {
      entry.styles.backgroundImage = `url("${src}")`;
    } else {
      entry.imageSrcOverride = src;
      entry.imageKind = 'img';
    }
    entry.imageFilePath = filePath;
    entry.updatedAt = new Date().toISOString();
    if (curHtml !== null && htmlPath) {
      fs.writeFileSync(
        htmlPath,
        applyOverridesIntoHtmlFile(curHtml, variantId, manifest.styleOverrides, manifest.tokenOverrides),
        'utf8'
      );
      entry.persistedToHtml = true;
    } else {
      entry.persistedToHtml = false;
    }
    delete variant.previewDesktopUrl;
    delete variant.previewMobileUrl;
    saveBoardManifest(projectDir, manifest);
    return { ...buildAppPayload(projectDir), imageSrc: src } as unknown as Record<string, unknown>;
  }

  if (action === 'apply_element_text') {
    const variantId = String(args.variantId || '');
    const device: DeviceKind = args.device === 'mobile' ? 'mobile' : 'desktop';
    const selector = String(args.selector || '');
    const cid = typeof args.cid === 'string' ? args.cid : undefined;
    const tagName = String(args.tagName || 'span');
    const newText = String(args.newText ?? '');
    const newHtml = typeof args.newHtml === 'string' ? args.newHtml : undefined;

    const variant = manifest.variants.find((v) => v.id === variantId);
    if (!variant) return buildAppPayload(projectDir) as unknown as Record<string, unknown>;

    if (variant.kind === 'html' && variant.file && cid) {
      const fullPath = path.join(boardsHtmlDir, variant.file);
      if (fs.existsSync(fullPath)) {
        const curHtml = fs.readFileSync(fullPath, 'utf8');
        pushProjectUndo(projectDir, manifest, `правка текста в «${variant.title}»`, {
          variantId,
          htmlFile: variant.file,
          htmlContent: curHtml,
        });
        saveHtmlHistory(
          projectDir,
          variantId,
          curHtml,
          manifest.styleOverrides,
          manifest.tokenOverrides
        );
        const { html, matched } = replaceTextByCidInHtml(curHtml, cid, newText, newHtml);
        if (matched) {
          fs.writeFileSync(fullPath, html, 'utf8');
          delete variant.previewDesktopUrl;
          delete variant.previewMobileUrl;
          saveBoardManifest(projectDir, manifest);
          return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
        }
      }
    }

    // URL variant: record pending text override
    pushProjectUndo(projectDir, manifest, `правка текста в «${variant.title}»`, undefined, variantId);
    const entryId = `${variantId}:${device}:${selector}`;
    let entry = manifest.styleOverrides.find((s) => s.id === entryId);
    if (!entry) {
      entry = {
        id: entryId,
        variantId,
        device,
        selector,
        cid,
        tagName,
        styles: {},
        persistedToHtml: false,
        updatedAt: new Date().toISOString(),
      };
      manifest.styleOverrides.push(entry);
    }
    entry.textOverride = newText;
    entry.persistedToHtml = false;
    entry.updatedAt = new Date().toISOString();
    saveBoardManifest(projectDir, manifest);
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  if (action === 'apply_root_token') {
    const variantId = String(args.variantId || '');
    const tokenName = String(args.tokenName || '');
    const tokenValue = String(args.tokenValue ?? '');
    const variant = manifest.variants.find((v) => v.id === variantId);
    if (!variant || !tokenName.startsWith('--')) {
      return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
    }
    const htmlTokPath =
      variant.kind === 'html' && variant.file ? path.join(boardsHtmlDir, variant.file) : null;
    pushProjectUndo(
      projectDir,
      manifest,
      `правка токена ${tokenName} в «${variant.title}»`,
      htmlTokPath && fs.existsSync(htmlTokPath)
        ? {
            variantId,
            htmlFile: variant.file!,
            htmlContent: fs.readFileSync(htmlTokPath, 'utf8'),
          }
        : undefined,
      variantId
    );

    let tok = manifest.tokenOverrides.find((t) => t.variantId === variantId);
    if (!tok) {
      tok = { variantId, tokens: {}, persistedToHtml: variant.kind === 'html' };
      manifest.tokenOverrides.push(tok);
    }
    if (!tokenValue.trim()) {
      delete tok.tokens[tokenName];
    } else {
      tok.tokens[tokenName] = tokenValue.trim();
    }

    if (variant.kind === 'html' && variant.file) {
      const fullPath = path.join(boardsHtmlDir, variant.file);
      if (fs.existsSync(fullPath)) {
        const curHtml = fs.readFileSync(fullPath, 'utf8');
        saveHtmlHistory(
          projectDir,
          variantId,
          curHtml,
          manifest.styleOverrides,
          manifest.tokenOverrides
        );
        const nextHtml = applyOverridesIntoHtmlFile(
          curHtml,
          variantId,
          manifest.styleOverrides,
          manifest.tokenOverrides
        );
        fs.writeFileSync(fullPath, nextHtml, 'utf8');
        tok.persistedToHtml = true;
      }
      delete variant.previewDesktopUrl;
      delete variant.previewMobileUrl;
    } else {
      tok.persistedToHtml = false;
    }

    saveBoardManifest(projectDir, manifest);
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  if (action === 'reset_variant_overrides') {
    const variantId = String(args.variantId || '');
    manifest.styleOverrides = manifest.styleOverrides.filter((s) => s.variantId !== variantId);
    manifest.tokenOverrides = manifest.tokenOverrides.filter((t) => t.variantId !== variantId);
    const variant = manifest.variants.find((v) => v.id === variantId);
    if (variant) {
      if (variant.kind === 'html' && variant.file) {
        const fullPath = path.join(boardsHtmlDir, variant.file);
        if (fs.existsSync(fullPath)) {
          const cur = fs.readFileSync(fullPath, 'utf8');
          fs.writeFileSync(
            fullPath,
            cur.replace(/<style id="__db-persisted-overrides">[\s\S]*?<\/style>\n?/gi, ''),
            'utf8'
          );
        }
        delete variant.previewDesktopUrl;
        delete variant.previewMobileUrl;
      }
    }
    saveBoardManifest(projectDir, manifest);
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  if (action === 'undo_board' || action === 'undo_variant' || action === 'redo_board') {
    const isRedo = action === 'redo_board';
    const popped = popProjectStack(projectDir, isRedo ? '_board_redo' : '_board');
    if (popped) {
      // Save the current state on the opposite stack so the step can be re-applied (⌘Z ↔ ⌘⇧Z)
      let inverseHtml: { variantId: string; htmlFile: string; htmlContent: string } | undefined;
      if (popped.kind === 'html' && popped.htmlFile) {
        const curPath = path.join(boardsHtmlDir, popped.htmlFile);
        if (fs.existsSync(curPath)) {
          inverseHtml = {
            variantId: popped.variantId || '',
            htmlFile: popped.htmlFile,
            htmlContent: fs.readFileSync(curPath, 'utf8'),
          };
        }
      }
      writeProjectUndoEntry(
        projectDir,
        isRedo ? '_board' : '_board_redo',
        buildProjectUndoEntry(manifest, popped.label, inverseHtml, popped.variantId)
      );

      manifest.variants = popped.variants;
      manifest.trashedVariants = popped.trashedVariants || [];
      manifest.pins = popped.pins;
      manifest.styleOverrides = popped.styleOverrides;
      manifest.tokenOverrides = popped.tokenOverrides;
      // Snapshots from v2.4.0 and older have no references/stickies — keep the current ones then
      if (Array.isArray(popped.references)) manifest.references = popped.references;
      if (Array.isArray(popped.stickies)) manifest.stickies = popped.stickies;
      if (popped.activePageId && manifest.pages.some((p) => p.id === popped.activePageId)) {
        manifest.activePageId = popped.activePageId;
      }
      if (popped.kind === 'html' && popped.htmlFile && popped.htmlContent !== undefined) {
        fs.writeFileSync(path.join(boardsHtmlDir, popped.htmlFile), popped.htmlContent, 'utf8');
        const restoredVar = manifest.variants.find((v) => v.id === popped.variantId);
        if (restoredVar) {
          delete restoredVar.previewDesktopUrl;
          delete restoredVar.previewMobileUrl;
        }
      }
      saveBoardManifest(projectDir, manifest);
      const payload = buildAppPayload(projectDir) as unknown as Record<string, unknown>;
      return {
        ...payload,
        undoneLabel: popped.label,
        undoneKind: popped.kind,
        undoneVariantId: popped.variantId || null,
      };
    }

    if (isRedo) {
      const payload = buildAppPayload(projectDir) as unknown as Record<string, unknown>;
      return { ...payload, undoneLabel: null };
    }

    // Legacy fallback for pre-existing per-variant HTML history
    const variantId = String(args.variantId || '');
    const variant = manifest.variants.find((v) => v.id === variantId);
    if (variant && variant.kind === 'html' && variant.file) {
      const prev = popHtmlHistory(projectDir, variantId);
      if (prev !== null) {
        fs.writeFileSync(path.join(boardsHtmlDir, variant.file), prev.html, 'utf8');
        if (prev.styleOverrides) {
          manifest.styleOverrides = [
            ...manifest.styleOverrides.filter((s) => s.variantId !== variantId),
            ...prev.styleOverrides,
          ];
        }
        if (prev.tokenOverrides) {
          manifest.tokenOverrides = [
            ...manifest.tokenOverrides.filter((t) => t.variantId !== variantId),
            ...prev.tokenOverrides,
          ];
        }
        delete variant.previewDesktopUrl;
        delete variant.previewMobileUrl;
        saveBoardManifest(projectDir, manifest);
        const payload = buildAppPayload(projectDir) as unknown as Record<string, unknown>;
        return { ...payload, undoneLabel: `правка HTML «${variant.title}»`, undoneKind: 'html' };
      }
    }
    const payload = buildAppPayload(projectDir) as unknown as Record<string, unknown>;
    return { ...payload, undoneLabel: null };
  }

  // ---- STICKY NOTES ----
  if (action === 'upsert_sticky') {
    const id = typeof args.id === 'string' && args.id ? args.id : `sticky-${Date.now()}`;
    const existing = manifest.stickies.find((s) => s.id === id);
    if (existing) {
      const next = { ...existing };
      if (typeof args.text === 'string') next.text = args.text;
      if (args.color === 'amber' || args.color === 'coral' || args.color === 'slate') {
        next.color = args.color;
      }
      if (args.width !== undefined && Number.isFinite(Number(args.width))) next.width = Math.max(180, Math.round(Number(args.width)));
      if (args.height !== undefined && Number.isFinite(Number(args.height))) next.height = Math.max(110, Math.round(Number(args.height)));
      const changed =
        next.text !== existing.text ||
        next.color !== existing.color ||
        next.width !== existing.width ||
        next.height !== existing.height;
      if (changed) {
        pushProjectUndo(
          projectDir,
          manifest,
          next.text !== existing.text
            ? 'правка текста заметки'
            : next.color !== existing.color
              ? 'цвет заметки'
              : 'размер заметки'
        );
        Object.assign(existing, next);
      }
    } else {
      pushProjectUndo(projectDir, manifest, 'новая заметка');
      manifest.stickies.push({
        id,
        pageId: manifest.activePageId,
        text: typeof args.text === 'string' ? args.text : '',
        color:
          args.color === 'coral' || args.color === 'slate' ? args.color : 'amber',
        width: Number.isFinite(Number(args.width)) ? Math.round(Number(args.width)) : 260,
        height: Number.isFinite(Number(args.height)) ? Math.round(Number(args.height)) : 150,
        x: Number.isFinite(Number(args.x)) ? Math.round(Number(args.x)) : 140,
        y: Number.isFinite(Number(args.y)) ? Math.round(Number(args.y)) : -260,
      });
    }
    saveBoardManifest(projectDir, manifest);
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  if (action === 'delete_sticky') {
    if (manifest.stickies.some((s) => s.id === String(args.stickyId))) {
      pushProjectUndo(projectDir, manifest, 'удаление заметки');
    }
    manifest.stickies = manifest.stickies.filter((s) => s.id !== String(args.stickyId));
    saveBoardManifest(projectDir, manifest);
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  // ---- COMMENT PINS ----
  if (action === 'add_pin') {
    const pinNumber = manifest.nextPinNumber || 1;
    manifest.nextPinNumber = pinNumber + 1;
    const rawRect = (args.rectPx || {}) as Record<string, unknown>;
    const newPin: CommentPin = {
      id: `pin-${Date.now()}-${pinNumber}`,
      number: pinNumber,
      variantId: String(args.variantId || 'Main_1'),
      device: args.device === 'mobile' ? 'mobile' : 'desktop',
      selector: String(args.selector || 'body'),
      cid: typeof args.cid === 'string' ? args.cid : undefined,
      tagName: String(args.tagName || 'div'),
      textSnippet: String(args.textSnippet || '').slice(0, 90),
      xPct: Number(args.xPct) || 50,
      yPct: Number(args.yPct) || 50,
      scrollY: Number(args.scrollY) || 0,
      rectPx: {
        x: Number(rawRect.x) || 0,
        y: Number(rawRect.y) || 0,
        w: Number(rawRect.w) || 0,
        h: Number(rawRect.h) || 0,
      },
      comment: String(args.comment || '').trim(),
      resolved: false,
      createdAt: new Date().toISOString(),
    };
    manifest.pins.push(newPin);
    saveBoardManifest(projectDir, manifest);
    return {
      ...buildAppPayload(projectDir),
      createdPin: newPin,
    } as unknown as Record<string, unknown>;
  }

  if (action === 'update_pin') {
    const pin = manifest.pins.find((p) => p.id === String(args.pinId));
    if (pin) {
      if (typeof args.comment === 'string') pin.comment = args.comment.trim();
      if (typeof args.resolved === 'boolean') {
        pin.resolved = args.resolved;
        if (args.resolved) {
          pin.resolvedAt = new Date().toISOString();
          if (typeof args.resolution === 'string' && args.resolution.trim()) {
            pin.resolution = args.resolution.trim().slice(0, 240);
          }
        } else {
          // Reopen: forget what the agent said it changed
          delete pin.resolution;
          delete pin.resolvedAt;
        }
      }
      saveBoardManifest(projectDir, manifest);
    }
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  if (action === 'delete_pin') {
    manifest.pins = manifest.pins.filter((p) => p.id !== String(args.pinId));
    saveBoardManifest(projectDir, manifest);
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  if (action === 'resolve_pins' || action === 'resolve_comments') {
    // Optional per-pin notes: [{ pin: 3, note: "Увеличил отступ до 24px" }]
    const resolutionNotes = new Map<number, string>();
    if (Array.isArray(args.resolutions)) {
      args.resolutions.forEach((r) => {
        if (!r || typeof r !== 'object') return;
        const rec = r as Record<string, unknown>;
        const num = Number(rec.pin ?? rec.pinNumber ?? rec.number);
        const note = typeof rec.note === 'string' ? rec.note.trim() : '';
        if (Number.isFinite(num) && num > 0) resolutionNotes.set(num, note.slice(0, 240));
      });
    }
    const pinNumbers = Array.isArray(args.pinNumbers)
      ? args.pinNumbers.map((n) => Number(n))
      : [];
    resolutionNotes.forEach((_note, num) => {
      if (!pinNumbers.includes(num)) pinNumbers.push(num);
    });
    const targetVariant = typeof args.variantId === 'string' ? args.variantId : undefined;
    const refreshPreviews = args.refreshPreviews !== false;
    const clearAppliedOverrides = Boolean(args.clearAppliedOverrides);

    const touchedVariants = new Set<string>();
    manifest.pins.forEach((p) => {
      const matchByNum = pinNumbers.length > 0 && pinNumbers.includes(p.number);
      const matchByVar = pinNumbers.length === 0 && targetVariant && p.variantId === targetVariant;
      const matchAll = pinNumbers.length === 0 && !targetVariant;
      if ((matchByNum || matchByVar || matchAll) && !p.resolved) {
        p.resolved = true;
        p.resolvedAt = new Date().toISOString();
        touchedVariants.add(p.variantId);
      }
      const note = resolutionNotes.get(p.number);
      if (matchByNum && note) p.resolution = note;
    });

    if (clearAppliedOverrides) {
      if (targetVariant) {
        manifest.styleOverrides = manifest.styleOverrides.filter(
          (s) => s.variantId !== targetVariant || s.persistedToHtml
        );
        manifest.tokenOverrides = manifest.tokenOverrides.filter(
          (t) => t.variantId !== targetVariant || t.persistedToHtml
        );
        touchedVariants.add(targetVariant);
      } else {
        manifest.styleOverrides = manifest.styleOverrides.filter((s) => s.persistedToHtml);
        manifest.tokenOverrides = manifest.tokenOverrides.filter((t) => t.persistedToHtml);
      }
    }

    if (refreshPreviews) {
      const idsToRefresh =
        touchedVariants.size > 0
          ? Array.from(touchedVariants)
          : targetVariant
            ? [targetVariant]
            : manifest.variants.map((v) => v.id);
      idsToRefresh.forEach((vid) => {
        const v = manifest.variants.find((it) => it.id === vid);
        if (v) {
          delete v.previewDesktopUrl;
          delete v.previewMobileUrl;
          v.updatedAt = new Date().toISOString();
          const dJpg = path.join(previewsDir, `${vid}-desktop.jpg`);
          const mJpg = path.join(previewsDir, `${vid}-mobile.jpg`);
          if (fs.existsSync(dJpg)) fs.unlinkSync(dJpg);
          if (fs.existsSync(mJpg)) fs.unlinkSync(mJpg);
        }
      });
    }

    saveBoardManifest(projectDir, manifest);
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  if (action === 'clear_resolved_pins') {
    manifest.pins = manifest.pins.filter((p) => !p.resolved);
    if (manifest.pins.length === 0) manifest.nextPinNumber = 1;
    saveBoardManifest(projectDir, manifest);
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  // ---- REFERENCES ----
  if (action === 'add_reference') {
    pushProjectUndo(projectDir, manifest, `новый референс «${String(args.title || 'Референс')}»`);
    const refId = `ref-${Date.now()}`;
    let savedImgUrl: string | undefined;
    if (typeof args.dataUrl === 'string' && args.dataUrl.startsWith('data:image/')) {
      const m = args.dataUrl.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
      if (m) {
        const ext = m[1] === 'jpeg' ? 'jpg' : m[1].replace('+xml', '');
        const fileName = `${refId}.${ext}`;
        fs.writeFileSync(path.join(refsDir, fileName), Buffer.from(m[2], 'base64'));
        savedImgUrl = `/__db/ref/${encodeURIComponent(fileName)}?project=${encodeURIComponent(projectDir)}`;
      }
    }
    const idx = manifest.references.filter((r) => r.pageId === manifest.activePageId).length;
    manifest.references.push({
      id: refId,
      pageId: manifest.activePageId,
      title: String(args.title || 'Референс'),
      imageUrl: savedImgUrl,
      sourceUrl: typeof args.sourceUrl === 'string' ? args.sourceUrl : undefined,
      notes: typeof args.notes === 'string' ? args.notes : undefined,
      x: 100 + idx * 500,
      y: -480,
    });
    saveBoardManifest(projectDir, manifest);
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  if (action === 'update_reference') {
    const refItem = manifest.references.find((r) => r.id === String(args.referenceId || ''));
    if (refItem) {
      const next = { ...refItem };
      if (typeof args.title === 'string') next.title = args.title;
      if (typeof args.notes === 'string') next.notes = args.notes;
      if (args.width !== undefined && Number.isFinite(Number(args.width))) {
        next.width = Math.min(980, Math.max(240, Math.round(Number(args.width))));
      }
      const changed =
        next.title !== refItem.title ||
        (next.notes || '') !== (refItem.notes || '') ||
        next.width !== refItem.width;
      if (changed) {
        pushProjectUndo(
          projectDir,
          manifest,
          next.title !== refItem.title
            ? `переименование референса «${next.title}»`
            : next.width !== refItem.width
              ? `размер референса «${refItem.title}»`
              : `подпись референса «${refItem.title}»`
        );
        Object.assign(refItem, next);
        saveBoardManifest(projectDir, manifest);
      }
    }
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  if (action === 'delete_reference') {
    const refId = String(args.referenceId || '');
    const refItem = manifest.references.find((r) => r.id === refId);
    if (refItem) pushProjectUndo(projectDir, manifest, `удаление референса «${refItem.title}»`);
    // The image file in .board/references/ is intentionally kept so ⌘Z restores the card with it
    manifest.references = manifest.references.filter((r) => r.id !== refId);
    saveBoardManifest(projectDir, manifest);
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  if (action === 'duplicate_reference') {
    const src = manifest.references.find((r) => r.id === String(args.referenceId || ''));
    if (!src) return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
    pushProjectUndo(projectDir, manifest, `дубликат референса «${src.title}»`);
    manifest.references.push({
      ...src,
      id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      x: Number.isFinite(Number(args.x)) && args.x !== undefined ? Math.round(Number(args.x)) : src.x + 40,
      y: Number.isFinite(Number(args.y)) && args.y !== undefined ? Math.round(Number(args.y)) : src.y + 40,
    });
    saveBoardManifest(projectDir, manifest);
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  if (action === 'duplicate_sticky') {
    const src = manifest.stickies.find((s) => s.id === String(args.stickyId || ''));
    if (!src) return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
    pushProjectUndo(projectDir, manifest, 'дубликат заметки');
    manifest.stickies.push({
      ...src,
      id: `sticky-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      x: Number.isFinite(Number(args.x)) && args.x !== undefined ? Math.round(Number(args.x)) : src.x + 40,
      y: Number.isFinite(Number(args.y)) && args.y !== undefined ? Math.round(Number(args.y)) : src.y + 40,
    });
    saveBoardManifest(projectDir, manifest);
    return buildAppPayload(projectDir) as unknown as Record<string, unknown>;
  }

  throw new Error(`Unknown action: ${action}`);
}

// ============================================================================
// LOCAL HTTP SERVER (FULL-HEIGHT SNAPSHOTS, SAME-ORIGIN PROXY, SSE, RPC)
// ============================================================================
async function startBoardHttpServer(): Promise<number> {
  const tryListen = (port: number): Promise<number> =>
    new Promise((resolve, reject) => {
      const srv = http.createServer(async (req, res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, HEAD, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
        if (req.method === 'OPTIONS') {
          res.writeHead(204);
          res.end();
          return;
        }

        const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${port}`);
        const pathname = reqUrl.pathname;

        if (pathname === '/__db/board' || pathname === '/board') {
          if (!fs.existsSync(APP_HTML_PATH)) {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Design Board UI bundle not built yet');
            return;
          }
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(fs.readFileSync(APP_HTML_PATH, 'utf8'));
          return;
        }

        if (pathname === '/__db/overlay.js') {
          if (!fs.existsSync(OVERLAY_JS_PATH)) {
            res.writeHead(404, { 'Content-Type': 'application/javascript' });
            res.end('// overlay bundle missing');
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'application/javascript; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end(fs.readFileSync(OVERLAY_JS_PATH));
          return;
        }

        if (pathname === '/__db/api/state') {
          const projectDir = resolveProjectDir(reqUrl.searchParams.get('project') || undefined);
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(buildAppPayload(projectDir)));
          return;
        }

        if (pathname === '/__db/api/events') {
          const projectDir = resolveProjectDir(reqUrl.searchParams.get('project') || undefined);
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
          });
          res.write(`event: connected\ndata: {"ok":true}\n\n`);
          let subs = sseClients.get(projectDir);
          if (!subs) {
            subs = new Set();
            sseClients.set(projectDir, subs);
          }
          subs.add(res);
          ensureProjectPreviewWatchers(projectDir);
          const mf = ensureBoardManifest(projectDir);
          checkAndEnqueueStaleUrlPreviews(projectDir, mf);

          req.on('close', () => {
            subs?.delete(res);
            if (subs && subs.size === 0) {
              sseClients.delete(projectDir);
              closeProjectPreviewWatchers(projectDir);
            }
          });
          return;
        }

        if (pathname === '/__db/api/play-heartbeat' && req.method === 'POST') {
          try {
            const body = await readJsonBody(req);
            const projectDir = resolveProjectDir(
              typeof body.projectDir === 'string' ? body.projectDir : undefined
            );
            const variantId = String(body.variantId || '');
            const mf = ensureBoardManifest(projectDir);
            const variant = mf.variants.find((v) => v.id === variantId);
            if (variant?.kind === 'url' && variant.url) {
              touchUpstreamActivity(new URL(variant.url).origin);
            }
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: true }));
          } catch {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false }));
          }
          return;
        }

        if (pathname === '/__db/api/start-upstream' && req.method === 'POST') {
          try {
            const body = await readJsonBody(req);
            const rawOrigin = String(body.origin || '').trim();
            if (!/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/?$/i.test(rawOrigin)) {
              res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify({ ok: false, error: 'Некорректный адрес локального сервера' }));
              return;
            }
            const ok = await ensureUpstreamForOrigin(rawOrigin);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok }));
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: String(err) }));
          }
          return;
        }

        if (pathname === '/__db/api/rpc' && req.method === 'POST') {
          try {
            const body = await readJsonBody(req);
            const action = String(body.action || '');
            const args = ((body.args || {}) as Record<string, unknown>);
            const result = executeBoardAction(action, args);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(result));
          } catch (err) {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: String(err) }));
          }
          return;
        }

        // Save full-height JPEG preview + measured fullHeight!
        if (pathname === '/__db/api/save-preview' && req.method === 'POST') {
          try {
            const body = await readJsonBody(req);
            const projectDir = resolveProjectDir(typeof body.projectDir === 'string' ? body.projectDir : undefined);
            const variantId = String(body.variantId || '').replace(/[^a-zA-Z0-9._-]/g, '_');
            const device = body.device === 'mobile' ? 'mobile' : 'desktop';
            const measuredHeight = Math.round(Number(body.pageHeight) || (device === 'mobile' ? 844 : 900));
            const dataUrl = String(body.dataUrl || '');
            const match = dataUrl.match(/^data:image\/(?:jpeg|jpg|png);base64,(.+)$/);
            if (!variantId || !match) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ ok: false, error: 'Invalid image dataUrl' }));
              return;
            }
            const { previewsDir } = getBoardPaths(projectDir);
            const fileName = `${variantId}-${device}.jpg`;
            fs.writeFileSync(path.join(previewsDir, fileName), Buffer.from(match[1], 'base64'));

            const manifest = ensureBoardManifest(projectDir);
            const target = manifest.variants.find((v) => v.id === variantId);
            const ts = Date.now();
            const previewUrl = `/__db/preview/${encodeURIComponent(fileName)}?project=${encodeURIComponent(
              projectDir
            )}&v=${ts}`;

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: true, previewUrl, pageHeight: measuredHeight }));

            if (target) {
              const dSpec = getPresetFrameSpec(target.preset, 'desktop', target);
              const mSpec = getPresetFrameSpec(target.preset, 'mobile', target);
              if (device === 'mobile') {
                target.previewMobileUrl = previewUrl;
                target.previewMobileAt = new Date().toISOString();
                target.mobileHeight = mSpec.height;
              } else {
                target.previewDesktopUrl = previewUrl;
                target.previewDesktopAt = new Date().toISOString();
                target.desktopHeight = dSpec.height;
              }
              setImmediate(() => saveBoardManifest(projectDir, manifest));
            }
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: String(err) }));
          }
          return;
        }

        if (pathname.startsWith('/__db/preview/')) {
          const fileName = path.basename(decodeURIComponent(pathname.slice('/__db/preview/'.length)));
          const projectDir = resolveProjectDir(reqUrl.searchParams.get('project') || undefined);
          const { previewsDir } = getBoardPaths(projectDir);
          const filePath = path.join(previewsDir, fileName);
          if (!fs.existsSync(filePath)) {
            res.writeHead(404);
            res.end('Preview not found');
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'image/jpeg',
            'Cache-Control': 'public, max-age=3600',
          });
          res.end(fs.readFileSync(filePath));
          return;
        }

        if (pathname.startsWith('/__db/ref/')) {
          const fileName = path.basename(decodeURIComponent(pathname.slice('/__db/ref/'.length)));
          const projectDir = resolveProjectDir(reqUrl.searchParams.get('project') || undefined);
          const { refsDir } = getBoardPaths(projectDir);
          let imgPath = path.join(refsDir, fileName);
          if (!fs.existsSync(imgPath)) {
            imgPath = path.join(projectDir, '.canvas', 'references', fileName);
          }
          if (!fs.existsSync(imgPath)) {
            res.writeHead(404);
            res.end('Reference not found');
            return;
          }
          const ext = path.extname(fileName).toLowerCase();
          const mime =
            ext === '.png'
              ? 'image/png'
              : ext === '.webp'
                ? 'image/webp'
                : ext === '.svg'
                  ? 'image/svg+xml'
                  : 'image/jpeg';
          res.writeHead(200, { 'Content-Type': mime });
          res.end(fs.readFileSync(imgPath));
          return;
        }

        if (pathname.startsWith('/__db/mobile-preview/')) {
          const variantId = decodeURIComponent(pathname.slice('/__db/mobile-preview/'.length));
          const projectDir = resolveProjectDir(reqUrl.searchParams.get('project') || undefined);
          const manifest = ensureBoardManifest(projectDir);
          const variant = manifest.variants.find((v) => v.id === variantId);
          if (!variant) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(`Вариант ${variantId} не найден`);
            return;
          }
          const iframeRenderUrl = `/__db/render/${encodeURIComponent(
            variant.id
          )}?device=mobile&mode=play&project=${encodeURIComponent(projectDir)}`;
          const boardUrl = `/__db/board?project=${encodeURIComponent(projectDir)}`;
          const pageHtml = buildMobileMockupShowcaseHtml({
            variantId: variant.id,
            title: variant.title,
            targetUrl: iframeRenderUrl,
            boardUrl,
          });
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(pageHtml);
          return;
        }

        if (pathname.startsWith('/__db/assets/')) {
          const relPath = pathname.slice('/__db/assets/'.length);
          const projectDir = resolveProjectDir(reqUrl.searchParams.get('project') || undefined);
          const found = resolveSafeLocalAsset(projectDir, relPath);
          if (!found) {
            res.writeHead(404);
            res.end('Asset not found');
            return;
          }
          res.writeHead(200, {
            'Content-Type': mimeFromExt(found),
            'Cache-Control': 'no-cache',
          });
          res.end(fs.readFileSync(found));
          return;
        }

        if (pathname.startsWith('/__db/export-html/')) {
          const variantId = decodeURIComponent(pathname.slice('/__db/export-html/'.length));
          const projectDir = resolveProjectDir(reqUrl.searchParams.get('project') || undefined);
          const manifest = ensureBoardManifest(projectDir);
          const variant = manifest.variants.find((v) => v.id === variantId);
          if (!variant) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(`Вариант ${variantId} не найден`);
            return;
          }
          const safeFilename = `${variant.id.replace(/[^a-zA-Z0-9._-]/g, '_')}.html`;
          if (variant.kind === 'html' && variant.file) {
            const { boardsHtmlDir } = getBoardPaths(projectDir);
            const filePath = path.join(boardsHtmlDir, variant.file);
            if (fs.existsSync(filePath)) {
              const rawHtml = fs.readFileSync(filePath, 'utf8');
              const cleanHtml = await buildSelfContainedExportHtml(rawHtml, {
                projectDir,
                variant,
                manifest,
              });
              res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Content-Disposition': `attachment; filename="${safeFilename}"`,
                'Cache-Control': 'no-store',
              });
              res.end(cleanHtml);
              return;
            }
          }
          if (variant.kind === 'url' && variant.url) {
            try {
              let rawHtml = '';
              try {
                const upstreamRes = await fetch(variant.url);
                if (upstreamRes.ok) {
                  rawHtml = await upstreamRes.text();
                }
              } catch {
                // fallback to local .board/preview/<file> if dev_server is stopped
              }
              if (!rawHtml) {
                const parsedUrl = new URL(variant.url);
                const baseFile = path.basename(decodeURIComponent(parsedUrl.pathname));
                const localPreviewHtml = path.join(
                  getBoardPaths(projectDir).boardDir,
                  'preview',
                  baseFile
                );
                if (fs.existsSync(localPreviewHtml)) {
                  rawHtml = fs.readFileSync(localPreviewHtml, 'utf8');
                } else {
                  throw new Error(`Локальный сервер ${variant.url} недоступен и локальная копия не найдена`);
                }
              }

              const cleanHtml = await buildSelfContainedExportHtml(rawHtml, {
                projectDir,
                variant,
                manifest,
                baseUrl: variant.url,
              });
              res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Content-Disposition': `attachment; filename="${safeFilename}"`,
                'Cache-Control': 'no-store',
              });
              res.end(cleanHtml);
              return;
            } catch (err) {
              res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
              res.end(`Не удалось экспортировать ${variant.url}: ${String(err)}`);
              return;
            }
          }
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Файл макета не найден');
          return;
        }

        // v2.6: pictures replaced from Properties
        if (pathname.startsWith('/__db/media/')) {
          const fileName = path.basename(decodeURIComponent(pathname.slice('/__db/media/'.length)));
          const projectDir = resolveProjectDir(reqUrl.searchParams.get('project') || undefined);
          const filePath = path.join(getBoardPaths(projectDir).mediaDir, fileName);
          if (!fileName || !fs.existsSync(filePath)) {
            res.writeHead(404);
            res.end('Media not found');
            return;
          }
          res.writeHead(200, { 'Content-Type': mimeFromExt(filePath), 'Cache-Control': 'public, max-age=86400' });
          res.end(fs.readFileSync(filePath));
          return;
        }

        // v2.6: honest PNG 1x / 2x through Headless Chrome CDP (not an upscaled cached JPG)
        if (pathname.startsWith('/__db/export-png/')) {
          const variantId = decodeURIComponent(pathname.slice('/__db/export-png/'.length));
          const projectDir = resolveProjectDir(reqUrl.searchParams.get('project') || undefined);
          const device: DeviceKind = reqUrl.searchParams.get('device') === 'mobile' ? 'mobile' : 'desktop';
          const scale = reqUrl.searchParams.get('scale') === '2' ? 2 : 1;
          const manifest = ensureBoardManifest(projectDir);
          const variant = manifest.variants.find((v) => v.id === variantId);
          if (!variant) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(`Вариант ${variantId} не найден`);
            return;
          }
          try {
            const spec = getPresetFrameSpec(variant.preset, device, variant);
            const png = await withExportChrome((browser) =>
              browser.capturePng({
                url: buildExportRenderUrl(projectDir, variant.id, device),
                width: spec.width,
                height: spec.height,
                scale,
              })
            );
            const isPair = variant.preset === 'site' || !variant.preset;
            const fileName = `${safeExportName(variant.id)}${isPair ? `-${device}` : ''}@${scale}x.png`;
            res.writeHead(200, {
              'Content-Type': 'image/png',
              'Content-Disposition': `attachment; filename="${fileName}"`,
              'Cache-Control': 'no-store',
            });
            res.end(png);
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(`Не удалось снять PNG: ${String(err)}`);
          }
          return;
        }

        // v2.6: whole page as one ZIP (PNG 1x / 2x, slides in board order), ONE Chrome for the archive
        if (pathname === '/__db/export-page-zip') {
          const projectDir = resolveProjectDir(reqUrl.searchParams.get('project') || undefined);
          const scale = reqUrl.searchParams.get('scale') === '2' ? 2 : 1;
          const manifest = ensureBoardManifest(projectDir);
          const pageId = reqUrl.searchParams.get('pageId') || manifest.activePageId;
          const page = manifest.pages.find((p) => p.id === pageId);
          // Board order: rows top → bottom (300px bands), then left → right
          const vars = manifest.variants
            .filter((v) => v.pageId === pageId)
            .sort((a, b) => Math.round(a.y / 300) - Math.round(b.y / 300) || a.x - b.x || a.y - b.y);
          if (vars.length === 0) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('На странице нет макетов');
            return;
          }
          try {
            const files = await withExportChrome(async (browser) => {
              const out: Array<{ name: string; data: Buffer }> = [];
              const used = new Set<string>();
              let idx = 0;
              for (const v of vars) {
                idx++;
                const isPair = v.preset === 'site' || !v.preset;
                const devices: DeviceKind[] = !isPair
                  ? ['desktop']
                  : v.devices === 'mobile'
                    ? ['mobile']
                    : v.devices === 'desktop'
                      ? ['desktop']
                      : ['desktop', 'mobile'];
                for (const device of devices) {
                  const spec = getPresetFrameSpec(v.preset, device, v);
                  const data = await browser.capturePng({
                    url: buildExportRenderUrl(projectDir, v.id, device),
                    width: spec.width,
                    height: spec.height,
                    scale,
                  });
                  const base = `${String(idx).padStart(2, '0')}_${safeExportName(v.id)}${
                    isPair && devices.length > 1 ? `-${device}` : ''
                  }`;
                  let name = `${base}.png`;
                  for (let n = 2; used.has(name); n++) name = `${base}_${n}.png`;
                  used.add(name);
                  out.push({ name, data });
                }
              }
              return out;
            });
            const zip = buildZip(files);
            const zipName = `${safeExportName(manifest.projectName || 'board')}-${safeExportName(
              page?.name || pageId
            )}-png${scale}x.zip`;
            res.writeHead(200, {
              'Content-Type': 'application/zip',
              'Content-Disposition': `attachment; filename="${zipName}"`,
              'Cache-Control': 'no-store',
            });
            res.end(zip);
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(`Не удалось собрать ZIP: ${String(err)}`);
          }
          return;
        }

        if (pathname.startsWith('/__db/export-image/')) {
          const variantId = decodeURIComponent(pathname.slice('/__db/export-image/'.length));
          const projectDir = resolveProjectDir(reqUrl.searchParams.get('project') || undefined);
          const device = reqUrl.searchParams.get('device') === 'mobile' ? 'mobile' : 'desktop';
          const { previewsDir } = getBoardPaths(projectDir);
          const fileName = `${variantId}-${device}.jpg`;
          const filePath = path.join(previewsDir, fileName);
          if (!fs.existsSync(filePath)) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(`Снимок ${fileName} ещё не готов — подождите 1–2 секунды на доске.`);
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'image/jpeg',
            'Content-Disposition': `attachment; filename="${fileName}"`,
            'Cache-Control': 'no-store',
          });
          res.end(fs.readFileSync(filePath));
          return;
        }

        if (pathname.startsWith('/__db/view/')) {
          const variantId = decodeURIComponent(pathname.slice('/__db/view/'.length));
          const projectDir = resolveProjectDir(reqUrl.searchParams.get('project') || undefined);
          const manifest = ensureBoardManifest(projectDir);
          const variant = manifest.variants.find((v) => v.id === variantId);
          if (!variant) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(`Вариант ${variantId} не найден`);
            return;
          }
          if (variant.kind === 'url' && variant.url) {
            try {
              await ensureUpstreamForOrigin(new URL(variant.url).origin);
            } catch {
              // ignore
            }
            res.writeHead(302, { Location: variant.url });
            res.end();
            return;
          }
          if (variant.kind === 'html' && variant.file) {
            const { boardsHtmlDir } = getBoardPaths(projectDir);
            const filePath = path.join(boardsHtmlDir, variant.file);
            if (fs.existsSync(filePath)) {
              const raw = fs.readFileSync(filePath, 'utf8').replace(/\sdata-cid="[^"]*"/g, '');
              res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
              res.end(raw);
              return;
            }
          }
        }

        if (pathname.startsWith('/__db/render/')) {
          const variantId = decodeURIComponent(pathname.slice('/__db/render/'.length));
          const projectDir = resolveProjectDir(reqUrl.searchParams.get('project') || undefined);
          const device = reqUrl.searchParams.get('device') === 'mobile' ? 'mobile' : 'desktop';
          // export=1: clean frame for PNG export (overrides applied, no snapshot upload, no frames)
          const exportMode = reqUrl.searchParams.get('export') === '1';
          const snapshot = reqUrl.searchParams.get('snapshot') === '1';
          const mode = exportMode ? 'play' : reqUrl.searchParams.get('mode') || 'select';

          const manifest = ensureBoardManifest(projectDir);
          const variant = manifest.variants.find((v) => v.id === variantId);
          if (!variant) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(`Вариант ${variantId} не найден`);
            return;
          }

          const frameSpec = getPresetFrameSpec(variant.preset, device, variant);
          const liveCss = buildOverridesCssBlock(
            variant.id,
            manifest.styleOverrides.filter((s) => !s.persistedToHtml),
            manifest.tokenOverrides.filter((t) => !t.persistedToHtml)
          );
          const pendingTexts = manifest.styleOverrides
            .filter((s) => s.variantId === variant.id && !s.persistedToHtml && s.textOverride !== undefined)
            .map((s) => ({ selector: s.selector, text: s.textOverride }));
          const pendingImages = manifest.styleOverrides
            .filter((s) => s.variantId === variant.id && !s.persistedToHtml && s.imageSrcOverride)
            .map((s) => ({ selector: s.selector, kind: s.imageKind || 'img', src: s.imageSrcOverride }));

          if (variant.kind === 'html' && variant.file) {
            const { boardsHtmlDir } = getBoardPaths(projectDir);
            const filePath = path.join(boardsHtmlDir, variant.file);
            if (!fs.existsSync(filePath)) {
              res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
              res.end(`HTML файл ${variant.file} не найден`);
              return;
            }
            const raw = fs.readFileSync(filePath, 'utf8');
            const withCids = ensureDataCids(raw);
            if (withCids !== raw) fs.writeFileSync(filePath, withCids, 'utf8');
            const html = injectOverlayIntoHtml(withCids, {
              variantId: variant.id,
              device,
              projectDir,
              snapshot,
              mode,
              frameWidth: frameSpec.width,
              frameHeight: frameSpec.height,
              liveOverridesCss: liveCss,
              textOverridesJson: JSON.stringify(pendingTexts),
              imageOverridesJson: JSON.stringify(pendingImages),
              exportMode,
            });
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(html);
            return;
          }

          if (variant.kind === 'url' && variant.url) {
            let targetOrigin = '';
            try {
              const target = new URL(variant.url);
              targetOrigin = target.origin;
              activeUpstreamOrigin = target.origin;
              upstreamByVariant.set(`${projectDir}::${variant.id}`, target.origin);
              upstreamByProject.set(projectDir, target.origin);
              await ensureUpstreamForOrigin(target.origin);
              const upstreamRes = await fetch(target.toString());
              const rawHtml = await upstreamRes.text();
              const html = injectOverlayIntoHtml(rawHtml, {
                variantId: variant.id,
                device,
                projectDir,
                snapshot,
                mode,
                frameWidth: frameSpec.width,
                frameHeight: frameSpec.height,
                replaceUrl: target.pathname + target.search + target.hash,
                liveOverridesCss: liveCss,
                textOverridesJson: JSON.stringify(pendingTexts),
                imageOverridesJson: JSON.stringify(pendingImages),
                exportMode,
              });
              res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store',
                'Set-Cookie': `__db_up=${encodeURIComponent(target.origin)}; Path=/; SameSite=Lax`,
              });
              res.end(html);
              return;
            } catch (err) {
              const safeOriginJs = JSON.stringify(targetOrigin);
              res.writeHead(502, { 'Content-Type': 'text/html; charset=utf-8' });
              res.end(
                `<!doctype html><html lang="ru"><head><meta charset="utf-8"><style>
                  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:-apple-system,BlinkMacSystemFont,'Inter',sans-serif;background:#141414;color:#f4efe6;padding:24px;box-sizing:border-box}
                  .box{max-width:440px;background:#1d1d20;border:1px solid rgba(255,255,255,0.1);border-radius:14px;padding:24px}
                  h3{margin:0;font-size:17px;font-weight:600}
                  p{color:#a4a09a;font-size:13px;line-height:1.5;margin:8px 0 18px;word-break:break-word}
                  button{appearance:none;border:1px solid rgba(255,255,255,0.18);background:#f4efe6;color:#141414;font:600 13px/1 -apple-system,sans-serif;padding:10px 16px;border-radius:8px;cursor:pointer}
                  button:disabled{opacity:0.6;cursor:default}
                  .st{margin-top:12px;font-size:12px;color:#a4a09a;display:none}
                </style></head><body><div class="box">
                  <h3>Локальный сервер не запущен</h3>
                  <p>Не удалось открыть ${variant.url.replace(/</g, '&lt;')}: ${String(err).replace(/</g, '&lt;')}</p>
                  <button id="startBtn" type="button">Запустить сервер</button>
                  <div id="stMsg" class="st"></div>
                </div><script>
                  const btn = document.getElementById('startBtn');
                  const st = document.getElementById('stMsg');
                  btn.addEventListener('click', async () => {
                    btn.disabled = true;
                    btn.textContent = 'Запускаем…';
                    st.style.display = 'none';
                    try {
                      const r = await fetch('/__db/api/start-upstream', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ origin: ${safeOriginJs} })
                      });
                      const d = await r.json();
                      if (d && d.ok) {
                        location.reload();
                        return;
                      }
                      st.textContent = 'Автозапуск для этого порта не настроен в .registry.json (upstreams).';
                      st.style.display = 'block';
                    } catch (e) {
                      st.textContent = 'Ошибка запуска: ' + e;
                      st.style.display = 'block';
                    }
                    btn.disabled = false;
                    btn.textContent = 'Повторить';
                  });
                </script></body></html>`
              );
              return;
            }
          }
        }

        if (pathname === '/favicon.ico') {
          res.writeHead(204);
          res.end();
          return;
        }

        if (!pathname.startsWith('/__db/')) {
          const cookies = parseCookies(req.headers.cookie);
          let refProjectDir = '';
          let refVariantId = '';
          if (req.headers.referer) {
            try {
              const refU = new URL(req.headers.referer);
              if (refU.pathname.startsWith('/__db/render/')) {
                refVariantId = decodeURIComponent(refU.pathname.slice('/__db/render/'.length));
                refProjectDir = refU.searchParams.get('project') || '';
              } else if (refU.pathname.startsWith('/__db/view/')) {
                refVariantId = decodeURIComponent(refU.pathname.slice('/__db/view/'.length));
                refProjectDir = refU.searchParams.get('project') || '';
              }
            } catch {
              // ignore
            }
          }

          // Serve local project/board assets directly for standalone HTML artifacts
          if (refProjectDir) {
            const resolvedProj = resolveProjectDir(refProjectDir);
            const manifest = ensureBoardManifest(resolvedProj);
            const v = manifest.variants.find((it) => it.id === refVariantId);
            if (!v || v.kind === 'html') {
              const localAsset = resolveSafeLocalAsset(resolvedProj, pathname);
              if (localAsset) {
                res.writeHead(200, {
                  'Content-Type': mimeFromExt(localAsset),
                  'Access-Control-Allow-Origin': '*',
                });
                res.end(fs.readFileSync(localAsset));
                return;
              }
            }
          }

          const upstreamOrigin =
            (refProjectDir &&
              refVariantId &&
              upstreamByVariant.get(`${path.resolve(refProjectDir)}::${refVariantId}`)) ||
            (refProjectDir && upstreamByProject.get(path.resolve(refProjectDir))) ||
            cookies.__db_up ||
            activeUpstreamOrigin;
          try {
            const upstreamUrl = new URL(req.url || '/', upstreamOrigin);
            if (refVariantId) {
              touchUpstreamActivity(upstreamUrl.origin);
            }
            const fwdHeaders: Record<string, string> = {};
            if (req.headers.accept) fwdHeaders.accept = req.headers.accept;
            if (req.headers.range) fwdHeaders.range = req.headers.range;
            const upstreamRes = await fetch(upstreamUrl.toString(), {
              method: req.method === 'HEAD' ? 'HEAD' : 'GET',
              headers: fwdHeaders,
            });
            const outHeaders: Record<string, string> = {
              'Access-Control-Allow-Origin': '*',
            };
            upstreamRes.headers.forEach((val, key) => {
              const k = key.toLowerCase();
              if (k === 'content-encoding' || k === 'transfer-encoding' || k === 'content-length') return;
              outHeaders[key] = val;
            });
            res.writeHead(upstreamRes.status, outHeaders);
            if (upstreamRes.body) {
              Readable.fromWeb(upstreamRes.body as unknown as import('node:stream/web').ReadableStream).pipe(res);
            } else {
              res.end();
            }
            return;
          } catch {
            res.writeHead(404);
            res.end('Upstream asset not found');
            return;
          }
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, service: 'design-board', version: '2.0.0', port }));
      });

      srv.on('upgrade', (req, clientSocket, head) => {
        try {
          const cookies = parseCookies(req.headers.cookie);
          const up = new URL(cookies.__db_up || activeUpstreamOrigin);
          const upPort = Number(up.port) || (up.protocol === 'https:' ? 443 : 80);
          const upstreamSocket = net.connect(upPort, up.hostname, () => {
            const reqLine = `${req.method || 'GET'} ${req.url || '/'} HTTP/${req.httpVersion}\r\n`;
            const hdrs = Object.entries(req.headers)
              .filter(([, v]) => v !== undefined)
              .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`)
              .join('\r\n');
            upstreamSocket.write(`${reqLine}${hdrs}\r\n\r\n`);
            if (head && head.length > 0) upstreamSocket.write(head);
            upstreamSocket.pipe(clientSocket);
            clientSocket.pipe(upstreamSocket);
          });
          upstreamSocket.on('error', () => clientSocket.destroy());
          clientSocket.on('error', () => upstreamSocket.destroy());
        } catch {
          clientSocket.destroy();
        }
      });

      srv.once('error', reject);
      srv.listen(port, '127.0.0.1', () => {
        try {
          fs.writeFileSync(
            HTTP_OWNER_FILE,
            JSON.stringify({ pid: process.pid, ppid: process.ppid, port }, null, 2),
            'utf8'
          );
        } catch {
          // ignore
        }
        resolve(port);
      });
    });

  // If this is an official MCP-hosted instance (ppid !== 1) and an orphan ppid=1 helper holds :4580,
  // ask the orphan helper to step aside cleanly via SIGUSR2 so strictly 1 server.mjs runs!
  if (process.ppid !== 1) {
    try {
      const out = execFileSync(LSOF_BIN, ['-t', '-nP', '-iTCP:4580', '-sTCP:LISTEN'], {
        encoding: 'utf8',
        timeout: 1000,
      }).trim();
      const holderPid = Number(out.split(/\s+/)[0] || 0);
      if (
        holderPid > 1 &&
        holderPid !== process.pid &&
        getLivePpid(holderPid) === 1 &&
        isPidMatchingCommand(holderPid, 'design-board/dist/server.mjs')
      ) {
        process.kill(holderPid, 'SIGUSR2');
        for (let i = 0; i < 15; i++) {
          if (!(await isOriginListening('http://127.0.0.1:4580', 120))) break;
          await new Promise((r) => setTimeout(r, 50));
        }
      }
    } catch {
      // ignore
    }
  }

  for (let p = 4580; p <= 4598; p++) {
    try {
      return await tryListen(p);
    } catch {
      // try next port
    }
  }
  return tryListen(0);
}

// ============================================================================
// MCP SERVER (SEP-1865 MCP Apps + Antigravity Side Pane)
// ============================================================================
async function main() {
  boundPort = await startBoardHttpServer();
  const boundOrigin = `http://127.0.0.1:${boundPort}`;

  const server = new Server(
    { name: 'design-board', version: '2.0.0' },
    { capabilities: { tools: {}, resources: {} } }
  );

  const PANE_META = {
    ui: {
      resourceUri: APP_URI,
      visibility: ['model', 'app'],
    },
    'com.google.antigravity/ui': {
      entrypoints: [
        { type: 'aux_pane', title: 'Design Board' },
        { type: 'global', title: 'Design Board' },
      ],
    },
  };

  const INLINE_UPDATE_META = {
    ui: {
      resourceUri: APP_URI,
      visibility: ['model', 'app'],
    },
  };

  const APP_ONLY_META = {
    ui: {
      visibility: ['app'],
    },
  };

  const allowedLocalOrigins = [
    boundOrigin,
    'http://127.0.0.1:4173',
    'http://localhost:4173',
    'http://127.0.0.1:5173',
    'http://localhost:5173',
    'http://127.0.0.1:3000',
    'http://localhost:3000',
    'http://127.0.0.1:8080',
    'http://127.0.0.1:8788',
  ];

  const UI_CSP_META = {
    ui: {
      prefersBorder: false,
      csp: {
        frameDomains: allowedLocalOrigins,
        connectDomains: allowedLocalOrigins,
        resourceDomains: allowedLocalOrigins,
      },
    },
  };

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [
      {
        uri: APP_URI,
        name: 'Design Board',
        description:
          'Дизайн-доска в стиле Claude Design: полноразмерные лендинги 1440 + 390 px, страницы Main/Lab/Archive, инспектор Properties/Code/Tweaks и комментарии',
        mimeType: 'text/html;profile=mcp-app',
        _meta: UI_CSP_META,
      },
    ],
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
    if (req.params.uri !== APP_URI) {
      throw new Error(`Unknown resource URI: ${req.params.uri}`);
    }
    const html = fs.readFileSync(APP_HTML_PATH, 'utf8');
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: 'text/html;profile=mcp-app',
          text: html,
          _meta: UI_CSP_META,
        },
      ],
    };
  });

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: 'list_library',
        title: 'Карта библиотеки Design-Library (Progressive Disclosure)',
        description:
          'Читает общую кросс-чатовую библиотеку ~/Documents/Antigravity/Design-Library/INDEX.md: все дизайн-проекты, бренд-киты (kits/) и проверенные UX-паттерны (patterns/). Вызывай первым шагом перед созданием нового макета.',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
      {
        name: 'create_or_open_project',
        title: 'Создать или открыть универсальный проект в Design-Library',
        description:
          'Создаёт или открывает кросс-чатовый дизайн-проект в ~/Documents/Antigravity/Design-Library/projects/<slug>/ (с PROJECT.md и холстом формата site / slide-16x9 / social-4x5 / reels-9x16 / component / mobile-app / youtube-16x9 / custom) без привязки к папке кода.',
        inputSchema: {
          type: 'object',
          properties: {
            slug: { type: 'string', description: 'Короткий латинский slug (например cold-outreach-kz).' },
            title: { type: 'string', description: 'Название проекта.' },
            niche: { type: 'string', description: 'Ниша или задача (например Холодный аутрич, Презентация YouTube).' },
            preset: {
              type: 'string',
              enum: ['site', 'slide-16x9', 'social-4x5', 'reels-9x16', 'component', 'mobile-app', 'youtube-16x9', 'custom'],
              description: 'Формат фрейма по умолчанию (mobile-app — 390×844, youtube-16x9 — 1280×720, custom — свой размер width × height).',
            },
            width: { type: 'number', description: 'Только для preset=custom: ширина фрейма (240..3840 px).' },
            height: { type: 'number', description: 'Только для preset=custom: высота фрейма (240..3840 px).' },
            group: { type: 'string', description: 'Опциональная папка-группа в меню Design-Library (например «Фриланс сайты»).' },
            status: { type: 'string', enum: ['active', 'archived'], description: 'Статус проекта (active / archived).' },
            promise: { type: 'string', description: 'Главное обещание первого экрана для PROJECT.md.' },
          },
          required: ['title'],
        },
        _meta: INLINE_UPDATE_META,
      },
      {
        name: 'save_kit_or_pattern',
        title: 'Сохранить бренд-кит или проверенный блок в Design-Library',
        description:
          'Сохраняет бренд-кит (kits/<slug>.md) или проверенный HTML-паттерн (patterns/<slug>.html) в Design-Library и регистрирует его в INDEX.md для повторного использования в любых чатах.',
        inputSchema: {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: ['kit', 'pattern'] },
            slug: { type: 'string' },
            title: { type: 'string' },
            niche: { type: 'string' },
            summary: { type: 'string' },
            content: { type: 'string', description: 'Полный текст Markdown (для kit) или самодостаточный HTML+CSS (для pattern).' },
          },
          required: ['kind', 'slug', 'title', 'summary', 'content'],
        },
      },
      {
        name: 'open_board',
        title: 'Design Board',
        description:
          'Открывает Design Board v2 в правой панели Antigravity (и возвращает ссылку на весь экран) для сравнения макетов (1440+390, 16:9, 4:5, 9:16, UI-блок), страниц Main/Lab/Archive, Properties/Tweaks и чтения комментариев.',
        inputSchema: {
          type: 'object',
          properties: {
            projectDir: { type: 'string', description: 'Абсолютный путь к папке проекта (или оставьте пустым для активного проекта из Design-Library).' },
            focusVariantId: { type: 'string', description: 'ID варианта для фокуса камеры.' },
            pageId: { type: 'string', description: 'Опционально переключить активную страницу (main, lab, archive).' },
          },
        },
        _meta: PANE_META,
      },
      {
        name: 'upsert_variant',
        title: 'Создать или обновить вариант на Design Board',
        description:
          'Добавляет или обновляет макет на выбранной странице доски (main / lab / archive) в нужном формате (site 1440+390, slide-16x9, social-4x5, reels-9x16, component, mobile-app 390×844, youtube-16x9 1280×720, custom W×H).',
        inputSchema: {
          type: 'object',
          properties: {
            projectDir: { type: 'string' },
            pageId: { type: 'string', description: 'ID страницы (main, lab, archive).' },
            variantId: { type: 'string', description: 'Короткий ID варианта (Main_1, Slide_01, Post_A).' },
            title: { type: 'string' },
            kind: { type: 'string', enum: ['url', 'html'] },
            preset: {
              type: 'string',
              enum: ['site', 'slide-16x9', 'social-4x5', 'reels-9x16', 'component', 'mobile-app', 'youtube-16x9', 'custom'],
              description: 'Формат артефакта: site (1440+390), slide-16x9 (1600×900), social-4x5 (1080×1350), reels-9x16 (1080×1920), component (800×600), mobile-app (390×844), youtube-16x9 (1280×720), custom (width × height).',
            },
            width: { type: 'number', description: 'Только для preset=custom: ширина фрейма (240..3840 px).' },
            height: { type: 'number', description: 'Только для preset=custom: высота фрейма (240..3840 px).' },
            url: { type: 'string' },
            htmlContent: { type: 'string' },
            notes: { type: 'string' },
            devices: { type: 'string', enum: ['both', 'desktop', 'mobile'] },
          },
          required: ['variantId', 'title'],
        },
        _meta: INLINE_UPDATE_META,
      },
      {
        name: 'list_variants_and_comments',
        title: 'Прочитать варианты, пины и CSS-правки с Design Board',
        description:
          'Возвращает страницы, все варианты, открытые пронумерованные пины (#1, #2...) и накопленные пользователем точные CSS/текстовые правки из панели Properties и Tweaks.',
        inputSchema: {
          type: 'object',
          properties: {
            projectDir: { type: 'string' },
            onlyOpenComments: { type: 'boolean' },
          },
        },
      },
      {
        name: 'resolve_comments',
        title: 'Отметить правки выполненными и переснять превью',
        description:
          'Отмечает выполненные пины решёнными, очищает перенесённые в код временные CSS-правки и переснимает свежие полноразмерные превью. В resolutions можно передать по каждому пину одну короткую строку о том, что изменено — она покажется на зелёном пине.',
        inputSchema: {
          type: 'object',
          properties: {
            projectDir: { type: 'string' },
            pinNumbers: { type: 'array', items: { type: 'number' } },
            resolutions: {
              type: 'array',
              description: 'Необязательно: [{ pin: 3, note: "Что изменено" }] — пометка на решённом пине.',
              items: {
                type: 'object',
                properties: { pin: { type: 'number' }, note: { type: 'string' } },
                required: ['pin'],
              },
            },
            variantId: { type: 'string' },
            clearAppliedOverrides: {
              type: 'boolean',
              description: 'Очистить временные Properties/Tweaks оверрайды URL-варианта после их переноса в исходный код проекта.',
            },
            refreshPreviews: { type: 'boolean' },
          },
        },
        _meta: INLINE_UPDATE_META,
      },
      {
        name: 'app_get_state',
        inputSchema: {
          type: 'object',
          properties: { projectDir: { type: 'string' }, focusVariantId: { type: 'string' } },
        },
        _meta: APP_ONLY_META,
      },
      {
        name: 'app_rpc',
        inputSchema: {
          type: 'object',
          properties: { action: { type: 'string' }, args: { type: 'object' } },
          required: ['action'],
        },
        _meta: APP_ONLY_META,
      },
    ],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: rawArgs } = req.params;
    const args = (rawArgs || {}) as Record<string, unknown>;

    if (name === 'list_library') {
      const summary = listLibrarySummary();
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(summary, null, 2),
          },
        ],
      };
    }

    if (name === 'create_or_open_project') {
      const payload = executeBoardAction('create_library_project', args) as unknown as BoardAppPayload;
      const fullTabUrl = `${boundOrigin}/__db/board?project=${encodeURIComponent(
        payload.manifest.projectDir
      )}`;
      return {
        content: [
          {
            type: 'text',
            text: `Универсальный проект «${payload.manifest.projectName}» готов в Design-Library (${payload.manifest.projectDir}). Полный экран: ${fullTabUrl}`,
          },
        ],
        structuredContent: payload as unknown as Record<string, unknown>,
      };
    }

    if (name === 'save_kit_or_pattern') {
      const savedPath = saveKitOrPatternFile({
        kind: args.kind === 'kit' ? 'kit' : 'pattern',
        slug: String(args.slug || ''),
        title: String(args.title || ''),
        niche: String(args.niche || 'Универсальный'),
        summary: String(args.summary || ''),
        content: String(args.content || ''),
      });
      return {
        content: [
          {
            type: 'text',
            text: `Сохранено в Design-Library и добавлено в INDEX.md: ${savedPath}`,
          },
        ],
      };
    }

    const projectDir = resolveProjectDir(typeof args.projectDir === 'string' ? args.projectDir : undefined);

    if (name === 'open_board' || name === 'app_get_state') {
      if (typeof args.pageId === 'string') {
        executeBoardAction('switch_page', { projectDir, pageId: args.pageId });
      }
      const focusVariantId = typeof args.focusVariantId === 'string' ? args.focusVariantId : undefined;
      const explicitOpen = name === 'open_board' && typeof args.projectDir === 'string' && Boolean(args.projectDir.trim());
      const payload = buildAppPayload(projectDir, focusVariantId, explicitOpen);
      const openPins = payload.manifest.pins.filter((p) => !p.resolved).length;
      const fullTabUrl = `${boundOrigin}/__db/board?project=${encodeURIComponent(projectDir)}`;
      return {
        content: [
          {
            type: 'text',
            text: `Design Board v2 открыт для проекта ${payload.manifest.projectName} (страница: ${payload.manifest.activePageId}, вариантов: ${payload.manifest.variants.length}, открытых пинов: ${openPins}). Полный экран: ${fullTabUrl}`,
          },
        ],
        structuredContent: payload as unknown as Record<string, unknown>,
      };
    }

    if (name === 'upsert_variant') {
      const payload = executeBoardAction('upsert_variant', { ...args, projectDir }) as unknown as BoardAppPayload;
      return {
        content: [
          {
            type: 'text',
            text: `Вариант ${String(args.variantId)} («${String(args.title)}») обновлён на Design Board (полная высота 1440 + 390 px).`,
          },
        ],
        structuredContent: payload as unknown as Record<string, unknown>,
      };
    }

    if (name === 'list_variants_and_comments') {
      const manifest = ensureBoardManifest(projectDir);
      const onlyOpen = Boolean(args.onlyOpenComments);
      const pins = onlyOpen ? manifest.pins.filter((p) => !p.resolved) : manifest.pins;
      const unpersistedStyles = manifest.styleOverrides.filter((s) => !s.persistedToHtml);
      const unpersistedTokens = manifest.tokenOverrides.filter((t) => !t.persistedToHtml);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                projectDir,
                activePageId: manifest.activePageId,
                pages: manifest.pages,
                fullscreenUrl: `${boundOrigin}/__db/board?project=${encodeURIComponent(projectDir)}`,
                variants: manifest.variants,
                openCommentsCount: manifest.pins.filter((p) => !p.resolved).length,
                comments: pins,
                pendingStyleChanges: unpersistedStyles,
                pendingTokenChanges: unpersistedTokens,
                references: manifest.references,
                stickies: manifest.stickies,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    if (name === 'resolve_comments') {
      const payload = executeBoardAction('resolve_comments', { ...args, projectDir });
      return {
        content: [
          {
            type: 'text',
            text: `Правки отмечены решёнными, полноразмерные снимки 1440 + 390 px поставлены на пересъёмку.`,
          },
        ],
        structuredContent: payload,
      };
    }

    if (name === 'app_rpc') {
      const action = String(args.action || '');
      const rpcArgs = ((args.args || {}) as Record<string, unknown>);
      const result = executeBoardAction(action, rpcArgs);
      return {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: result,
      };
    }

    throw new Error(`Unknown tool: ${name}`);
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  process.stderr.write(`design-board fatal: ${String(err)}\n`);
  process.exit(1);
});
