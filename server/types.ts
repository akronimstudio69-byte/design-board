export type DeviceKind = 'desktop' | 'mobile';
export type ToolMode = 'select' | 'hand' | 'text' | 'comment' | 'play';
export type ArtifactPreset =
  | 'site'
  | 'slide-16x9'
  | 'social-4x5'
  | 'reels-9x16'
  | 'component'
  | 'mobile-app'
  | 'youtube-16x9'
  | 'custom';

/** Width/height of a `custom` preset frame (px). */
export interface CustomFrameSize {
  customWidth?: number;
  customHeight?: number;
}

export const CUSTOM_SIZE_MIN = 240;
export const CUSTOM_SIZE_MAX = 3840;

export function clampCustomSize(val: unknown, fallback: number): number {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(CUSTOM_SIZE_MAX, Math.max(CUSTOM_SIZE_MIN, n));
}

export interface BoardPage {
  id: string;
  name: string;
  icon: 'folder' | 'lab' | 'archive' | 'star';
}

export interface VariantEntry {
  id: string;
  pageId: string;
  title: string;
  kind: 'url' | 'html';
  preset?: ArtifactPreset;
  url?: string;
  file?: string;
  notes?: string;
  devices: 'both' | 'desktop' | 'mobile';
  /** Only for preset `custom` (240..3840 px). */
  customWidth?: number;
  customHeight?: number;
  x: number;
  y: number;
  desktopHeight?: number;
  mobileHeight?: number;
  previewDesktopUrl?: string;
  previewMobileUrl?: string;
  previewDesktopAt?: string;
  previewMobileAt?: string;
  updatedAt: string;
}

export interface CommentPin {
  id: string;
  number: number;
  variantId: string;
  device: DeviceKind;
  selector: string;
  cid?: string;
  tagName: string;
  textSnippet: string;
  xPct: number;
  yPct: number;
  scrollY: number;
  rectPx: { x: number; y: number; w: number; h: number };
  comment: string;
  resolved: boolean;
  /** Short note from the agent on what was changed for this pin (shown on resolved pins). */
  resolution?: string;
  resolvedAt?: string;
  createdAt: string;
}

export interface ReferenceEntry {
  id: string;
  pageId: string;
  title: string;
  imageUrl?: string;
  sourceUrl?: string;
  notes?: string;
  width?: number;
  x: number;
  y: number;
}

export interface StickyEntry {
  id: string;
  pageId: string;
  text: string;
  color: 'amber' | 'coral' | 'slate';
  width?: number;
  height?: number;
  x: number;
  y: number;
}

export interface StyleOverrideEntry {
  id: string;
  variantId: string;
  device: DeviceKind;
  selector: string;
  cid?: string;
  tagName: string;
  styles: Record<string, string>;
  textOverride?: string;
  /** Replaced picture for `url` variants (local `/__db/media/...` path), applied at render & export. */
  imageSrcOverride?: string;
  imageKind?: 'img' | 'bg';
  /** Absolute path of the replaced file on disk (for the agent prompt). */
  imageFilePath?: string;
  persistedToHtml: boolean;
  updatedAt: string;
}

export interface TokenOverrideEntry {
  variantId: string;
  tokens: Record<string, string>;
  persistedToHtml: boolean;
}

export interface AncestorNode {
  selector: string;
  cid?: string;
  label: string;
  kind: 'group' | 'section' | 'grid' | 'row' | 'text' | 'button' | 'media';
  depth: number;
}

export interface RootTokenItem {
  name: string;
  value: string;
  kind: 'color' | 'size' | 'font' | 'other';
}

