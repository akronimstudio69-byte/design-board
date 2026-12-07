import { toJpeg } from 'html-to-image';
import type {
  AncestorNode,
  RootTokenItem,
  SelectedElementPayload,
  ToolMode,
} from './types';

(() => {
  const scriptEl = document.getElementById('__db-overlay-script') as HTMLScriptElement | null;
  const variantId = scriptEl?.getAttribute('data-variant-id') || 'Main_1';
  const device = (scriptEl?.getAttribute('data-device') || 'desktop') as 'desktop' | 'mobile';
  const targetWidth = Number(scriptEl?.getAttribute('data-width')) || (device === 'mobile' ? 390 : 1440);
  const targetHeight = Number(scriptEl?.getAttribute('data-height')) || (device === 'mobile' ? 844 : 900);
  const projectDir = scriptEl?.getAttribute('data-project') || '';
  // export=1 (PNG export): overrides are applied, but no snapshot upload, no listeners, no frames
  const isExport = scriptEl?.getAttribute('data-export') === '1';
  const isSnapshotOnly = scriptEl?.getAttribute('data-snapshot') === '1' || isExport;
  let mode: ToolMode = (scriptEl?.getAttribute('data-initial-mode') as ToolMode) || 'select';

  if ((window as unknown as { __dbOverlayMounted?: boolean }).__dbOverlayMounted) return;
  (window as unknown as { __dbOverlayMounted?: boolean }).__dbOverlayMounted = true;

  // Apply any pending text overrides for URL variants
  try {
    const rawTexts = scriptEl?.getAttribute('data-text-overrides') || '[]';
    const parsedTexts = JSON.parse(rawTexts) as Array<{
      selector: string;
      text?: string;
      html?: string;
    }>;
    const applyPendingTexts = () => {
      parsedTexts.forEach((item) => {
        try {
          const el = document.querySelector<HTMLElement>(item.selector);
          if (!el) return;
          if (item.html !== undefined) {
            el.innerHTML = item.html;
          } else if (item.text !== undefined) {
            el.innerText = item.text;
          }
        } catch {
          // ignore
        }
      });
    };
    if (document.readyState === 'loading') {
      window.addEventListener('DOMContentLoaded', applyPendingTexts, { once: true });
    } else {
      applyPendingTexts();
    }
  } catch {
    // ignore
  }

  // v2.6: replaced pictures of `url` variants (client originals stay untouched on disk)
  function applyImageToElement(el: HTMLElement, kind: string, src: string) {
    if (kind === 'bg') {
      el.style.setProperty('background-image', `url("${src}")`, 'important');
      return;
    }
    if (el instanceof HTMLImageElement) {
      el.removeAttribute('srcset');
      el.removeAttribute('sizes');
      const pic = el.closest('picture');
      if (pic) pic.querySelectorAll('source').forEach((srcEl) => srcEl.remove());
      el.src = src;
    }
  }
  try {
    const parsedImages = JSON.parse(scriptEl?.getAttribute('data-image-overrides') || '[]') as Array<{
      selector: string;
      kind: string;
      src: string;
    }>;
    if (parsedImages.length > 0) {
      const applyPendingImages = () =>
        parsedImages.forEach((item) => {
          try {
            const el = document.querySelector<HTMLElement>(item.selector);
            if (el && item.src) applyImageToElement(el, item.kind, item.src);
          } catch {
            // ignore
          }
        });
      if (document.readyState === 'loading') {
        window.addEventListener('DOMContentLoaded', applyPendingImages, { once: true });
      } else {
        applyPendingImages();
      }
      window.addEventListener('load', applyPendingImages, { once: true });
      window.setTimeout(applyPendingImages, 600);
    }
  } catch {
    // ignore
  }

  document.documentElement.setAttribute('data-db-mode', isSnapshotOnly ? 'play' : mode);

  const styleEl = document.createElement('style');
  styleEl.setAttribute('data-db-ignore', '1');
  styleEl.textContent = `
    html[data-db-mode="select"],
    html[data-db-mode="select"] body {
      cursor: default !important;
    }
    html[data-db-mode="comment"],
    html[data-db-mode="comment"] body {
      cursor: crosshair !important;
    }
    html[data-db-mode="text"],
    html[data-db-mode="text"] body {
      cursor: text !important;
    }
    #__db-hover-box {
      position: fixed;
      pointer-events: none !important;
      z-index: 2147483644;
      border: 1.5px solid rgba(59, 130, 246, 0.85);
      background: rgba(59, 130, 246, 0.05);
      border-radius: 3px;
      display: none;
    }
    html[data-db-mode="comment"] #__db-hover-box {
      border-color: #d93829;
      background: rgba(217, 56, 41, 0.06);
    }
    #__db-select-box {
      position: fixed;
      pointer-events: none !important;
      z-index: 2147483645;
      border: 2px solid #3b82f6;
      border-radius: 2px;
      display: none;
      box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.35);
    }
    #__db-hover-label,
    #__db-select-label {
      position: absolute;
      left: -1px;
      top: -22px;
      background: #2563eb;
      color: #ffffff;
      font: 600 11px/1.2 -apple-system, BlinkMacSystemFont, 'Inter', sans-serif;
      padding: 3px 7px;
      border-radius: 4px;
      white-space: nowrap;
      pointer-events: none !important;
    }
    html[data-db-mode="comment"] #__db-hover-label {
      background: #d93829;
    }
    #__db-tweak-veil {
      position: fixed;
      inset: 0;
      width: 100vw;
      height: 100vh;
      pointer-events: none !important;
      z-index: 2147483643;
      display: none;
    }
    [data-db-editing="1"] {
      outline: 2px solid #3b82f6 !important;
      outline-offset: 3px !important;
      background: rgba(59, 130, 246, 0.08) !important;
      border-radius: 3px;
      cursor: text !important;
      user-select: text !important;
      -webkit-user-select: text !important;
    }
  `;
  document.head.appendChild(styleEl);

  const hoverBox = document.createElement('div');
  hoverBox.id = '__db-hover-box';
  hoverBox.setAttribute('data-db-ignore', '1');
  const hoverLabel = document.createElement('div');
  hoverLabel.id = '__db-hover-label';
  hoverLabel.setAttribute('data-db-ignore', '1');
  hoverBox.appendChild(hoverLabel);

  const selectBox = document.createElement('div');
  selectBox.id = '__db-select-box';
  selectBox.setAttribute('data-db-ignore', '1');
  const selectLabel = document.createElement('div');
  selectLabel.id = '__db-select-label';
  selectLabel.setAttribute('data-db-ignore', '1');
  selectBox.appendChild(selectLabel);

  document.body.appendChild(hoverBox);
  document.body.appendChild(selectBox);

  let selectedEl: HTMLElement | null = null;
  let editingEl: HTMLElement | null = null;
  let justDragged = false;
  // Ends the current inline text edit even when the element has lost focus (clicks are preventDefault-ed)
  let editingFinish: (() => void) | null = null;

  function isolateSiteEvent(e: Event) {
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  }

  function isIgnoredNode(node: Node | null): boolean {
    if (!node) return true;
    if (node instanceof HTMLElement) {
      if (node.hasAttribute('data-db-ignore') || node.closest('[data-db-ignore="1"]')) {
        return true;
      }
    }
    return false;
  }

  function rgbToHex(rgb: string): string {
    if (!rgb || rgb === 'transparent' || rgb === 'rgba(0, 0, 0, 0)') return '#000000';
    if (rgb.startsWith('#')) {
      return rgb.length === 4
        ? `#${rgb[1]}${rgb[1]}${rgb[2]}${rgb[2]}${rgb[3]}${rgb[3]}`
        : rgb.slice(0, 7);
    }
    const m = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
    if (!m) return '#18181d';
    const hex = (n: string) => Number(n).toString(16).padStart(2, '0');
    return `#${hex(m[1])}${hex(m[2])}${hex(m[3])}`;
  }

  function formatTagBadge(el: HTMLElement): string {
    const tag = el.tagName.toLowerCase();
    const id = el.id ? `#${el.id}` : '';
    const cls =
      !id && typeof el.className === 'string' && el.className.trim()
        ? '.' +
          el.className
            .trim()
            .split(/\s+/)
            .filter((c) => !c.startsWith('__db'))
            .slice(0, 2)
            .join('.')
        : '';
    return `${tag}${id}${cls}`;
  }

  function classifyNodeKind(el: HTMLElement): AncestorNode['kind'] {
    const tag = el.tagName.toLowerCase();
    const st = window.getComputedStyle(el);
    if (tag === 'button' || (tag === 'a' && st.display.includes('flex'))) return 'button';
    if (['h1', 'h2', 'h3', 'h4', 'h5', 'p', 'span', 'a', 'label', 'li'].includes(tag)) return 'text';
    if (['img', 'svg', 'video', 'canvas', 'picture'].includes(tag)) return 'media';
    if (st.display.includes('grid')) return 'grid';
    if (st.display.includes('flex') && st.flexDirection.startsWith('row')) return 'row';
    if (['section', 'header', 'footer', 'main', 'article', 'nav'].includes(tag)) return 'section';
    return 'group';
  }

  function formatLayerLabel(el: HTMLElement): string {
    const tag = el.tagName.toLowerCase();
    const kind = classifyNodeKind(el);
    if (kind === 'text' || kind === 'button') {
      const txt = (el.innerText || '').replace(/\s+/g, ' ').trim();
      const prefix = /^h[1-6]$/.test(tag) ? 'Heading' : kind === 'button' ? 'Button' : 'Text';
      return txt ? `${prefix} "${txt.slice(0, 18)}${txt.length > 18 ? '…' : ''}"` : formatTagBadge(el);
    }
    const cls =
      typeof el.className === 'string' && el.className.trim()
        ? '.' +
          el.className
            .trim()
            .split(/\s+/)
            .filter((c) => !c.startsWith('__db'))
            .slice(0, 1)
            .join('')
        : el.id
          ? `#${el.id}`
          : '';
    const base =
      kind === 'grid'
        ? 'Grid'
        : kind === 'row'
          ? 'Row'
          : kind === 'section'
            ? 'Section'
            : kind === 'media'
              ? tag.toUpperCase()
              : 'Group';
    return `${base} ${cls}`.trim();
  }

  function buildSelector(el: HTMLElement): string {
    const cid = el.getAttribute('data-cid');
    if (cid) return `[data-cid="${cid}"]`;
    if (el.id) return `${el.tagName.toLowerCase()}#${el.id}`;

    const parts: string[] = [];
    let cur: HTMLElement | null = el;
    let depth = 0;
    while (cur && cur !== document.body && depth < 4) {
      let part = cur.tagName.toLowerCase();
      if (cur.id) {
        parts.unshift(`${part}#${cur.id}`);
        break;
      }
      const curCid = cur.getAttribute('data-cid');
      if (curCid) {
        parts.unshift(`[data-cid="${curCid}"]`);
        break;
      }
      if (typeof cur.className === 'string' && cur.className.trim()) {
        const cleanCls = cur.className
          .trim()
          .split(/\s+/)
          .filter((c) => !c.startsWith('__db'))
          .slice(0, 2);
        if (cleanCls.length) part += '.' + cleanCls.join('.');
      } else if (cur.parentElement) {
        const siblings = Array.from(cur.parentElement.children).filter(
          (s) => s.tagName === cur!.tagName
        );
        if (siblings.length > 1) {
          part += `:nth-of-type(${siblings.indexOf(cur) + 1})`;
        }
      }
      parts.unshift(part);
      cur = cur.parentElement;
      depth++;
    }
    return parts.join(' > ') || el.tagName.toLowerCase();
  }

  function extractRootTokens(): RootTokenItem[] {
    const map = new Map<string, string>();
    const rootStyle = window.getComputedStyle(document.documentElement);

    for (let i = 0; i < document.styleSheets.length; i++) {
      let rules: CSSRuleList;
      try {
        rules = document.styleSheets[i].cssRules;
      } catch {
        continue;
      }
      for (let j = 0; j < rules.length; j++) {
        const rule = rules[j];
        if (
          rule instanceof CSSStyleRule &&
          (rule.selectorText === ':root' ||
            rule.selectorText === 'html' ||
            rule.selectorText === 'body')
        ) {
          for (let k = 0; k < rule.style.length; k++) {
            const prop = rule.style[k];
            if (prop.startsWith('--')) {
              const liveVal =
                rootStyle.getPropertyValue(prop).trim() || rule.style.getPropertyValue(prop).trim();
              if (liveVal) map.set(prop, liveVal);
            }
          }
        }
      }
    }

    for (let k = 0; k < document.documentElement.style.length; k++) {
      const prop = document.documentElement.style[k];
      if (prop.startsWith('--')) {
        const val = rootStyle.getPropertyValue(prop).trim();
        if (val) map.set(prop, val);
      }
    }

    const out: RootTokenItem[] = [];
    map.forEach((value, name) => {
      const lower = `${name} ${value}`.toLowerCase();
      let kind: RootTokenItem['kind'] = 'other';
      if (
        value.startsWith('#') ||
        value.startsWith('rgb') ||
        value.startsWith('hsl') ||
        lower.includes('color') ||
        lower.includes('bg') ||
        lower.includes('ink') ||
        lower.includes('accent')
      ) {
        kind = 'color';
      } else if (lower.includes('font')) {
        kind = 'font';
      } else if (
        /^\d+(\.\d+)?(px|rem|em|vw|%)$/.test(value) ||
        lower.includes('radius') ||
        lower.includes('space')
      ) {
        kind = 'size';
      }
      out.push({ name, value, kind });
    });
    return out.slice(0, 28);
  }

  // ---------------- TWEAK LINKS (which elements use which :root variable) ----------------
  const VAR_REF = /var\(\s*(--[A-Za-z0-9_-]+)/g;
  const DECL_RE = /(--[A-Za-z0-9_-]+|[a-zA-Z-]+)\s*:\s*([^;]*var\([^;]*)/g;
  interface VarIndex {
    direct: Map<string, Array<{ target: string | HTMLElement; prop: string }>>;
    readers: Map<string, Set<string>>;
    usesCache: Map<string, { elements: Set<HTMLElement>; props: Set<string> }>;
  }
  let varIndex: VarIndex | null = null;
  let varIndexAt = 0;
  let tweakScanNames: string[] = [];
  let tweakShown: string | null = null;
  let lastTweakHoverKey = '';

  function invalidateVarIndex() {
    varIndex = null;
  }

  function collectVarDecls(cssText: string, target: string | HTMLElement, idx: VarIndex) {
    if (!cssText || !cssText.includes('var(')) return;
    DECL_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = DECL_RE.exec(cssText))) {
      const prop = m[1];
      const value = m[2];
      VAR_REF.lastIndex = 0;
      let v: RegExpExecArray | null;
      while ((v = VAR_REF.exec(value))) {
        const name = v[1];
        if (prop.startsWith('--')) {
          if (!idx.readers.has(name)) idx.readers.set(name, new Set());
          idx.readers.get(name)!.add(prop);
        } else {
          if (!idx.direct.has(name)) idx.direct.set(name, []);
          idx.direct.get(name)!.push({ target, prop });
        }
      }
    }
  }

  function walkCssRules(rules: CSSRuleList, idx: VarIndex) {
    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i];
      if (rule instanceof CSSStyleRule) {
        collectVarDecls(rule.style.cssText, rule.selectorText, idx);
      }
      const nested = (rule as unknown as { cssRules?: CSSRuleList }).cssRules;
      if (nested && nested.length) {
        try {
          walkCssRules(nested, idx);
        } catch {
          // ignore
        }
      }
    }
  }

  function getVarIndex(): VarIndex {
    const now = Date.now();
    if (varIndex && now - varIndexAt < 5000) return varIndex;
    const idx: VarIndex = { direct: new Map(), readers: new Map(), usesCache: new Map() };
    for (let i = 0; i < document.styleSheets.length; i++) {
      const sheet = document.styleSheets[i];
      if (sheet.ownerNode instanceof HTMLElement && sheet.ownerNode.hasAttribute('data-db-ignore')) {
        continue;
      }
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules; // cross-origin sheets (Google Fonts) throw — skip them
      } catch {
        continue;
      }
      walkCssRules(rules, idx);
    }
    document.querySelectorAll<HTMLElement>('[style]').forEach((el) => {
      if (isIgnoredNode(el)) return;
      collectVarDecls(el.getAttribute('style') || '', el, idx);
    });
    varIndex = idx;
    varIndexAt = now;
    return idx;
  }

  function elementsForSelector(selector: string): HTMLElement[] {
    const clean = selector
      .replace(/::?(before|after|placeholder|selection|marker|first-line|first-letter|backdrop)\b/gi, '')
      .replace(/:(hover|focus|focus-visible|focus-within|active|visited)\b/gi, '');
    try {
      return Array.from(document.querySelectorAll<HTMLElement>(clean.trim() || '*')).filter(
        (el) => !isIgnoredNode(el)
      );
    } catch {
      return [];
    }
  }

  function usesOfVar(name: string): { elements: Set<HTMLElement>; props: Set<string> } {
    const idx = getVarIndex();
    const cached = idx.usesCache.get(name);
    if (cached) return cached;
    const elements = new Set<HTMLElement>();
    const props = new Set<string>();
    const seen = new Set<string>();
    const queue = [name];
    while (queue.length) {
      const cur = queue.shift()!;
      if (seen.has(cur)) continue;
      seen.add(cur);
      (idx.direct.get(cur) || []).forEach((use) => {
        props.add(use.prop);
        if (typeof use.target === 'string') {
          elementsForSelector(use.target).forEach((el) => elements.add(el));
        } else {
          elements.add(use.target);
        }
      });
      (idx.readers.get(cur) || new Set()).forEach((r) => queue.push(r));
    }
    const out = { elements, props };
    idx.usesCache.set(name, out);
    return out;
  }

  function tweakNamesForElement(el: HTMLElement | null): string[] {
    if (!el || tweakScanNames.length === 0) return [];
    const chain: HTMLElement[] = [];
    let cur: HTMLElement | null = el;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      chain.push(cur);
      cur = cur.parentElement;
    }
    return tweakScanNames.filter((name) => {
      const uses = usesOfVar(name).elements;
      return chain.some((node) => uses.has(node));
    });
  }

  function postTweakCounts() {
    const counts: Record<string, number> = {};
    tweakScanNames.forEach((name) => {
      counts[name] = usesOfVar(name).elements.size;
    });
    window.parent.postMessage(
      { source: 'design-board-frame', type: 'tweak-uses', variantId, device, counts },
      '*'
    );
  }

  function postSelectionTweaks() {
    window.parent.postMessage(
      {
        source: 'design-board-frame',
        type: 'tweak-selection',
        variantId,
        device,
        names: tweakNamesForElement(selectedEl),
      },
      '*'
    );
  }

  const tweakVeil = document.createElement('canvas');
  tweakVeil.id = '__db-tweak-veil';
  tweakVeil.setAttribute('data-db-ignore', '1');
  document.body.appendChild(tweakVeil);

  function pageBackground(): string {
    const b = window.getComputedStyle(document.body).backgroundColor;
    if (b && b !== 'rgba(0, 0, 0, 0)' && b !== 'transparent') return b;
    const h = window.getComputedStyle(document.documentElement).backgroundColor;
    if (h && h !== 'rgba(0, 0, 0, 0)' && h !== 'transparent') return h;
    return '#ffffff';
  }

  function drawTweakVeil() {
    if (!tweakShown) {
      tweakVeil.style.display = 'none';
      return;
    }
    const { elements, props } = usesOfVar(tweakShown);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const dpr = window.devicePixelRatio || 1;
    tweakVeil.style.display = 'block';
    tweakVeil.width = Math.round(vw * dpr);
    tweakVeil.height = Math.round(vh * dpr);
    const ctx = tweakVeil.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = pageBackground();
    ctx.fillRect(0, 0, vw, vh);
    ctx.globalAlpha = 1;

    const rects: DOMRect[] = [];
    elements.forEach((el) => {
      if (!el.isConnected) return;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return;
      if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) return;
      rects.push(r);
    });

    ctx.globalCompositeOperation = 'destination-out';
    rects.forEach((r) => ctx.fillRect(r.left - 2, r.top - 2, r.width + 4, r.height + 4));
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 1.5;
    rects.forEach((r) => ctx.strokeRect(r.left - 2, r.top - 2, r.width + 4, r.height + 4));

    const propList = Array.from(props);
    const label = `${tweakShown} · ${elements.size} эл.${
      propList.length ? ` · ${propList.slice(0, 2).join(', ')}${propList.length > 2 ? ` +${propList.length - 2}` : ''}` : ''
    }`;
    ctx.font = '600 11px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(8, 8, tw + 14, 20);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, 15, 22);
  }

  function postTweakHover(target: HTMLElement | null) {
    if (tweakScanNames.length === 0) return;
    const names = target ? tweakNamesForElement(target) : [];
    const key = names.join('|');
    if (key === lastTweakHoverKey) return;
    lastTweakHoverKey = key;
    window.parent.postMessage(
      { source: 'design-board-frame', type: 'tweak-hover', variantId, device, names },
      '*'
    );
  }

  function buildChildNodes(el: HTMLElement, depth: number): AncestorNode[] {
    const out: AncestorNode[] = [];
    const kids = Array.from(el.children);
    for (let i = 0; i < kids.length && out.length < 40; i++) {
      const child = kids[i];
      if (!(child instanceof HTMLElement) || isIgnoredNode(child)) continue;
      if (['SCRIPT', 'STYLE', 'LINK', 'META', 'TEMPLATE', 'NOSCRIPT', 'BR'].includes(child.tagName)) {
        continue;
      }
      if (child.getClientRects().length === 0) continue;
      out.push({
        selector: buildSelector(child),
        cid: child.getAttribute('data-cid') || undefined,
        label: formatLayerLabel(child),
        kind: classifyNodeKind(child),
        depth,
      });
    }
    return out;
  }

  function buildSelectedPayload(el: HTMLElement): SelectedElementPayload {
    const r = el.getBoundingClientRect();
    const st = window.getComputedStyle(el);

    const chain: HTMLElement[] = [];
    let cur: HTMLElement | null = el;
    while (cur && cur !== document.documentElement && chain.length < 6) {
      if (cur !== document.body) chain.unshift(cur);
      cur = cur.parentElement;
    }
    const ancestors: AncestorNode[] = chain.map((node, idx) => ({
      selector: buildSelector(node),
      cid: node.getAttribute('data-cid') || undefined,
      label: formatLayerLabel(node),
      kind: classifyNodeKind(node),
      depth: idx,
    }));

    const isTextEditable =
      ['H1', 'H2', 'H3', 'H4', 'H5', 'P', 'SPAN', 'BUTTON', 'A', 'LI', 'LABEL'].includes(
        el.tagName
      ) && el.children.length <= 2;

    const cleanHtml = el.outerHTML
      .replace(/\sdata-cid="[^"]*"/g, '')
      .replace(/\sdata-db-[a-z-]+="[^"]*"/g, '')
      .slice(0, 1600);

    const sel = buildSelector(el);
    const cssLines = [
      `${sel} {`,
      `  display: ${st.display};`,
      `  font-family: ${st.fontFamily.split(',')[0]};`,
      `  font-size: ${st.fontSize};`,
      `  font-weight: ${st.fontWeight};`,
      `  line-height: ${st.lineHeight};`,
      `  letter-spacing: ${st.letterSpacing};`,
      `  color: ${rgbToHex(st.color)};`,
      st.backgroundColor !== 'rgba(0, 0, 0, 0)'
        ? `  background-color: ${st.backgroundColor};`
        : '',
      st.padding !== '0px' ? `  padding: ${st.padding};` : '',
      st.margin !== '0px' ? `  margin: ${st.margin};` : '',
      st.gap && st.gap !== 'normal' ? `  gap: ${st.gap};` : '',
      st.borderRadius !== '0px' ? `  border-radius: ${st.borderRadius};` : '',
      `}`,
    ].filter(Boolean);

    return {
      variantId,
      device,
      selector: sel,
      cid: el.getAttribute('data-cid') || undefined,
      tagName: formatTagBadge(el),
      textSnippet: (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 90),
      isTextEditable,
      rectPx: {
        x: Math.round(r.left),
        y: Math.round(r.top + window.scrollY),
        w: Math.round(r.width),
        h: Math.round(r.height),
      },
      ancestors,
      children: buildChildNodes(el, chain.length),
      tweakNames: tweakNamesForElement(el),
      computed: {
        fontFamily: st.fontFamily.split(',')[0].replace(/['"]/g, '').trim(),
        fontWeight: st.fontWeight,
        fontSize: st.fontSize,
        lineHeight: st.lineHeight,
        letterSpacing: st.letterSpacing,
        color: st.color,
        colorHex: rgbToHex(st.color),
        textAlign: st.textAlign,
        width: `${Math.round(r.width)}px`,
        height: `${Math.round(r.height)}px`,
        position: st.position,
        display: st.display,
        gap: st.gap === 'normal' ? '0px' : st.gap,
        paddingTop: st.paddingTop,
        paddingRight: st.paddingRight,
        paddingBottom: st.paddingBottom,
        paddingLeft: st.paddingLeft,
        marginTop: st.marginTop,
        marginRight: st.marginRight,
        marginBottom: st.marginBottom,
        marginLeft: st.marginLeft,
        backgroundColor: st.backgroundColor,
        backgroundHex: rgbToHex(st.backgroundColor),
        borderRadius: st.borderRadius,
        opacity: st.opacity,
      },
      outerHtmlSnippet: cleanHtml,
      cssSnippet: cssLines.join('\n'),
      rootTokens: extractRootTokens(),
      image: describeImage(el, st),
    };
  }

  /** `<img>` or a block whose background-image really has url(...) (plain gradients are ignored). */
  function describeImage(el: HTMLElement, st: CSSStyleDeclaration): SelectedElementPayload['image'] {
    if (el instanceof HTMLImageElement) {
      return { kind: 'img', src: el.currentSrc || el.src, fit: st.objectFit || 'fill' };
    }
    const bg = st.backgroundImage || '';
    if (bg.includes('url(')) {
      const m = bg.match(/url\(\s*(['"]?)(.*?)\1\s*\)/);
      if (m && m[2]) {
        let abs = m[2];
        try {
          abs = new URL(m[2], window.location.href).href;
        } catch {
          // keep raw
        }
        return { kind: 'bg', src: abs, fit: st.backgroundSize || 'auto' };
      }
    }
    return undefined;
  }

  function updateBoxPosition(box: HTMLElement, label: HTMLElement, el: HTMLElement) {
    const r = el.getBoundingClientRect();
    box.style.display = 'block';
    box.style.left = `${Math.round(r.left)}px`;
    box.style.top = `${Math.round(r.top)}px`;
    box.style.width = `${Math.round(r.width)}px`;
    box.style.height = `${Math.round(r.height)}px`;
    label.style.top = r.top < 24 ? '2px' : '-22px';
    label.textContent = `${formatLayerLabel(el)} · ${Math.round(r.width)} × ${Math.round(r.height)}`;
  }

  function selectElement(el: HTMLElement | null) {
    selectedEl = el;
    if (!el) {
      selectBox.style.display = 'none';
      return;
    }
    updateBoxPosition(selectBox, selectLabel, el);
    window.parent.postMessage(
      {
        source: 'design-board-frame',
        type: 'element-selected',
        payload: buildSelectedPayload(el),
      },
      '*'
    );
  }

  // ---------------- PRECISE NUDGE (arrows: 1px, Shift: 10px) via CSS `translate` ----------------
  function readTranslatePx(el: HTMLElement): [number, number] | null {
    const raw = (window.getComputedStyle(el) as CSSStyleDeclaration & { translate?: string }).translate;
    if (!raw || raw === 'none') return [0, 0];
    const parts = raw.trim().split(/\s+/);
    if (parts.slice(0, 2).some((p) => !/^-?[\d.]+px$/.test(p))) return null;
    return [parseFloat(parts[0]) || 0, parseFloat(parts[1] || '0') || 0];
  }

  /** `translate` has no effect on non-replaced inline boxes, and `%` offsets can't be nudged in px. */
  function moveBlockReason(el: HTMLElement): 'inline' | 'percent' | null {
    const st = window.getComputedStyle(el);
    const replaced = ['IMG', 'SVG', 'VIDEO', 'CANVAS', 'IFRAME', 'INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'];
    if (st.display === 'inline' && !replaced.includes(el.tagName.toUpperCase())) return 'inline';
    if (!readTranslatePx(el)) return 'percent';
    return null;
  }

  /** Returns true when the key was consumed (an element is selected in Select mode). */
  function nudgeSelected(dx: number, dy: number): boolean {
    if (!selectedEl || editingEl || mode !== 'select' || !selectedEl.isConnected) return false;
    if (selectedEl === document.body || selectedEl === document.documentElement) return false;
    const blocked = moveBlockReason(selectedEl);
    const cur = readTranslatePx(selectedEl);
    if (blocked || !cur) {
      window.parent.postMessage(
        { source: 'design-board-frame', type: 'nudge-blocked', variantId, device, reason: blocked || 'percent' },
        '*'
      );
      return true;
    }
    const nx = Math.round(cur[0] + dx);
    const ny = Math.round(cur[1] + dy);
    const value = nx === 0 && ny === 0 ? '0px 0px' : `${nx}px ${ny}px`;
    selectedEl.style.setProperty('translate', value, 'important');
    updateBoxPosition(selectBox, selectLabel, selectedEl);
    if (tweakShown) drawTweakVeil();
    window.parent.postMessage(
      {
        source: 'design-board-frame',
        type: 'element-nudged',
        variantId,
        device,
        selector: buildSelector(selectedEl),
        cid: selectedEl.getAttribute('data-cid') || undefined,
        tagName: formatTagBadge(selectedEl),
        value,
        x: nx,
        y: ny,
      },
      '*'
    );
    return true;
  }

  function pickTextElement(clientX: number, clientY: number): HTMLElement | null {
    const textNodes = document.querySelectorAll<HTMLElement>(
      'h1, h2, h3, h4, h5, h6, p, span, button, a, li, label, blockquote, strong, em, [data-cid]'
    );
    let best: HTMLElement | null = null;
    let bestArea = Infinity;
    for (let i = 0; i < textNodes.length; i++) {
      const el = textNodes[i];
      if (isIgnoredNode(el)) continue;
      if (el.getAttribute('aria-hidden') === 'true') continue;
      const txt = (el.innerText || '').trim();
      if (!txt) continue;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.08) {
        continue;
      }
      const r = el.getBoundingClientRect();
      if (r.width < 6 || r.height < 6) continue;
      if (clientX >= r.left - 4 && clientX <= r.right + 4 && clientY >= r.top - 4 && clientY <= r.bottom + 4) {
        // Prefer leaf-ish text containers over giant wrapper divs
        const childBlockPenalty = el.children.length > 4 ? 10 : 1;
        const score = r.width * r.height * childBlockPenalty;
        if (score < bestArea) {
          bestArea = score;
          best = el;
        }
      }
    }
    return best;
  }

  function sanitizeInlineHtml(rawHtml: string): string {
    return rawHtml
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/\scontenteditable="[^"]*"/gi, '')
      .replace(/\sspellcheck="[^"]*"/gi, '')
      .replace(/\sdata-db-[a-z-]+="[^"]*"/gi, '')
      .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .trim();
  }

  function startInlineTextEdit(el: HTMLElement) {
    if (editingEl === el) return;
    if (editingEl) finishInlineTextEdit();
    editingEl = el;
    const origText = el.innerText;
    const origHtml = sanitizeInlineHtml(el.innerHTML);
    // Lock embedded SVGs so editing button/heading text never mangles icon paths
    const childSvgs = Array.from(el.querySelectorAll('svg'));
    childSvgs.forEach((svg) => svg.setAttribute('contenteditable', 'false'));

    el.setAttribute('contenteditable', 'true');
    el.setAttribute('spellcheck', 'false');
    el.setAttribute('data-db-editing', '1');
    hoverBox.style.display = 'none';
    selectBox.style.display = 'none';

    window.focus();
    el.focus();
    try {
      const sel = window.getSelection();
      if (sel) {
        const range = document.createRange();
        range.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } catch {
      // ignore selection error
    }

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        el.blur();
      } else if (ev.key === 'Escape') {
        el.innerHTML = origHtml;
        el.blur();
      }
    };

    const onBlur = () => {
      editingFinish = null;
      el.removeEventListener('keydown', onKeyDown);
      el.removeEventListener('blur', onBlur);
      childSvgs.forEach((svg) => svg.removeAttribute('contenteditable'));
      el.removeAttribute('contenteditable');
      el.removeAttribute('data-db-editing');
      editingEl = null;
      const newText = el.innerText.trim();
      const newHtml = sanitizeInlineHtml(el.innerHTML);
      if (newHtml !== origHtml || newText !== origText.trim()) {
        window.parent.postMessage(
          {
            source: 'design-board-frame',
            type: 'text-edited',
            variantId,
            device,
            selector: buildSelector(el),
            cid: el.getAttribute('data-cid') || undefined,
            tagName: formatTagBadge(el),
            newText,
            newHtml,
          },
          '*'
        );
      }
      selectElement(el);
    };

    el.addEventListener('keydown', onKeyDown);
    el.addEventListener('blur', onBlur);
    editingFinish = onBlur;
  }

  function finishInlineTextEdit() {
    if (!editingEl) return;
    editingEl.blur();
    if (editingEl && editingFinish) editingFinish();
  }

  function pickBestElement(clientX: number, clientY: number): HTMLElement | null {
    const candidates = document.querySelectorAll<HTMLElement>(
      'h1, h2, h3, h4, h5, p, span, button, a, input, label, nav, header, footer, article, section, [data-cid], img, video, canvas, div'
    );
    let bestOverlay: HTMLElement | null = null;
    let bestArea = Infinity;

    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (isIgnoredNode(el)) continue;
      if (el.getAttribute('aria-hidden') === 'true') continue;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.08) {
        continue;
      }
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8) continue;
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
        const area = r.width * r.height;
        if (area <= bestArea) {
          bestArea = area;
          bestOverlay = el;
        }
      }
    }

    if (bestOverlay && bestArea < window.innerWidth * window.innerHeight * 0.85) {
      return bestOverlay;
    }

    const raw = document.elementFromPoint(clientX, clientY);
    if (raw instanceof HTMLElement && !isIgnoredNode(raw)) return raw;
    return bestOverlay || document.body;
  }

  if (!isSnapshotOnly) {
    window.addEventListener(
      'pointermove',
      (e) => {
        if (editingEl || mode === 'play' || mode === 'hand') {
          hoverBox.style.display = 'none';
          return;
        }
        const target = pickBestElement(e.clientX, e.clientY);
        postTweakHover(target);
        if (!target || target === selectedEl) {
          hoverBox.style.display = 'none';
          return;
        }
        updateBoxPosition(hoverBox, hoverLabel, target);
      },
      { passive: true }
    );

    window.addEventListener(
      'pointerleave',
      () => {
        hoverBox.style.display = 'none';
        postTweakHover(null);
      },
      { passive: true }
    );

    window.addEventListener(
      'resize',
      () => {
        if (tweakShown) drawTweakVeil();
      },
      { passive: true }
    );

    window.addEventListener(
      'scroll',
      () => {
        hoverBox.style.display = 'none';
        if (selectedEl && mode === 'select') {
          updateBoxPosition(selectBox, selectLabel, selectedEl);
        }
        if (tweakShown) drawTweakVeil();
        window.parent.postMessage(
          {
            source: 'design-board-frame',
            type: 'frame-scroll',
            variantId,
            device,
            scrollY: Math.round(window.scrollY),
          },
          '*'
        );
      },
      { passive: true }
    );

    // ---------------- DIRECT MOUSE DRAG OF THE SELECTED ELEMENT (mode V) ----------------
    // NB: inside the CSS-scaled iframe clientX/Y are already local CSS px (0..1440), so dx/dy map 1:1
    // to the page — never divide by the board zoom and never use movementX/Y.
    let elDrag: {
      el: HTMLElement;
      pointerId: number;
      captureTarget: Element;
      startX: number;
      startY: number;
      baseX: number;
      baseY: number;
      origValue: string;
      origPriority: string;
      blocked: 'inline' | 'percent' | null;
      active: boolean;
      value: string;
    } | null = null;

    const endElementDrag = (commit: boolean) => {
      const d = elDrag;
      elDrag = null;
      window.removeEventListener('pointermove', onElDragMove, true);
      window.removeEventListener('pointerup', onElDragUp, true);
      window.removeEventListener('pointercancel', onElDragCancel, true);
      window.removeEventListener('blur', onElDragCancel);
      if (!d) return;
      try {
        if (d.captureTarget.hasPointerCapture(d.pointerId)) d.captureTarget.releasePointerCapture(d.pointerId);
      } catch {
        // ignore
      }
      if (!d.active) return;
      justDragged = true;
      window.setTimeout(() => {
        justDragged = false;
      }, 0);
      if (!commit) {
        if (d.origValue) d.el.style.setProperty('translate', d.origValue, d.origPriority);
        else d.el.style.removeProperty('translate');
        if (d.el === selectedEl) updateBoxPosition(selectBox, selectLabel, d.el);
        if (tweakShown) drawTweakVeil();
        return;
      }
      window.parent.postMessage(
        {
          source: 'design-board-frame',
          type: 'element-dragged',
          variantId,
          device,
          selector: buildSelector(d.el),
          cid: d.el.getAttribute('data-cid') || undefined,
          tagName: formatTagBadge(d.el),
          value: d.value,
        },
        '*'
      );
      if (d.el === selectedEl) selectElement(d.el);
    };

    function onElDragMove(ev: PointerEvent) {
      const d = elDrag;
      if (!d || ev.pointerId !== d.pointerId) return;
      let dx = ev.clientX - d.startX;
      let dy = ev.clientY - d.startY;
      if (!d.active) {
        if (Math.hypot(dx, dy) <= 4) return;
        if (d.blocked) {
          window.parent.postMessage(
            { source: 'design-board-frame', type: 'nudge-blocked', variantId, device, reason: d.blocked },
            '*'
          );
          endElementDrag(false);
          return;
        }
        d.active = true;
        hoverBox.style.display = 'none';
        // Capture only after the threshold so a plain dblclick (inline text edit) keeps working
        try {
          d.captureTarget.setPointerCapture(d.pointerId);
        } catch {
          // ignore
        }
      }
      ev.preventDefault();
      if (ev.shiftKey) {
        if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      const nx = Math.round(d.baseX + dx);
      const ny = Math.round(d.baseY + dy);
      d.value = nx === 0 && ny === 0 ? '0px 0px' : `${nx}px ${ny}px`;
      d.el.style.setProperty('translate', d.value, 'important');
      updateBoxPosition(selectBox, selectLabel, d.el);
      if (tweakShown) drawTweakVeil();
    }

    function onElDragUp(ev: PointerEvent) {
      if (!elDrag || ev.pointerId !== elDrag.pointerId) return;
      isolateSiteEvent(ev);
      endElementDrag(true);
    }

    function onElDragCancel() {
      endElementDrag(false);
    }

    const startElementDrag = (e: PointerEvent): void => {
      if (mode !== 'select' || editingEl || e.button !== 0 || !selectedEl || !selectedEl.isConnected) return;
      if (selectedEl === document.body || selectedEl === document.documentElement) return;
      if (!(e.target instanceof Node) || !selectedEl.contains(e.target)) return;
      const base = readTranslatePx(selectedEl) || [0, 0];
      elDrag = {
        el: selectedEl,
        pointerId: e.pointerId,
        captureTarget: e.target instanceof Element ? e.target : selectedEl,
        startX: e.clientX,
        startY: e.clientY,
        baseX: base[0],
        baseY: base[1],
        origValue: selectedEl.style.getPropertyValue('translate'),
        origPriority: selectedEl.style.getPropertyPriority('translate'),
        blocked: moveBlockReason(selectedEl),
        active: false,
        value: '',
      };
      window.addEventListener('pointermove', onElDragMove, true);
      window.addEventListener('pointerup', onElDragUp, true);
      window.addEventListener('pointercancel', onElDragCancel, true);
      window.addEventListener('blur', onElDragCancel);
    };

    // ---------------- CLICK ISOLATION: in V / T / C the site's own JS never sees pointer input ----------------
    const ISOLATED_EVENTS = [
      'pointerdown',
      'mousedown',
      'pointerup',
      'mouseup',
      'touchstart',
      'auxclick',
      'submit',
    ] as const;
    ISOLATED_EVENTS.forEach((type) => {
      window.addEventListener(
        type,
        (e: Event) => {
          if (mode === 'play' || mode === 'hand') return;
          // This listener runs first and stops immediate propagation, so finish an element drag here
          if (type === 'pointerup' && elDrag) {
            onElDragUp(e as PointerEvent);
            return;
          }
          const isDown = type === 'pointerdown' || type === 'mousedown' || type === 'touchstart';
          if (editingEl) {
            if (e.target instanceof Node && editingEl.contains(e.target)) {
              // Native caret / selection inside the edited text, but hidden from the site
              e.stopPropagation();
              e.stopImmediatePropagation();
              return;
            }
            if (isDown) finishInlineTextEdit();
          }
          if (type === 'touchstart') {
            // Hide the touch from the site but keep native touch scrolling of the page
            e.stopPropagation();
            e.stopImmediatePropagation();
          } else {
            isolateSiteEvent(e);
          }
          if (isDown) {
            // preventDefault() stops the iframe from taking focus by itself — take it explicitly,
            // so a focused input in the Inspector doesn't keep swallowing board hotkeys
            try {
              window.focus();
            } catch {
              // ignore
            }
          }
          if (type === 'pointerdown') startElementDrag(e as PointerEvent);
        },
        { capture: true, passive: false }
      );
    });

    window.addEventListener(
      'click',
      (e) => {
        if (mode === 'play' || mode === 'hand') return;
        if (editingEl) {
          // Caret / selection inside the edited text stays native, but the site never hears the click
          if (e.target instanceof Node && editingEl.contains(e.target)) {
            e.stopPropagation();
            e.stopImmediatePropagation();
          } else {
            isolateSiteEvent(e);
          }
          return;
        }
        isolateSiteEvent(e);
        if (justDragged) {
          justDragged = false;
          return;
        }

        const target = pickBestElement(e.clientX, e.clientY);
        if (!target) return;

        if (mode === 'text') {
          const txtTarget = pickTextElement(e.clientX, e.clientY) || target;
          startInlineTextEdit(txtTarget);
          return;
        }

        if (mode === 'select') {
          selectElement(target);
          return;
        }

        if (mode === 'comment') {
          const r = target.getBoundingClientRect();
          const rawText = (target.innerText || target.getAttribute('aria-label') || '')
            .replace(/\s+/g, ' ')
            .trim();
          window.parent.postMessage(
            {
              source: 'design-board-frame',
              type: 'element-clicked',
              variantId,
              device,
              selector: buildSelector(target),
              cid: target.getAttribute('data-cid') || undefined,
              tagName: formatTagBadge(target),
              textSnippet: rawText.slice(0, 90),
              xPct: Number(((e.clientX / Math.max(1, window.innerWidth)) * 100).toFixed(2)),
              yPct: Number(((e.clientY / Math.max(1, window.innerHeight)) * 100).toFixed(2)),
              scrollY: Math.round(window.scrollY),
              rectPx: {
                x: Math.round(r.left),
                y: Math.round(r.top + window.scrollY),
                w: Math.round(r.width),
                h: Math.round(r.height),
              },
            },
            '*'
          );
        }
      },
      true
    );

    window.addEventListener(
      'dblclick',
      (e) => {
        if (mode === 'play' || mode === 'hand') return;
        if (editingEl && e.target instanceof Node && editingEl.contains(e.target)) {
          // Native word selection inside the edited text, hidden from the site
          e.stopPropagation();
          e.stopImmediatePropagation();
          return;
        }
        isolateSiteEvent(e);
        if (mode !== 'select') return;
        const target = pickBestElement(e.clientX, e.clientY);
        if (
          target &&
          ['H1', 'H2', 'H3', 'H4', 'H5', 'P', 'SPAN', 'BUTTON', 'A', 'LI'].includes(target.tagName)
        ) {
          e.preventDefault();
          e.stopPropagation();
          startInlineTextEdit(target);
        }
      },
      true
    );

    // Forward macOS trackpad pinch-to-zoom to parent board, and drive 120fps instant scroll inside CSS-scaled webview iframes!
    window.addEventListener(
      'wheel',
      (e) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          const isTrackpadPinch =
            e.ctrlKey && !e.metaKey && e.deltaMode === 0 && Math.abs(e.deltaY) < 40;
          const zoomFactor = isTrackpadPinch
            ? Math.exp(-e.deltaY * 0.022)
            : Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.0065);
          window.parent.postMessage(
            {
              source: 'design-board-frame',
              type: 'frame-pinch-zoom',
              variantId,
              device,
              zoomFactor,
              clientX: e.clientX,
              clientY: e.clientY,
            },
            '*'
          );
          return;
        }

        // Direct 1:1 scroll inside CSS-scaled iframes (fixes Chromium/Electron webview scaled-iframe wheel drop)
        const scroller = document.scrollingElement || document.documentElement;
        if (scroller && scroller.scrollHeight > window.innerHeight + 2) {
          let inner: HTMLElement | null = e.target instanceof HTMLElement ? e.target : null;
          while (inner && inner !== document.body && inner !== document.documentElement) {
            const st = window.getComputedStyle(inner);
            if (
              (st.overflowY === 'auto' || st.overflowY === 'scroll') &&
              inner.scrollHeight > inner.clientHeight + 2
            ) {
              return;
            }
            inner = inner.parentElement;
          }
          e.preventDefault();
          window.scrollBy({
            left: e.deltaX,
            top: e.deltaY,
            behavior: 'instant' as ScrollBehavior,
          });
        }
      },
      { passive: false, capture: true }
    );

    let lastIframeGestureScale = 1;
    window.addEventListener(
      'gesturestart',
      (ev) => {
        ev.preventDefault();
        lastIframeGestureScale = (ev as unknown as { scale?: number }).scale || 1;
      },
      { passive: false }
    );
    window.addEventListener(
      'gesturechange',
      (ev) => {
        ev.preventDefault();
        const ge = ev as unknown as { scale?: number; clientX?: number; clientY?: number };
        const cur = ge.scale || 1;
        const zoomFactor = cur / Math.max(0.01, lastIframeGestureScale);
        lastIframeGestureScale = cur;
        window.parent.postMessage(
          {
            source: 'design-board-frame',
            type: 'frame-pinch-zoom',
            variantId,
            device,
            zoomFactor,
            clientX: ge.clientX || 0,
            clientY: ge.clientY || 0,
          },
          '*'
        );
      },
      { passive: false }
    );
    window.addEventListener(
      'gestureend',
      (ev) => {
        ev.preventDefault();
      },
      { passive: false }
    );

    // ⌘V with a picture while the frame has focus → the board decides (replace photo / new reference)
    window.addEventListener('paste', (ev: ClipboardEvent) => {
      if (editingEl || mode === 'play') return;
      const ae = document.activeElement;
      if (ae instanceof HTMLInputElement || ae instanceof HTMLTextAreaElement || (ae instanceof HTMLElement && ae.isContentEditable)) {
        return;
      }
      const items = Array.from(ev.clipboardData?.items || []);
      const imgItem = items.find((it) => it.kind === 'file' && it.type.startsWith('image/'));
      const file = imgItem?.getAsFile();
      if (!file) return;
      ev.preventDefault();
      const reader = new FileReader();
      reader.onload = () => {
        window.parent.postMessage(
          { source: 'design-board-frame', type: 'paste-image', dataUrl: String(reader.result || ''), name: file.name || '' },
          '*'
        );
      };
      reader.readAsDataURL(file);
    });

    // Forward Cmd+Z to parent board ONLY when NOT typing in inline text mode (T) or form fields
    window.addEventListener('keydown', (ev: KeyboardEvent) => {
      if (editingEl) return;
      const ae = document.activeElement;
      if (
        ae instanceof HTMLInputElement ||
        ae instanceof HTMLTextAreaElement ||
        ae instanceof HTMLSelectElement ||
        (ae instanceof HTMLElement && ae.isContentEditable)
      ) {
        return;
      }
      const isZ = ev.code === 'KeyZ' || ev.key.toLowerCase() === 'z';
      if ((ev.metaKey || ev.ctrlKey) && !ev.shiftKey && isZ) {
        ev.preventDefault();
        window.parent.postMessage(
          { source: 'design-board-frame', type: 'board-undo-shortcut' },
          '*'
        );
        return;
      }
      if (ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey && (ev.code === 'Digit1' || ev.key === '!')) {
        ev.preventDefault();
        window.parent.postMessage({ source: 'design-board-frame', type: 'fit-all' }, '*');
        return;
      }
      if ((ev.metaKey || ev.ctrlKey) && !ev.shiftKey && (ev.code === 'Digit0' || ev.key === '0')) {
        ev.preventDefault();
        window.parent.postMessage({ source: 'design-board-frame', type: 'zoom-100' }, '*');
        return;
      }
      if ((ev.metaKey || ev.ctrlKey) && ev.shiftKey && isZ) {
        ev.preventDefault();
        window.parent.postMessage(
          { source: 'design-board-frame', type: 'board-redo-shortcut' },
          '*'
        );
        return;
      }
      if (ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey && (ev.code === 'KeyG' || ev.key.toLowerCase() === 'g')) {
        ev.preventDefault();
        window.parent.postMessage({ source: 'design-board-frame', type: 'toggle-grid' }, '*');
        return;
      }
      if (
        !ev.metaKey &&
        !ev.ctrlKey &&
        !ev.altKey &&
        (ev.key === 'ArrowLeft' ||
          ev.key === 'ArrowRight' ||
          ev.key === 'ArrowUp' ||
          ev.key === 'ArrowDown')
      ) {
        const step = ev.shiftKey ? 10 : 1;
        const dx = ev.key === 'ArrowLeft' ? -step : ev.key === 'ArrowRight' ? step : 0;
        const dy = ev.key === 'ArrowUp' ? -step : ev.key === 'ArrowDown' ? step : 0;
        if (nudgeSelected(dx, dy)) ev.preventDefault();
      }
    });
  }

  function captureFallbackJpeg(w: number, h: number, ratio: number): string {
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(w * ratio));
    out.height = Math.max(1, Math.round(h * ratio));
    const ctx = out.getContext('2d');
    if (!ctx) return '';
    ctx.scale(ratio, ratio);

    const bodyBg = window.getComputedStyle(document.body).backgroundColor;
    const htmlBg = window.getComputedStyle(document.documentElement).backgroundColor;
    ctx.fillStyle =
      bodyBg && bodyBg !== 'rgba(0, 0, 0, 0)'
        ? bodyBg
        : htmlBg && htmlBg !== 'rgba(0, 0, 0, 0)'
          ? htmlBg
          : '#f4efe6';
    ctx.fillRect(0, 0, w, h);

    const visuals = document.querySelectorAll<HTMLElement>('img, canvas');
    visuals.forEach((el) => {
      if (isIgnoredNode(el)) return;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) return;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > h) return;
      try {
        ctx.save();
        ctx.globalAlpha = Math.min(1, Math.max(0, parseFloat(st.opacity) || 1));
        if (el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0) {
          ctx.drawImage(el, r.left, r.top, r.width, r.height);
        } else if (el instanceof HTMLCanvasElement && el.width > 0 && el.height > 0) {
          ctx.drawImage(el, r.left, r.top, r.width, r.height);
        }
        ctx.restore();
      } catch {
        // ignore
      }
    });

    const texts = document.querySelectorAll<HTMLElement>('h1, h2, h3, p, button, a, span');
    texts.forEach((el) => {
      if (isIgnoredNode(el) || el.children.length > 2) return;
      const txt = (el.innerText || '').replace(/\s+/g, ' ').trim();
      if (!txt) return;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.1) return;
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > h || r.width < 8) return;
      ctx.save();
      ctx.fillStyle = st.color || '#18181d';
      const fontSize = Math.min(64, Math.max(10, parseFloat(st.fontSize) || 14));
      ctx.font = `${st.fontWeight || '500'} ${fontSize}px -apple-system, sans-serif`;
      ctx.fillText(txt.slice(0, 65), r.left, r.top + fontSize * 0.88, r.width);
      ctx.restore();
    });

    return out.toDataURL('image/jpeg', 0.84);
  }

  let snapshotBusy = false;

  async function captureAndUploadSnapshot(): Promise<void> {
    if (snapshotBusy) return;
    snapshotBusy = true;
    const prevHover = hoverBox.style.display;
    const prevSelect = selectBox.style.display;
    const prevScrollX = window.scrollX;
    const prevScrollY = window.scrollY;
    hoverBox.style.display = 'none';
    selectBox.style.display = 'none';
    if (prevScrollX !== 0 || prevScrollY !== 0) {
      window.scrollTo(0, 0);
    }

    try {
      const w = targetWidth;
      const h = targetHeight;
      const ratio = w <= 500 ? 1 : Math.min(0.75, 1120 / w);

      const runToJpeg = async (skipFonts: boolean, timeoutMs: number): Promise<string> => {
        try {
          const jpegPromise = toJpeg(document.documentElement, {
            quality: 0.85,
            width: w,
            height: h,
            canvasWidth: Math.round(w * ratio),
            canvasHeight: Math.round(h * ratio),
            pixelRatio: ratio,
            skipAutoScale: true,
            skipFonts,
            cacheBust: false,
            filter: (node) => !isIgnoredNode(node),
          });
          const timeoutPromise = new Promise<string>((resolve) =>
            window.setTimeout(() => resolve(''), timeoutMs)
          );
          return await Promise.race([jpegPromise, timeoutPromise]);
        } catch {
          return '';
        }
      };

      // Try real embedded web fonts first; automatically fall back to skipFonts on CORS stylesheets
      let dataUrl = await runToJpeg(false, 2200);
      if (!dataUrl || dataUrl.length < 2800) {
        dataUrl = await runToJpeg(true, 1600);
      }

      if (!dataUrl || dataUrl.length < 2800) {
        dataUrl = captureFallbackJpeg(w, h, ratio);
      }

      if (dataUrl && dataUrl.startsWith('data:image/')) {
        const res = await fetch('/__db/api/save-preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectDir,
            variantId,
            device,
            pageHeight: h,
            dataUrl,
          }),
        });
        const json = (await res.json().catch(() => ({}))) as { previewUrl?: string };
        window.parent.postMessage(
          {
            source: 'design-board-frame',
            type: 'snapshot-saved',
            variantId,
            device,
            pageHeight: h,
            previewUrl: json.previewUrl || '',
          },
          '*'
        );
      } else {
        window.parent.postMessage(
          {
            source: 'design-board-frame',
            type: 'snapshot-failed',
            variantId,
            device,
          },
          '*'
        );
      }
    } finally {
      if (prevScrollX !== 0 || prevScrollY !== 0) {
        window.scrollTo(prevScrollX, prevScrollY);
      }
      hoverBox.style.display = prevHover;
      selectBox.style.display = prevSelect;
      snapshotBusy = false;
    }
  }

  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || d.target !== 'design-board-frame') return;

    if (d.type === 'set-mode') {
      finishInlineTextEdit();
      mode = (d.mode as ToolMode) || 'select';
      document.documentElement.setAttribute('data-db-mode', mode);
      if (mode === 'play' || mode === 'hand') {
        hoverBox.style.display = 'none';
        selectBox.style.display = 'none';
      } else if (selectedEl && mode === 'select') {
        updateBoxPosition(selectBox, selectLabel, selectedEl);
      }
    }

    if (d.type === 'select-by-selector' && typeof d.selector === 'string') {
      try {
        const found = document.querySelector<HTMLElement>(d.selector);
        if (found) {
          hoverBox.style.display = 'none';
          selectElement(found);
        }
      } catch {
        // ignore
      }
    }

    if (d.type === 'select-at-point' && typeof d.xPct === 'number' && typeof d.yPct === 'number') {
      const cx = (d.xPct / 100) * window.innerWidth;
      const cy = (d.yPct / 100) * window.innerHeight;
      const target = pickBestElement(cx, cy);
      if (target) selectElement(target);
    }

    if (d.type === 'edit-text-at-point' && typeof d.xPct === 'number' && typeof d.yPct === 'number') {
      const cx = (d.xPct / 100) * window.innerWidth;
      const cy = (d.yPct / 100) * window.innerHeight;
      const target = pickTextElement(cx, cy) || pickBestElement(cx, cy);
      if (target) startInlineTextEdit(target);
    }

    if (d.type === 'comment-at-point' && typeof d.xPct === 'number' && typeof d.yPct === 'number') {
      const cx = (d.xPct / 100) * window.innerWidth;
      const cy = (d.yPct / 100) * window.innerHeight;
      const target = pickBestElement(cx, cy);
      if (target) {
        const r = target.getBoundingClientRect();
        const rawText = (target.innerText || target.getAttribute('aria-label') || '')
          .replace(/\s+/g, ' ')
          .trim();
        window.parent.postMessage(
          {
            source: 'design-board-frame',
            type: 'element-clicked',
            variantId,
            device,
            selector: buildSelector(target),
            cid: target.getAttribute('data-cid') || undefined,
            tagName: formatTagBadge(target),
            textSnippet: rawText.slice(0, 90),
            xPct: Number(d.xPct.toFixed(2)),
            yPct: Number(d.yPct.toFixed(2)),
            scrollY: Math.round(window.scrollY),
            rectPx: {
              x: Math.round(r.left),
              y: Math.round(r.top + window.scrollY),
              w: Math.round(r.width),
              h: Math.round(r.height),
            },
          },
          '*'
        );
      }
    }

    if (d.type === 'clear-selection') {
      selectElement(null);
    }

    if (d.type === 'live-style' && typeof d.selector === 'string' && typeof d.prop === 'string') {
      try {
        const target =
          selectedEl && buildSelector(selectedEl) === d.selector
            ? selectedEl
            : document.querySelector<HTMLElement>(d.selector);
        if (target) {
          const cssProp = String(d.prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
          if (String(d.value ?? '').trim() === '') {
            target.style.removeProperty(cssProp);
          } else {
            target.style.setProperty(cssProp, String(d.value), 'important');
          }
          if (selectedEl === target) {
            updateBoxPosition(selectBox, selectLabel, target);
            window.parent.postMessage(
              {
                source: 'design-board-frame',
                type: 'element-selected',
                payload: buildSelectedPayload(target),
              },
              '*'
            );
          }
        }
      } catch {
        // ignore
      }
    }

    if (d.type === 'live-token' && typeof d.tokenName === 'string') {
      const name = String(d.tokenName);
      const val = String(d.tokenValue ?? '').trim();
      if (!val) {
        document.documentElement.style.removeProperty(name);
      } else {
        document.documentElement.style.setProperty(name, val);
      }
      window.parent.postMessage(
        {
          source: 'design-board-frame',
          type: 'root-tokens',
          variantId,
          device,
          rootTokens: extractRootTokens(),
        },
        '*'
      );
    }

    if (d.type === 'request-tokens') {
      window.parent.postMessage(
        {
          source: 'design-board-frame',
          type: 'root-tokens',
          variantId,
          device,
          rootTokens: extractRootTokens(),
        },
        '*'
      );
    }

    if (d.type === 'capture-now') {
      void captureAndUploadSnapshot();
    }

    if (d.type === 'live-style' || d.type === 'live-token') {
      invalidateVarIndex();
      if (tweakShown) drawTweakVeil();
    }

    if (d.type === 'tweak-scan' && Array.isArray(d.names)) {
      tweakScanNames = (d.names as unknown[]).filter(
        (n): n is string => typeof n === 'string' && n.startsWith('--')
      );
      lastTweakHoverKey = '';
      if (tweakScanNames.length > 0) {
        invalidateVarIndex();
        postTweakCounts();
        postSelectionTweaks();
      } else if (tweakShown) {
        tweakShown = null;
        drawTweakVeil();
      }
    }

    if (d.type === 'tweak-show') {
      tweakShown = typeof d.name === 'string' && d.name.startsWith('--') ? d.name : null;
      drawTweakVeil();
    }

    if (d.type === 'highlight-by-selector') {
      if (typeof d.selector === 'string' && d.selector) {
        try {
          const found = document.querySelector<HTMLElement>(d.selector);
          if (found && found !== selectedEl) updateBoxPosition(hoverBox, hoverLabel, found);
          else hoverBox.style.display = 'none';
        } catch {
          hoverBox.style.display = 'none';
        }
      } else {
        hoverBox.style.display = 'none';
      }
    }

    if (d.type === 'nudge' && typeof d.dx === 'number' && typeof d.dy === 'number') {
      nudgeSelected(d.dx, d.dy);
    }

    if (d.type === 'live-image' && typeof d.selector === 'string' && typeof d.src === 'string') {
      try {
        const target =
          selectedEl && buildSelector(selectedEl) === d.selector
            ? selectedEl
            : document.querySelector<HTMLElement>(d.selector);
        if (target) {
          applyImageToElement(target, d.kind === 'bg' ? 'bg' : 'img', d.src);
          const resend = () => {
            if (selectedEl === target) selectElement(target);
          };
          if (target instanceof HTMLImageElement && !target.complete) {
            target.addEventListener('load', resend, { once: true });
          } else {
            window.setTimeout(resend, 60);
          }
        }
      } catch {
        // ignore
      }
    }
  });

  const runInitialCapture = () => {
    if (isExport) return;
    const waitMs = isSnapshotOnly ? 800 : 850;
    const fontsReady = document.fonts ? document.fonts.ready.catch(() => undefined) : Promise.resolve();
    void fontsReady.then(() => {
      window.setTimeout(() => {
        window.parent.postMessage(
          {
            source: 'design-board-frame',
            type: 'root-tokens',
            variantId,
            device,
            rootTokens: extractRootTokens(),
          },
          '*'
        );
        void captureAndUploadSnapshot();
      }, waitMs);
    });
  };

  if (document.readyState === 'complete') {
    runInitialCapture();
  } else {
    window.addEventListener('load', runInitialCapture, { once: true });
  }

  window.parent.postMessage(
    {
      source: 'design-board-frame',
      type: 'ready',
      variantId,
      device,
    },
    '*'
  );
})();
