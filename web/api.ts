import { App as McpApp } from '@modelcontextprotocol/ext-apps';
import type {
  BoardAppPayload,
  CommentPin,
  SelectedElementPayload,
  StyleOverrideEntry,
  TokenOverrideEntry,
} from '../server/types';

export class BoardBridge {
  private mcpApp: McpApp | null = null;
  private isMcpConnected = false;
  private serverOrigin = '';
  private projectDir = '';
  private eventSource: EventSource | null = null;
  private lifecycleBound = false;
  public onPayloadUpdate: ((payload: BoardAppPayload, isInitial?: boolean) => void) | null = null;

  private bindLifecycleListeners() {
    if (this.lifecycleBound || typeof window === 'undefined') return;
    this.lifecycleBound = true;

    const closeSse = () => {
      if (this.eventSource) {
        this.eventSource.close();
        this.eventSource = null;
      }
    };

    window.addEventListener('pagehide', closeSse);
    window.addEventListener('beforeunload', closeSse);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          closeSse();
        } else if (document.visibilityState === 'visible' && this.serverOrigin) {
          this.connectSse();
          const qs = this.projectDir ? `?project=${encodeURIComponent(this.projectDir)}` : '';
          void fetch(`${this.serverOrigin}/__db/api/state${qs}`)
            .then((r) => (r.ok ? (r.json() as Promise<BoardAppPayload>) : null))
            .then((payload) => {
              if (payload && payload.manifest) {
                this.applyServerInfo(payload);
                this.onPayloadUpdate?.(payload, false);
              }
            })
            .catch(() => {});
        }
      });
    }
  }

  async init(): Promise<BoardAppPayload> {
    const urlParams = new URLSearchParams(window.location.search);
    const urlProject = urlParams.get('project') || '';
    const isStandaloneHttp =
      window.location.protocol.startsWith('http') &&
      (window.location.pathname.startsWith('/__db/board') || window.location.pathname === '/board');

    if (!isStandaloneHttp) {
      try {
        const app = new McpApp({ name: 'Design Board', version: '2.0.0' });
        app.ontoolresult = (res) => {
          const sc = (res as { structuredContent?: BoardAppPayload })?.structuredContent;
          if (sc && sc.manifest) {
            this.applyServerInfo(sc);
            this.onPayloadUpdate?.(sc, false);
          }
        };

        const connectPromise = app.connect().then(() => true);
        const timeoutPromise = new Promise<boolean>((resolve) =>
          window.setTimeout(() => resolve(false), 650)
        );
        const connected = await Promise.race([connectPromise, timeoutPromise]);
        if (connected) {
          this.mcpApp = app;
          this.isMcpConnected = true;
          const res = await app.callServerTool({
            name: 'app_get_state',
            arguments: urlProject ? { projectDir: urlProject } : {},
          });
          const sc = (res as { structuredContent?: BoardAppPayload })?.structuredContent;
          if (sc && sc.manifest) {
            this.applyServerInfo(sc);
            this.connectSse();
            return sc;
          }
        }
      } catch {
        // Fallback to HTTP mode
      }
    }

    const origin = window.location.origin.startsWith('http')
      ? window.location.origin
      : 'http://127.0.0.1:4580';
    this.serverOrigin = origin;
    const qs = urlProject ? `?project=${encodeURIComponent(urlProject)}` : '';
    const res = await fetch(`${origin}/__db/api/state${qs}`);
    const payload = (await res.json()) as BoardAppPayload;
    this.applyServerInfo(payload);
    this.connectSse();
    return payload;
  }

  private applyServerInfo(payload: BoardAppPayload) {
    if (payload.serverOrigin) this.serverOrigin = payload.serverOrigin;
    const nextDir = payload.manifest?.projectDir || '';
    if (nextDir && nextDir !== this.projectDir) {
      const hadPrev = Boolean(this.projectDir);
      this.projectDir = nextDir;
      if (
        window.location.protocol.startsWith('http') &&
        (window.location.pathname.startsWith('/__db/board') || window.location.pathname === '/board')
      ) {
        try {
          const u = new URL(window.location.href);
          u.searchParams.set('project', nextDir);
          window.history.replaceState(null, '', u.pathname + u.search);
        } catch {
          // ignore
        }
      }
      if (hadPrev) {
        this.reconnectSse();
      }
    }
  }

  private reconnectSse() {
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    this.connectSse();
  }

  private connectSse() {
    this.bindLifecycleListeners();
    if (!this.serverOrigin || this.eventSource) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    try {
      const qs = this.projectDir ? `?project=${encodeURIComponent(this.projectDir)}` : '';
      const es = new EventSource(`${this.serverOrigin}/__db/api/events${qs}`);
      es.addEventListener('state', (ev) => {
        try {
          const payload = JSON.parse((ev as MessageEvent).data) as BoardAppPayload;
          if (payload && payload.manifest) {
            this.applyServerInfo(payload);
            this.onPayloadUpdate?.(payload, false);
          }
        } catch {
          // ignore
        }
      });
      this.eventSource = es;
    } catch {
      // optional
    }
  }

  async rpc<T = BoardAppPayload>(action: string, args: Record<string, unknown> = {}): Promise<T> {
    const mergedArgs = this.projectDir ? { projectDir: this.projectDir, ...args } : args;
    if (this.serverOrigin) {
      try {
        const res = await fetch(`${this.serverOrigin}/__db/api/rpc`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, args: mergedArgs }),
        });
        if (res.ok) {
          const data = (await res.json()) as T;
          if (data && typeof data === 'object' && 'manifest' in (data as Record<string, unknown>)) {
            this.applyServerInfo(data as unknown as BoardAppPayload);
          }
          return data;
        }
      } catch {
        // fallback below
      }
    }

    if (this.isMcpConnected && this.mcpApp) {
      const res = await this.mcpApp.callServerTool({
        name: 'app_rpc',
        arguments: { action, args: mergedArgs },
      });
      const sc = (res as { structuredContent?: T }).structuredContent as T;
      if (sc && typeof sc === 'object' && 'manifest' in (sc as Record<string, unknown>)) {
        this.applyServerInfo(sc as unknown as BoardAppPayload);
      }
      return sc;
    }

    throw new Error('Board server unreachable');
  }

  openExternalUrl(url: string) {
    if (this.isMcpConnected && this.mcpApp) {
      void this.mcpApp.openLink({ url }).catch(() => {
        window.open(url, '_blank', 'noopener,noreferrer');
      });
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }

  async sendBundleToChat(opts: AgentBundleOptions): Promise<'sent' | 'copied'> {
    const promptText = buildAgentPrompt(opts);

    if (this.isMcpConnected && this.mcpApp) {
      try {
        await this.mcpApp.updateModelContext({
          content: [{ type: 'text', text: promptText }],
        });
      } catch {
        // ignore
      }
      try {
        const res = await this.mcpApp.sendMessage({
          role: 'user',
          content: [{ type: 'text', text: promptText }],
        });
        if (!(res as { isError?: boolean })?.isError) {
          return 'sent';
        }
      } catch {
        // fallback to clipboard
      }
    }

    await copyTextToClipboard(promptText);
    return 'copied';
  }
}