export interface SelectedElementPayload {
  variantId: string;
  device: DeviceKind;
  selector: string;
  cid?: string;
  tagName: string;
  textSnippet: string;
  isTextEditable: boolean;
  rectPx: { x: number; y: number; w: number; h: number };
  ancestors: AncestorNode[];
  /** Direct children of the selected element (depth = selected depth + 1). */
  children?: AncestorNode[];
  /** :root CSS variables used by rules that match the selected element. */
  tweakNames?: string[];
  computed: {
    fontFamily: string;
    fontWeight: string;
    fontSize: string;
    lineHeight: string;
    letterSpacing: string;
    color: string;
    colorHex: string;
    textAlign: string;
    width: string;
    height: string;
    position: string;
    display: string;
    gap: string;
    paddingTop: string;
    paddingRight: string;
    paddingBottom: string;
    paddingLeft: string;
    marginTop: string;
    marginRight: string;
    marginBottom: string;
    marginLeft: string;
    backgroundColor: string;
    backgroundHex: string;
    borderRadius: string;
    opacity: string;
  };
  outerHtmlSnippet: string;
  cssSnippet: string;
  rootTokens: RootTokenItem[];
  /** v2.6: picture of the selected element (`<img>` or CSS `background-image: url(...)`). */
  image?: {
    kind: 'img' | 'bg';
    src: string;
    fit: string;
  };
}

export type LibraryProjectStatus = 'active' | 'archived';

export interface LibraryGroupRule {
  pathIncludes: string;
  group: string;
}

export interface LibraryUpstreamRule {
  origin: string;
  cwd: string;
  command: string[];
}

export interface LibraryProjectInfo {
  slug: string;
  title: string;
  niche: string;
  preset: ArtifactPreset;
  projectDir: string;
  isLibraryManaged: boolean;
  group?: string;
  status?: LibraryProjectStatus;
  updatedAt: string;
}

export interface TrashedVariantEntry {
  variant: VariantEntry;
  pins: CommentPin[];
  styleOverrides: StyleOverrideEntry[];
  tokenOverrides: TokenOverrideEntry[];
  trashedAt: string;
}

export interface BoardManifest {
  version: 2;
  projectName: string;
  projectDir: string;
  defaultPreset?: ArtifactPreset;
  defaultCustomWidth?: number;
  defaultCustomHeight?: number;
  activePageId: string;
  pages: BoardPage[];
  pageViewports?: Record<string, { panX: number; panY: number; scale: number }>;
  viewport: { panX: number; panY: number; scale: number };
  wheelMode?: 'pan' | 'zoom';
  variants: VariantEntry[];
  trashedVariants?: TrashedVariantEntry[];
  pins: CommentPin[];
  references: ReferenceEntry[];
  stickies: StickyEntry[];
  styleOverrides: StyleOverrideEntry[];
  tokenOverrides: TokenOverrideEntry[];
  nextPinNumber: number;
}

export interface BoardAppPayload {
  serverOrigin: string;
  focusVariantId: string;
  manifest: BoardManifest;
  libraryProjects: LibraryProjectInfo[];
  libraryRoot: string;
}

export function getPresetFrameSpec(
  preset: ArtifactPreset | undefined,
  device: DeviceKind,
  custom?: CustomFrameSize | null
): { width: number; height: number; label: string } {
  switch (preset) {
    case 'mobile-app':
      return { width: 390, height: 844, label: '390 × 844 (App)' };
    case 'youtube-16x9':
      return { width: 1280, height: 720, label: '1280 × 720 (YouTube)' };
    case 'custom': {
      const w = clampCustomSize(custom?.customWidth, 1080);
      const h = clampCustomSize(custom?.customHeight, 1080);
      return { width: w, height: h, label: `${w} × ${h}` };
    }
    case 'slide-16x9':
      return { width: 1600, height: 900, label: '1600 × 900 (16:9)' };
    case 'social-4x5':
      return { width: 1080, height: 1350, label: '1080 × 1350 (4:5)' };
    case 'reels-9x16':
      return { width: 1080, height: 1920, label: '1080 × 1920 (9:16)' };
    case 'component':
      return { width: 800, height: 600, label: '800 × 600 (UI-блок)' };
    case 'site':
    default:
      return device === 'mobile'
        ? { width: 390, height: 844, label: '390 px' }
        : { width: 1440, height: 900, label: '1440 px' };
  }
}
