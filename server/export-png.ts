// v2.6.0 — PNG 1x / 2x export through Headless Chrome CDP + a tiny store-only ZIP writer.
// Uses its own temporary Chrome profile (never shared with the background preview queue)
// and always closes Chrome when done, on errors, and when the server exits.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';

const CHROME_BIN = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const liveExportChromes = new Set<{ proc: ChildProcess; profileDir: string }>();

function removeDirQuietly(dir: string) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

/** Kill every export Chrome and wipe its temp profile — called from process exit / signal handlers. */
export function killExportChromes(): void {
  for (const entry of liveExportChromes) {
    try {
      entry.proc.kill('SIGKILL');
    } catch {
      // ignore
    }
    removeDirQuietly(entry.profileDir);
  }
  liveExportChromes.clear();
}

export interface PngShotJob {
  url: string;
  width: number;
  height: number;
  scale: 1 | 2;
}

export interface ExportBrowser {
  capturePng(job: PngShotJob): Promise<Buffer>;
}

/** Start ONE headless Chrome, run `fn` with it (one or many captures), then always close it. */
export async function withExportChrome<T>(fn: (browser: ExportBrowser) => Promise<T>): Promise<T> {
  if (!fs.existsSync(CHROME_BIN)) throw new Error('Google Chrome не найден — PNG-экспорт недоступен');
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'design-board-export-'));
  const proc = spawn(
    CHROME_BIN,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-sync',
      '--mute-audio',
      '--hide-scrollbars',
      '--force-color-profile=srgb',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'], detached: false }
  );
  const entry = { proc, profileDir };
  liveExportChromes.add(entry);
  let ws: WebSocket | null = null;

  try {
    const wsUrl = await new Promise<string>((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error('Chrome DevTools timeout')), 8000);
      proc.stderr?.on('data', (chunk: Buffer) => {
        buf += chunk.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[^\r\n]+)/);
        if (m?.[1]) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      });
      proc.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Chrome exited early (${code})`));
      });
    });

    ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP open timeout')), 5000);
      ws!.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      });
      ws!.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error('CDP socket error'));
      });
    });

    let nextId = 1;
    const pending = new Map<number, { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }>();
    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as { id?: number; result?: Record<string, unknown>; error?: { message?: string } };
        if (msg.id && pending.has(msg.id)) {
          const p = pending.get(msg.id)!;
          pending.delete(msg.id);
          if (msg.error) p.reject(new Error(msg.error.message || 'CDP error'));
          else p.resolve(msg.result || {});
        }
      } catch {
        // ignore
      }
    });
    const send = (method: string, params: Record<string, unknown> = {}, sessionId?: string) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        if (!ws || ws.readyState !== WebSocket.OPEN) {
          reject(new Error('CDP closed'));
          return;
        }
        const id = nextId++;
        const timer = setTimeout(() => {
          if (pending.delete(id)) reject(new Error(`CDP timeout: ${method}`));
        }, 20000);
        pending.set(id, {
          resolve: (v) => {
            clearTimeout(timer);
            resolve(v);
          },
          reject: (e) => {
            clearTimeout(timer);
            reject(e);
          },
        });
        ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      });

    const browser: ExportBrowser = {
      async capturePng(job) {
        const created = await send('Target.createTarget', { url: 'about:blank' });
        const targetId = String(created.targetId || '');
        try {
          const attached = await send('Target.attachToTarget', { targetId, flatten: true });
          const sid = String(attached.sessionId || '');
          await send('Page.enable', {}, sid);
          // Exact pixels: deviceScaleFactor = 1 | 2, clip.scale stays 1 (otherwise 2 × 2 = 4x)
          await send(
            'Emulation.setDeviceMetricsOverride',
            { width: job.width, height: job.height, deviceScaleFactor: job.scale, mobile: job.width <= 520 },
            sid
          );
          await send('Page.navigate', { url: job.url }, sid);
          const evalIn = (expression: string) =>
            send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sid);
          const deadline = Date.now() + 15000;
          while (Date.now() < deadline) {
            const r = await evalIn(`document.readyState`).catch(() => ({}));
            const v = (r as { result?: { value?: unknown } }).result?.value;
            if (v === 'complete') break;
            await new Promise((res) => setTimeout(res, 120));
          }
          await evalIn(`new Promise((resolve) => {
            const imgs = Array.from(document.images).filter((i) => !i.complete);
            const fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
            const done = () => setTimeout(resolve, 350);
            Promise.race([
              Promise.all([fonts, ...imgs.map((i) => new Promise((r) => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); }))]),
              new Promise((r) => setTimeout(r, 4000)),
            ]).then(done, done);
          })`);
          const shot = await send(
            'Page.captureScreenshot',
            { format: 'png', clip: { x: 0, y: 0, width: job.width, height: job.height, scale: 1 } },
            sid
          );
          const b64 = typeof shot.data === 'string' ? shot.data : '';
          if (!b64) throw new Error('Пустой снимок');
          return Buffer.from(b64, 'base64');
        } finally {
          await send('Target.closeTarget', { targetId }).catch(() => undefined);
        }
      },
    };

    return await fn(browser);
  } finally {
    try {
      ws?.close();
    } catch {
      // ignore
    }
    await new Promise<void>((resolve) => {
      if (proc.exitCode !== null) {
        resolve();
        return;
      }
      const killTimer = setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {
          // ignore
        }
        resolve();
      }, 1500);
      proc.once('exit', () => {
        clearTimeout(killTimer);
        resolve();
      });
      try {
        proc.kill('SIGTERM');
      } catch {
        clearTimeout(killTimer);
        resolve();
      }
    });
    liveExportChromes.delete(entry);
    removeDirQuietly(profileDir);
  }
}

// ---------------- ZIP (method 0 "store" + CRC32) ----------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Store-only ZIP (PNG is already compressed). UTF-8 names, opens in macOS Archive Utility. */
export function buildZip(files: Array<{ name: string; data: Buffer }>): Buffer {
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // store
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(f.data.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, f.data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(f.data.length, 20);
    central.writeUInt32LE(f.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + f.data.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, end]);
}
