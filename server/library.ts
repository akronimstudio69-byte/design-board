import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  ArtifactPreset,
  LibraryGroupRule,
  LibraryProjectInfo,
  LibraryProjectStatus,
  LibraryUpstreamRule,
} from './types.js';

export const DESIGN_LIBRARY_ROOT =
  process.env.DESIGN_LIBRARY_ROOT ||
  path.join(os.homedir(), 'Documents', 'Antigravity', 'Design-Library');

export const DESIGN_LIBRARY_PROJECTS_DIR = path.join(DESIGN_LIBRARY_ROOT, 'projects');
export const DESIGN_LIBRARY_KITS_DIR = path.join(DESIGN_LIBRARY_ROOT, 'kits');
export const DESIGN_LIBRARY_PATTERNS_DIR = path.join(DESIGN_LIBRARY_ROOT, 'patterns');
const REGISTRY_JSON_PATH = path.join(DESIGN_LIBRARY_ROOT, '.registry.json');
const INDEX_MD_PATH = path.join(DESIGN_LIBRARY_ROOT, 'INDEX.md');

interface RegistryData {
  groupRules?: LibraryGroupRule[];
  upstreams?: LibraryUpstreamRule[];
  projects: LibraryProjectInfo[];
  hiddenDirs?: string[];
}

function resolveGroupFromRules(projectDir: string, rules: LibraryGroupRule[]): string | undefined {
  const hay = `${path.resolve(projectDir).replace(/\\/g, '/')}/`;
  for (const rule of rules) {
    const needle = typeof rule?.pathIncludes === 'string' ? rule.pathIncludes.replace(/\\/g, '/').trim() : '';
    const grp = typeof rule?.group === 'string' ? rule.group.trim() : '';
    if (needle && grp && hay.includes(needle)) {
      return grp;
    }
  }
  return undefined;
}

export function ensureLibraryStructure(): void {
  fs.mkdirSync(DESIGN_LIBRARY_PROJECTS_DIR, { recursive: true });
  fs.mkdirSync(DESIGN_LIBRARY_KITS_DIR, { recursive: true });
  fs.mkdirSync(DESIGN_LIBRARY_PATTERNS_DIR, { recursive: true });
}

export function slugifyName(raw: string): string {
  const translitMap: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z',
    и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
    с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
    ы: 'y', э: 'e', ю: 'yu', я: 'ya', ъ: '', ь: '',
  };
  const lower = raw.trim().toLowerCase();
  let out = '';
  for (const ch of lower) {
    if (translitMap[ch] !== undefined) out += translitMap[ch];
    else if (/[a-z0-9]/.test(ch)) out += ch;
    else out += '-';
  }
  return out.replace(/-+/g, '-').replace(/^-|-$/g, '') || `project-${Date.now()}`;
}

function readRegistryState(): {
  list: LibraryProjectInfo[];
  hiddenSet: Set<string>;
  groupRules: LibraryGroupRule[];
  upstreams: LibraryUpstreamRule[];
} {
  ensureLibraryStructure();
  let list: LibraryProjectInfo[] = [];
  let groupRules: LibraryGroupRule[] = [];
  let upstreams: LibraryUpstreamRule[] = [];
  const hiddenSet = new Set<string>();

  if (fs.existsSync(REGISTRY_JSON_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(REGISTRY_JSON_PATH, 'utf8')) as RegistryData;
      if (Array.isArray(parsed.groupRules)) {
        groupRules = parsed.groupRules.filter(
          (r) => r && typeof r.pathIncludes === 'string' && typeof r.group === 'string'
        );
      }
      if (Array.isArray(parsed.upstreams)) {
        upstreams = parsed.upstreams.filter(
          (u) =>
            u &&
            typeof u.origin === 'string' &&
            typeof u.cwd === 'string' &&
            Array.isArray(u.command) &&
            u.command.length > 0
        );
      }
      if (Array.isArray(parsed.hiddenDirs)) {
        parsed.hiddenDirs.forEach((d) => {
          if (typeof d === 'string' && d.trim()) hiddenSet.add(path.resolve(d));
        });
      }
      if (Array.isArray(parsed.projects)) {
        list = parsed.projects
          .filter((p) => {
            if (!p.projectDir || !fs.existsSync(p.projectDir)) return false;
            return !hiddenSet.has(path.resolve(p.projectDir));
          })
          .map((p) => {
            const explicitGroup = typeof p.group === 'string' && p.group.trim() ? p.group.trim() : undefined;
            const group = explicitGroup || resolveGroupFromRules(p.projectDir, groupRules);
            const status: LibraryProjectStatus = p.status === 'archived' ? 'archived' : 'active';
            return {
              ...p,
              ...(group ? { group } : {}),
              status,
            };
          });
      }
    } catch {
      list = [];
    }
  }

  // Auto-discover any non-hidden folders inside Design-Library/projects/*
  try {
    const entries = fs.readdirSync(DESIGN_LIBRARY_PROJECTS_DIR, { withFileTypes: true });
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const pDir = path.resolve(path.join(DESIGN_LIBRARY_PROJECTS_DIR, ent.name));
      if (hiddenSet.has(pDir)) continue;
      if (!list.some((p) => path.resolve(p.projectDir) === pDir)) {
        let title = ent.name;
        const projMd = path.join(pDir, 'PROJECT.md');
        if (fs.existsSync(projMd)) {
          const firstLine = fs.readFileSync(projMd, 'utf8').split('\n')[0] || '';
          const m = firstLine.match(/^#\s*(?:PROJECT\s*[—-]\s*)?(.+)$/i);
          if (m?.[1]) title = m[1].trim();
        }
        const inferredGroup = resolveGroupFromRules(pDir, groupRules);
        list.push({
          slug: ent.name,
          title,
          niche: 'Дизайн-проект',
          preset: 'site',
          projectDir: pDir,
          isLibraryManaged: true,
          ...(inferredGroup ? { group: inferredGroup } : {}),
          status: 'active',
          updatedAt: new Date().toISOString(),
        });
      }
    }
  } catch {
    // ignore
  }

  return { list, hiddenSet, groupRules, upstreams };
}