export interface AgentBundleOptions {
  customMessage?: string;
  selectedElement?: SelectedElementPayload | null;
  openPins: CommentPin[];
  pendingStyles: StyleOverrideEntry[];
  pendingTokens: TokenOverrideEntry[];
  variantTitles: Map<string, string>;
}

export async function copyTextToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

/** Builds the structured prompt with open pins + Properties/Tweaks edits for the agent. */
export function buildAgentPrompt(opts: AgentBundleOptions): string {
  const lines: string[] = [];

  if (opts.customMessage && opts.customMessage.trim()) {
    lines.push(opts.customMessage.trim(), '');
    if (opts.selectedElement) {
      const sel = opts.selectedElement;
      const vTitle = opts.variantTitles.get(sel.variantId) || sel.variantId;
      const devLabel = sel.device === 'mobile' ? 'Mobile 390px' : 'Desktop 1440px';
      lines.push(
        `**Выбранный блок на Design Board:**`,
        `- Вариант: \`${sel.variantId}\` (${vTitle}) · ${devLabel}`,
        `- Элемент: \`${sel.tagName}\`${sel.textSnippet ? ` («${sel.textSnippet}»)` : ''} · \`${sel.rectPx.w}×${sel.rectPx.h} px\``,
        `- Селектор: \`${sel.selector}\``,
        ''
      );
    }
  } else {
    lines.push('Внеси точечные правки в код проекта по моим изменениям с Design Board:', '');
  }

  if (opts.openPins.length > 0) {
    lines.push('### Комментарии по пинам:');
    opts.openPins.forEach((p, idx) => {
      const title = opts.variantTitles.get(p.variantId) || p.variantId;
      const devLabel = p.device === 'mobile' ? 'Mobile 390px' : 'Desktop 1440px';
      const snippetPart = p.textSnippet ? ` («${p.textSnippet}»)` : '';
      lines.push(
        `${idx + 1}. **[#${p.number} · ${p.variantId} (${title}) · ${devLabel}]**`,
        `   - Элемент: \`${p.tagName}\`${snippetPart}, \`${p.rectPx.w}×${p.rectPx.h} px\``,
        `   - Селектор: \`${p.selector}\``,
        `   - Правка: ${p.comment || 'Поправь этот блок'}`
      );
    });
    lines.push('');
  }

  if (opts.pendingStyles.length > 0) {
    lines.push('### Точные правки из панели Properties:');
    opts.pendingStyles.forEach((st) => {
      const devLabel = st.device === 'mobile' ? 'Mobile 390px' : 'Desktop 1440px';
      const cssPairs = Object.entries(st.styles)
        .map(([k, v]) => `${k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}: ${v}`)
        .join('; ');
      lines.push(
        `- **[${st.variantId} · ${devLabel}]** \`${st.selector}\`:` +
          (cssPairs ? ` CSS \`{ ${cssPairs} }\`` : '') +
          (st.textOverride !== undefined ? ` Текст → «${st.textOverride}»` : '') +
          (st.imageFilePath ? ` Картинка → файл \`${st.imageFilePath}\`` : '')
      );
    });
    lines.push('');
  }

  if (opts.pendingTokens.length > 0) {
    lines.push('### Обновлённые CSS-переменные темы (Tweaks):');
    opts.pendingTokens.forEach((t) => {
      const pairs = Object.entries(t.tokens)
        .map(([k, v]) => `${k}: ${v}`)
        .join('; ');
      if (pairs) lines.push(`- **[${t.variantId}]** \`:root { ${pairs} }\``);
    });
    lines.push('');
  }

  lines.push(
    'После внесения правок вызови `resolve_comments` (с `clearAppliedOverrides: true`), чтобы закрыть пины и обновить полноразмерные снимки.' +
      (opts.openPins.length > 0
        ? ' В `resolutions` передай по каждому пину одну короткую строку, что изменено: `[{ pin: 1, note: "…" }]`.'
        : '')
  );

  return lines.join('\n');
}