function writeRegistryState(
  list: LibraryProjectInfo[],
  hiddenSet: Set<string>,
  groupRules: LibraryGroupRule[],
  upstreams: LibraryUpstreamRule[] = []
): void {
  const diskProjects = list.map((p) => {
    const ruleGroup = resolveGroupFromRules(p.projectDir, groupRules);
    if (ruleGroup && p.group === ruleGroup) {
      const { group: _inferred, ...rest } = p;
      return rest;
    }
    return p;
  });
  fs.writeFileSync(
    REGISTRY_JSON_PATH,
    JSON.stringify(
      {
        groupRules,
        ...(upstreams.length > 0 ? { upstreams } : {}),
        projects: diskProjects,
        hiddenDirs: Array.from(hiddenSet),
      },
      null,
      2
    ),
    'utf8'
  );
  syncIndexMarkdownTable(list);
}

export function loadLibraryRegistry(): LibraryProjectInfo[] {
  return readRegistryState().list;
}

export function loadLibraryUpstreams(): LibraryUpstreamRule[] {
  return readRegistryState().upstreams;
}

function syncIndexMarkdownTable(projects: LibraryProjectInfo[]): void {
  const rows = [
    '| Проект (`slug`) | Название | Группа | Статус | Формат | Ниша | Путь |',
    '| :--- | :--- | :--- | :--- | :--- | :--- | :--- |',
    ...projects.map(
      (p) =>
        `| \`${p.slug}\` | ${p.title.replace(/\|/g, '·')} | ${(p.group || '—').replace(
          /\|/g,
          '·'
        )} | \`${p.status || 'active'}\` | \`${p.preset}\` | ${p.niche.replace(/\|/g, '·')} | \`${
          p.projectDir
        }\` |`
    ),
  ].join('\n');

  if (fs.existsSync(INDEX_MD_PATH)) {
    const cur = fs.readFileSync(INDEX_MD_PATH, 'utf8');
    if (
      cur.includes('<!-- PROJECTS_TABLE_START -->') &&
      cur.includes('<!-- PROJECTS_TABLE_END -->')
    ) {
      const updated = cur.replace(
        /<!-- PROJECTS_TABLE_START -->[\s\S]*?<!-- PROJECTS_TABLE_END -->/,
        `<!-- PROJECTS_TABLE_START -->\n${rows}\n<!-- PROJECTS_TABLE_END -->`
      );
      fs.writeFileSync(INDEX_MD_PATH, updated, 'utf8');
      return;
    }
  }

  const freshMd = `# Design Library — Карта знаний и артефактов\n\n<!-- PROJECTS_TABLE_START -->\n${rows}\n<!-- PROJECTS_TABLE_END -->\n`;
  fs.writeFileSync(INDEX_MD_PATH, freshMd, 'utf8');
}

export function registerProjectInLibrary(opts: {
  projectDir: string;
  slug?: string;
  title?: string;
  niche?: string;
  preset?: ArtifactPreset;
  group?: string;
  status?: LibraryProjectStatus;
  forceUnhide?: boolean;
}): LibraryProjectInfo[] {
  const { list, hiddenSet, groupRules, upstreams } = readRegistryState();
  const resolvedDir = path.resolve(opts.projectDir);

  if (hiddenSet.has(resolvedDir)) {
    if (!opts.forceUnhide) {
      return list;
    }
    hiddenSet.delete(resolvedDir);
  }

  const isLibraryManaged = resolvedDir.startsWith(DESIGN_LIBRARY_PROJECTS_DIR + path.sep);
  const baseName = path.basename(resolvedDir);
  const slug = opts.slug || slugifyName(baseName);
  const resolvedGroup =
    (typeof opts.group === 'string' && opts.group.trim() ? opts.group.trim() : undefined) ||
    resolveGroupFromRules(resolvedDir, groupRules);

  let existing = list.find((p) => path.resolve(p.projectDir) === resolvedDir || p.slug === slug);
  if (!existing) {
    existing = {
      slug,
      title: opts.title || baseName,
      niche: opts.niche || (isLibraryManaged ? 'Дизайн-проект' : 'Код + Доска'),
      preset: opts.preset || 'site',
      projectDir: resolvedDir,
      isLibraryManaged,
      ...(resolvedGroup ? { group: resolvedGroup } : {}),
      status: opts.status === 'archived' ? 'archived' : 'active',
      updatedAt: new Date().toISOString(),
    };
    if (resolvedGroup) {
      const firstGroupIdx = list.findIndex((p) => p.group === resolvedGroup);
      if (firstGroupIdx >= 0) {
        list.splice(firstGroupIdx, 0, existing);
      } else {
        list.push(existing);
      }
    } else {
      list.unshift(existing);
    }
  } else {
    existing.projectDir = resolvedDir;
    if (opts.title) existing.title = opts.title;
    if (opts.niche) existing.niche = opts.niche;
    if (opts.preset) existing.preset = opts.preset;
    if (typeof opts.group === 'string' && opts.group.trim()) {
      existing.group = opts.group.trim();
    } else if (!existing.group && resolvedGroup) {
      existing.group = resolvedGroup;
    }
    if (opts.status === 'active' || opts.status === 'archived') {
      existing.status = opts.status;
    } else if (!existing.status) {
      existing.status = 'active';
    }
    existing.updatedAt = new Date().toISOString();
  }

  writeRegistryState(list, hiddenSet, groupRules, upstreams);
  return list;
}

export function setLibraryProjectMeta(
  targetProjectDir: string,
  patch: { group?: string | null; status?: LibraryProjectStatus }
): LibraryProjectInfo[] {
  const { list, hiddenSet, groupRules, upstreams } = readRegistryState();
  const resolved = path.resolve(targetProjectDir);
  const item = list.find((p) => path.resolve(p.projectDir) === resolved);
  if (item) {
    if (patch.status === 'active' || patch.status === 'archived') {
      item.status = patch.status;
    }
    if (patch.group === null) {
      delete item.group;
    } else if (typeof patch.group === 'string' && patch.group.trim()) {
      item.group = patch.group.trim();
    }
    item.updatedAt = new Date().toISOString();
    writeRegistryState(list, hiddenSet, groupRules, upstreams);
  }
  return list;
}

export function hideProjectFromLibrary(targetProjectDir: string): LibraryProjectInfo[] {
  const { list, hiddenSet, groupRules, upstreams } = readRegistryState();
  const resolved = path.resolve(targetProjectDir);
  hiddenSet.add(resolved);
  const filtered = list.filter((p) => path.resolve(p.projectDir) !== resolved);
  writeRegistryState(filtered, hiddenSet, groupRules, upstreams);
  return filtered;
}

export function createLibraryProject(opts: {
  title: string;
  slug?: string;
  niche?: string;
  preset?: ArtifactPreset;
  group?: string;
  status?: LibraryProjectStatus;
}): { projectDir: string; info: LibraryProjectInfo; all: LibraryProjectInfo[] } {
  ensureLibraryStructure();
  const slug = slugifyName(opts.slug || opts.title);
  const projectDir = path.join(DESIGN_LIBRARY_PROJECTS_DIR, slug);
  fs.mkdirSync(projectDir, { recursive: true });
  fs.mkdirSync(path.join(projectDir, 'assets'), { recursive: true });

  const projMdPath = path.join(projectDir, 'PROJECT.md');
  if (!fs.existsSync(projMdPath)) {
    const md = `# PROJECT — ${opts.title}

- **Формат:** \`${opts.preset || 'site'}\`
- **Ниша:** ${opts.niche || 'Универсальный артефакт'}
- **Обещание / Главная мысль:** (заполняется перед макетом)

## Таблица «Блок → Какую работу делает → Механика»

| Блок | Какую работу делает | Механика |
| :--- | :--- | :--- |
| Главный экран | Сразу передаёт суть без воды | Чёткая иерархия + рабочее действие |
`;
    fs.writeFileSync(projMdPath, md, 'utf8');
  }

  const all = registerProjectInLibrary({
    projectDir,
    slug,
    title: opts.title,
    niche: opts.niche || 'Дизайн-проект',
    preset: opts.preset || 'site',
    group: opts.group,
    status: opts.status,
    forceUnhide: true,
  });
  const info = all.find((p) => path.resolve(p.projectDir) === path.resolve(projectDir))!;
  return { projectDir, info, all };
}

export function listLibrarySummary(): {
  libraryRoot: string;
  indexMarkdown: string;
  projects: LibraryProjectInfo[];
  kits: Array<{ slug: string; file: string }>;
  patterns: Array<{ slug: string; file: string }>;
} {
  const projects = loadLibraryRegistry();
  const indexMarkdown = fs.existsSync(INDEX_MD_PATH)
    ? fs.readFileSync(INDEX_MD_PATH, 'utf8')
    : '';

  const kits = fs.existsSync(DESIGN_LIBRARY_KITS_DIR)
    ? fs
        .readdirSync(DESIGN_LIBRARY_KITS_DIR)
        .filter((f) => f.endsWith('.md'))
        .map((f) => ({
          slug: f.replace(/\.md$/, ''),
          file: path.join(DESIGN_LIBRARY_KITS_DIR, f),
        }))
    : [];

  const patterns = fs.existsSync(DESIGN_LIBRARY_PATTERNS_DIR)
    ? fs
        .readdirSync(DESIGN_LIBRARY_PATTERNS_DIR)
        .filter((f) => f.endsWith('.html'))
        .map((f) => ({
          slug: f.replace(/\.html$/, ''),
          file: path.join(DESIGN_LIBRARY_PATTERNS_DIR, f),
        }))
    : [];

  return {
    libraryRoot: DESIGN_LIBRARY_ROOT,
    indexMarkdown,
    projects,
    kits,
    patterns,
  };
}

export function saveKitOrPatternFile(opts: {
  kind: 'kit' | 'pattern';
  slug: string;
  title: string;
  niche: string;
  summary: string;
  content: string;
}): string {
  ensureLibraryStructure();
  const cleanSlug = slugifyName(opts.slug || opts.title);
  if (opts.kind === 'kit') {
    const outPath = path.join(DESIGN_LIBRARY_KITS_DIR, `${cleanSlug}.md`);
    fs.writeFileSync(outPath, opts.content, 'utf8');
    if (fs.existsSync(INDEX_MD_PATH)) {
      const idx = fs.readFileSync(INDEX_MD_PATH, 'utf8');
      const row = `| \`${cleanSlug}\` | ${opts.title} | ${opts.niche} — ${opts.summary} | \`kits/${cleanSlug}.md\` |`;
      if (!idx.includes(`\`${cleanSlug}\``)) {
        const updated = idx.replace(/(\| `dark-craft`[^\n]*\n)/, `$1${row}\n`);
        fs.writeFileSync(INDEX_MD_PATH, updated, 'utf8');
      }
    }
    return outPath;
  }

  const outPath = path.join(DESIGN_LIBRARY_PATTERNS_DIR, `${cleanSlug}.html`);
  fs.writeFileSync(outPath, opts.content, 'utf8');
  if (fs.existsSync(INDEX_MD_PATH)) {
    const idx = fs.readFileSync(INDEX_MD_PATH, 'utf8');
    const row = `| \`${cleanSlug}\` | ${opts.title} | ${opts.summary} (${opts.niche}) | \`patterns/${cleanSlug}.html\` |`;
    if (!idx.includes(`\`${cleanSlug}\``)) {
      const updated = idx.replace(/(\| `whatsapp-3step-quiz`[^\n]*\n)/, `$1${row}\n`);
      fs.writeFileSync(INDEX_MD_PATH, updated, 'utf8');
    }
  }
  return outPath;
}
