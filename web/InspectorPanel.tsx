import React, { useEffect, useRef, useState } from 'react';
import type {
  AncestorNode,
  RootTokenItem,
  SelectedElementPayload,
  StyleOverrideEntry,
  TokenOverrideEntry,
  VariantEntry,
} from '../server/types';
import { IconClose } from './icons';

export type InspectorTab = 'properties' | 'code' | 'tweaks';

interface Props {
  activeTab: InspectorTab;
  selected: SelectedElementPayload | null;
  activeVariant: VariantEntry | null;
  rootTokens: RootTokenItem[];
  pendingStyles: StyleOverrideEntry[];
  pendingTokens: TokenOverrideEntry[];
  /** How many elements on the awake artboard each :root variable touches. */
  tweakCounts: Record<string, number>;
  /** Variables linked to the hovered / selected element — highlighted in Tweaks. */
  linkedTweakNames: string[];
  onHoverToken: (tokenName: string | null) => void;
  onHoverLayer: (selector: string | null) => void;
  /** v2.6: replace the picture of the selected <img> / background-image block */
  onReplaceImage: (file: Blob) => void;
  onChangeImageFit: (fit: 'cover' | 'contain') => void;
  onChangeTab: (tab: InspectorTab) => void;
  onClose: () => void;
  onSelectAncestor: (selector: string) => void;
  onChangeStyle: (prop: string, value: string) => void;
  onChangeText: (newText: string) => void;
  onChangeToken: (tokenName: string, tokenValue: string) => void;
  onUndoHtml: () => void;
  onResetOverrides: () => void;
  onSendPendingToCode: () => void;
  onCopyText: (label: string, text: string) => void;
}

const layerKindIcon = (k: AncestorNode['kind']) => {
  if (k === 'text') return 'T';
  if (k === 'grid') return '⊞';
  if (k === 'row') return '⇄';
  if (k === 'button') return '⊡';
  if (k === 'media') return '▣';
  return '#';
};

export const InspectorPanel: React.FC<Props> = ({
  activeTab,
  selected,
  activeVariant,
  rootTokens,
  pendingStyles,
  pendingTokens,
  tweakCounts,
  linkedTweakNames,
  onHoverToken,
  onHoverLayer,
  onReplaceImage,
  onChangeImageFit,
  onChangeTab,
  onClose,
  onSelectAncestor,
  onChangeStyle,
  onChangeText,
  onChangeToken,
  onUndoHtml,
  onResetOverrides,
  onSendPendingToCode,
  onCopyText,
}) => {
  const c = selected?.computed;
  const [localText, setLocalText] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const img = selected?.image;
  const imgFit = img ? (img.fit.includes('contain') ? 'contain' : img.fit.includes('cover') ? 'cover' : '') : '';

  useEffect(() => {
    setLocalText(selected?.textSnippet || '');
  }, [selected?.selector, selected?.variantId, selected?.device, selected?.textSnippet]);

  const unpersistedCount =
    pendingStyles.length +
    pendingTokens.reduce((acc, t) => acc + Object.keys(t.tokens).length, 0);

  const tokensToShow =
    selected && selected.rootTokens.length > 0 ? selected.rootTokens : rootTokens;

  return (
    <aside className="cd-inspector" onPointerDown={(e) => e.stopPropagation()}>
      <div className="cd-insp-tabs">
        <div className="cd-insp-tab-group">
          <button
            type="button"
            className={`cd-insp-tab ${activeTab === 'properties' ? 'active' : ''}`}
            onClick={() => onChangeTab('properties')}
          >
            Properties
          </button>
          <button
            type="button"
            className={`cd-insp-tab ${activeTab === 'code' ? 'active' : ''}`}
            onClick={() => onChangeTab('code')}
          >
            Code
          </button>
          <button
            type="button"
            className={`cd-insp-tab ${activeTab === 'tweaks' ? 'active' : ''}`}
            onClick={() => onChangeTab('tweaks')}
          >
            Tweaks
          </button>
        </div>

        <button
          type="button"
          className="cd-pill-btn"
          style={{ padding: '5px' }}
          onClick={onClose}
          title="Закрыть панель"
        >
          <IconClose size={13} />
        </button>
      </div>

      <div className="cd-insp-body">
        {activeTab === 'properties' && (
          <>
            {!selected || !c ? (
              <div style={{ color: '#9898a0', lineHeight: 1.5, padding: '16px 4px' }}>
                Кликните стрелкой <strong>↖ (V)</strong> в любой заголовок, кнопку или секцию на
                макете, чтобы увидеть дерево слоёв и крутить свойства вживую.
              </div>
            ) : (
              <>
                {/* DOM ANCESTOR LAYER TREE (Screenshot 3!) */}
                <div className="cd-layer-tree" onMouseLeave={() => onHoverLayer(null)}>
                  {[
                    ...selected.ancestors.map((node, idx) => ({
                      node,
                      isCurrent: idx === selected.ancestors.length - 1,
                      isChild: false,
                    })),
                    ...(selected.children || []).map((node) => ({
                      node,
                      isCurrent: false,
                      isChild: true,
                    })),
                  ].map(({ node, isCurrent, isChild }, idx) => (
                    <button
                      key={`${isChild ? 'c' : 'a'}-${node.selector}-${idx}`}
                      type="button"
                      className={`cd-layer-row ${isCurrent ? 'current' : ''} ${isChild ? 'child' : ''}`}
                      style={{ paddingLeft: 6 + node.depth * 12 }}
                      onClick={() => onSelectAncestor(node.selector)}
                      onMouseEnter={() => onHoverLayer(isCurrent ? null : node.selector)}
                      title={node.selector}
                    >
                      <span style={{ opacity: 0.55, width: 12, textAlign: 'center' }}>
                        {layerKindIcon(node.kind)}
                      </span>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {node.label}
                      </span>
                    </button>
                  ))}
                </div>

                {/* IMAGE: preview + replace (file / ⌘V / drop) + cover / contain */}
                {img && (
                  <div className="cd-sec">
                    <div className="cd-sec-title">
                      Image {img.kind === 'bg' ? '· background-image' : '· <img>'}
                    </div>
                    <div
                      className={`cd-image-drop ${dropActive ? 'active' : ''}`}
                      tabIndex={0}
                      title="Перетащите сюда файл или нажмите ⌘V, чтобы заменить фото"
                      onDragOver={(e) => {
                        if (!e.dataTransfer.types.includes('Files')) return;
                        e.preventDefault();
                        e.stopPropagation();
                        setDropActive(true);
                      }}
                      onDragLeave={() => setDropActive(false)}
                      onDrop={(e) => {
                        const file = Array.from(e.dataTransfer.files || []).find((f) => f.type.startsWith('image/'));
                        setDropActive(false);
                        if (!file) return;
                        e.preventDefault();
                        e.stopPropagation();
                        onReplaceImage(file);
                      }}
                      onPaste={(e) => {
                        const item = Array.from(e.clipboardData?.items || []).find((it) =>
                          it.type.startsWith('image/')
                        );
                        const file = item?.getAsFile();
                        if (!file) return;
                        e.preventDefault();
                        e.stopPropagation();
                        onReplaceImage(file);
                      }}
                    >
                      <img className="cd-image-preview" src={img.src} alt="" draggable={false} />
                      <span className="cd-image-hint">Перетащите файл или ⌘V</span>
                    </div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <button
                        type="button"
                        className="cd-btn"
                        style={{ padding: '4px 9px', fontSize: 11.5 }}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        Заменить фото
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/svg+xml"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) onReplaceImage(file);
                        }}
                      />
                      <div
                        className="cd-seg-group"
                        style={{ marginLeft: 'auto', gridTemplateColumns: 'repeat(2, auto)' }}
                      >
                        {(['cover', 'contain'] as const).map((fit) => (
                          <button
                            key={fit}
                            type="button"
                            className={`cd-seg-btn ${imgFit === fit ? 'active' : ''}`}
                            style={{ padding: '3px 8px', width: 'auto' }}
                            onClick={() => onChangeImageFit(fit)}
                            title={img.kind === 'bg' ? `background-size: ${fit}` : `object-fit: ${fit}`}
                          >
                            {fit}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* QUICK CONTENT TEXT EDIT */}
                {selected.isTextEditable && (
                  <div className="cd-sec">
                    <div className="cd-sec-title">Content</div>
                    <input
                      className="cd-prop-input"
                      value={localText}
                      onChange={(e) => setLocalText(e.target.value)}
                      onBlur={() => {
                        if (localText !== selected.textSnippet) onChangeText(localText);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          onChangeText(localText);
                        }
                      }}
                    />
                  </div>
                )}

                {/* TEXT SECTION */}
                <div className="cd-sec">
                  <div className="cd-sec-title">Text</div>

                  <div className="cd-prop-row">
                    <span className="cd-prop-label">Font</span>
                    <input
                      className="cd-prop-input"
                      defaultValue={c.fontFamily}
                      key={`ff-${selected.selector}-${c.fontFamily}`}
                      onBlur={(e) => onChangeStyle('fontFamily', e.target.value)}
                      onKeyDown={(e) =>
                        e.key === 'Enter' &&
                        onChangeStyle('fontFamily', (e.target as HTMLInputElement).value)
                      }
                    />
                  </div>

                  <div className="cd-prop-row">
                    <span className="cd-prop-label">Weight</span>
                    <select
                      className="cd-prop-select"
                      value={c.fontWeight}
                      onChange={(e) => onChangeStyle('fontWeight', e.target.value)}
                    >
                      <option value="300">Light (300)</option>
                      <option value="400">Regular (400)</option>
                      <option value="500">Medium (500)</option>
                      <option value="600">Semibold (600)</option>
                      <option value="700">Bold (700)</option>
                      <option value="800">Extrabold (800)</option>
                    </select>
                  </div>

                  <div className="cd-prop-row">
                    <span className="cd-prop-label">Size</span>
                    <input
                      className="cd-prop-input"
                      defaultValue={c.fontSize}
                      key={`fs-${selected.selector}-${c.fontSize}`}
                      onBlur={(e) => onChangeStyle('fontSize', e.target.value)}
                      onKeyDown={(e) =>
                        e.key === 'Enter' &&
                        onChangeStyle('fontSize', (e.target as HTMLInputElement).value)
                      }
                    />
                  </div>

                  <div className="cd-prop-row">
                    <span className="cd-prop-label">Spacing</span>
                    <div className="cd-grid-2">
                      <input
                        className="cd-prop-input"
                        title="Line height"
                        defaultValue={c.lineHeight}
                        key={`lh-${selected.selector}-${c.lineHeight}`}
                        onBlur={(e) => onChangeStyle('lineHeight', e.target.value)}
                        onKeyDown={(e) =>
                          e.key === 'Enter' &&
                          onChangeStyle('lineHeight', (e.target as HTMLInputElement).value)
                        }
                      />
                      <input
                        className="cd-prop-input"
                        title="Letter spacing"
                        defaultValue={c.letterSpacing}
                        key={`ls-${selected.selector}-${c.letterSpacing}`}
                        onBlur={(e) => onChangeStyle('letterSpacing', e.target.value)}
                        onKeyDown={(e) =>
                          e.key === 'Enter' &&
                          onChangeStyle('letterSpacing', (e.target as HTMLInputElement).value)
                        }
                      />
                    </div>
                  </div>

                  <div className="cd-prop-row">
                    <span className="cd-prop-label">Color</span>
                    <div className="cd-color-field">
                      <input
                        type="color"
                        className="cd-color-swatch"
                        value={c.colorHex}
                        onChange={(e) => onChangeStyle('color', e.target.value)}
                      />
                      <input
                        className="cd-prop-input"
                        style={{ border: 'none', padding: '2px 0' }}
                        defaultValue={c.colorHex}
                        key={`col-${selected.selector}-${c.colorHex}`}
                        onBlur={(e) => onChangeStyle('color', e.target.value)}
                        onKeyDown={(e) =>
                          e.key === 'Enter' &&
                          onChangeStyle('color', (e.target as HTMLInputElement).value)
                        }
                      />
                    </div>
                  </div>

                  <div className="cd-prop-row">
                    <span className="cd-prop-label">Align</span>
                    <div className="cd-seg-group">
                      {(['left', 'center', 'right', 'justify'] as const).map((al) => (
                        <button
                          key={al}
                          type="button"
                          className={`cd-seg-btn ${c.textAlign.includes(al) ? 'active' : ''}`}
                          onClick={() => onChangeStyle('textAlign', al)}
                        >
                          {al === 'left' ? '⫷' : al === 'center' ? '≡' : al === 'right' ? '⫸' : '≣'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* SIZE SECTION */}
                <div className="cd-sec">
                  <div className="cd-sec-title">Size</div>
                  <div className="cd-prop-row">
                    <span className="cd-prop-label">W × H</span>
                    <div className="cd-grid-2">
                      <input
                        className="cd-prop-input"
                        defaultValue={c.width}
                        key={`w-${selected.selector}-${c.width}`}
                        onBlur={(e) => onChangeStyle('width', e.target.value)}
                        onKeyDown={(e) =>
                          e.key === 'Enter' &&
                          onChangeStyle('width', (e.target as HTMLInputElement).value)
                        }
                      />
                      <input
                        className="cd-prop-input"
                        defaultValue={c.height}
                        key={`h-${selected.selector}-${c.height}`}
                        onBlur={(e) => onChangeStyle('height', e.target.value)}
                        onKeyDown={(e) =>
                          e.key === 'Enter' &&
                          onChangeStyle('height', (e.target as HTMLInputElement).value)
                        }
                      />
                    </div>
                  </div>

                  <div className="cd-prop-row">
                    <span className="cd-prop-label">Position</span>
                    <select
                      className="cd-prop-select"
                      value={c.position}
                      onChange={(e) => onChangeStyle('position', e.target.value)}
                    >
                      <option value="static">Static / Inline</option>
                      <option value="relative">Relative</option>
                      <option value="absolute">Absolute</option>
                      <option value="fixed">Fixed</option>
                    </select>
                  </div>
                </div>

                {/* LAYOUT SECTION */}
                <div className="cd-sec">
                  <div className="cd-sec-title">Layout</div>

                  <div className="cd-prop-row">
                    <span className="cd-prop-label">Padding</span>
                    <div className="cd-grid-4">
                      {(
                        [
                          ['paddingTop', c.paddingTop, 'T'],
                          ['paddingRight', c.paddingRight, 'R'],
                          ['paddingBottom', c.paddingBottom, 'B'],
                          ['paddingLeft', c.paddingLeft, 'L'],
                        ] as const
                      ).map(([prop, val, hint]) => (
                        <input
                          key={`${prop}-${selected.selector}-${val}`}
                          className="cd-prop-input"
                          style={{ padding: '4px 5px', textAlign: 'center' }}
                          title={hint}
                          defaultValue={val.replace('px', '')}
                          onBlur={(e) => {
                            const raw = e.target.value.trim();
                            onChangeStyle(prop, /^\d+$/.test(raw) ? `${raw}px` : raw);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              const raw = (e.target as HTMLInputElement).value.trim();
                              onChangeStyle(prop, /^\d+$/.test(raw) ? `${raw}px` : raw);
                            }
                          }}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="cd-prop-row">
                    <span className="cd-prop-label">Margin</span>
                    <div className="cd-grid-4">
                      {(
                        [
                          ['marginTop', c.marginTop, 'T'],
                          ['marginRight', c.marginRight, 'R'],
                          ['marginBottom', c.marginBottom, 'B'],
                          ['marginLeft', c.marginLeft, 'L'],
                        ] as const
                      ).map(([prop, val, hint]) => (
                        <input
                          key={`${prop}-${selected.selector}-${val}`}
                          className="cd-prop-input"
                          style={{ padding: '4px 5px', textAlign: 'center' }}
                          title={hint}
                          defaultValue={val.replace('px', '')}
                          onBlur={(e) => {
                            const raw = e.target.value.trim();
                            onChangeStyle(prop, /^-?\d+$/.test(raw) ? `${raw}px` : raw);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              const raw = (e.target as HTMLInputElement).value.trim();
                              onChangeStyle(prop, /^-?\d+$/.test(raw) ? `${raw}px` : raw);
                            }
                          }}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="cd-prop-row">
                    <span className="cd-prop-label">Gap</span>
                    <input
                      className="cd-prop-input"
                      defaultValue={c.gap}
                      key={`gap-${selected.selector}-${c.gap}`}
                      onBlur={(e) => {
                        const raw = e.target.value.trim();
                        onChangeStyle('gap', /^\d+$/.test(raw) ? `${raw}px` : raw);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const raw = (e.target as HTMLInputElement).value.trim();
                          onChangeStyle('gap', /^\d+$/.test(raw) ? `${raw}px` : raw);
                        }
                      }}
                    />
                  </div>
                </div>

                {/* APPEARANCE SECTION */}
                <div className="cd-sec" style={{ borderBottom: 'none' }}>
                  <div className="cd-sec-title">Appearance</div>

                  <div className="cd-prop-row">
                    <span className="cd-prop-label">Fill</span>
                    <div className="cd-color-field">
                      <input
                        type="color"
                        className="cd-color-swatch"
                        value={c.backgroundHex}
                        onChange={(e) => onChangeStyle('backgroundColor', e.target.value)}
                      />
                      <input
                        className="cd-prop-input"
                        style={{ border: 'none', padding: '2px 0' }}
                        defaultValue={
                          c.backgroundColor === 'rgba(0, 0, 0, 0)' ? 'None' : c.backgroundHex
                        }
                        key={`bg-${selected.selector}-${c.backgroundColor}`}
                        onBlur={(e) => {
                          const val = e.target.value.trim();
                          onChangeStyle(
                            'backgroundColor',
                            val.toLowerCase() === 'none' ? 'transparent' : val
                          );
                        }}
                      />
                    </div>
                  </div>

                  <div className="cd-prop-row">
                    <span className="cd-prop-label">Radius</span>
                    <input
                      className="cd-prop-input"
                      defaultValue={c.borderRadius}
                      key={`rad-${selected.selector}-${c.borderRadius}`}
                      onBlur={(e) => {
                        const raw = e.target.value.trim();
                        onChangeStyle('borderRadius', /^\d+$/.test(raw) ? `${raw}px` : raw);
                      }}
                    />
                  </div>

                  <div className="cd-prop-row">
                    <span className="cd-prop-label">Opacity</span>
                    <input
                      className="cd-prop-input"
                      defaultValue={c.opacity}
                      key={`op-${selected.selector}-${c.opacity}`}
                      onBlur={(e) => onChangeStyle('opacity', e.target.value)}
                    />
                  </div>
                </div>
              </>
            )}
          </>
        )}

        {activeTab === 'code' && (
          <>
            {!selected ? (
              <div style={{ color: '#9898a0', padding: '12px 4px' }}>
                Выберите элемент стрелкой <strong>↖ (V)</strong>, чтобы посмотреть его чистый HTML и
                вычисленный CSS.
              </div>
            ) : (
              <>
                <div className="cd-sec">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="cd-sec-title">Computed CSS</span>
                    <button
                      type="button"
                      className="cd-btn ghost"
                      style={{ padding: '2px 7px', fontSize: 11 }}
                      onClick={() => onCopyText('CSS скопирован', selected.cssSnippet)}
                    >
                      Копировать
                    </button>
                  </div>
                  <pre className="cd-code-pre">{selected.cssSnippet}</pre>
                </div>

                <div className="cd-sec" style={{ borderBottom: 'none' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="cd-sec-title">DOM HTML</span>
                    <button
                      type="button"
                      className="cd-btn ghost"
                      style={{ padding: '2px 7px', fontSize: 11 }}
                      onClick={() => onCopyText('HTML скопирован', selected.outerHtmlSnippet)}
                    >
                      Копировать
                    </button>
                  </div>
                  <pre className="cd-code-pre">{selected.outerHtmlSnippet}</pre>
                </div>
              </>
            )}
          </>
        )}

        {activeTab === 'tweaks' && (
          <div className="cd-sec" style={{ borderBottom: 'none' }}>
            <div className="cd-sec-title">
              Токены темы (:root) {activeVariant ? `· ${activeVariant.id}` : ''}
            </div>
            <p style={{ color: '#9898a0', fontSize: 11.5, lineHeight: 1.45 }}>
              Меняйте глобальные переменные цветов, отступов и шрифтов макета в реальном времени без
              траты токенов чата.
            </p>

            {tokensToShow.length === 0 ? (
              <div style={{ color: '#66666e', paddingTop: 8 }}>
                Кликните в макет, чтобы загрузить его CSS-переменные `:root`.
              </div>
            ) : (
              <div
                style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 6 }}
                onMouseLeave={() => onHoverToken(null)}
              >
                {tokensToShow.map((tok) => {
                  const count = tweakCounts[tok.name];
                  const isLinked = linkedTweakNames.includes(tok.name);
                  return (
                  <div
                    className={`cd-prop-row cd-tweak-row ${isLinked ? 'linked' : ''}`}
                    key={tok.name}
                    style={{ gridTemplateColumns: '112px 1fr' }}
                    onMouseEnter={() => onHoverToken(tok.name)}
                  >
                    <span
                      className="cd-prop-label cd-tweak-name"
                      title={
                        count === undefined
                          ? tok.name
                          : `${tok.name} — влияет на ${count} эл. на открытом макете (наведите, чтобы подсветить)`
                      }
                    >
                      <span>{tok.name.replace(/^--/, '')}</span>
                      {count !== undefined && (
                        <span className="cd-tweak-count">
                          {count > 0 ? `${count} эл.` : 'не используется'}
                        </span>
                      )}
                    </span>
                    {tok.kind === 'color' && tok.value.startsWith('#') ? (
                      <div className="cd-color-field">
                        <input
                          type="color"
                          className="cd-color-swatch"
                          defaultValue={tok.value.slice(0, 7)}
                          onChange={(e) => onChangeToken(tok.name, e.target.value)}
                        />
                        <input
                          className="cd-prop-input"
                          style={{ border: 'none', padding: '2px 0' }}
                          defaultValue={tok.value}
                          onBlur={(e) => onChangeToken(tok.name, e.target.value)}
                        />
                      </div>
                    ) : (
                      <input
                        className="cd-prop-input"
                        defaultValue={tok.value}
                        onBlur={(e) => onChangeToken(tok.name, e.target.value)}
                        onKeyDown={(e) =>
                          e.key === 'Enter' &&
                          onChangeToken(tok.name, (e.target as HTMLInputElement).value)
                        }
                      />
                    )}
                  </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="cd-insp-footer">
        {activeVariant?.kind === 'html' ? (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ color: '#22c55e', fontSize: 11 }}>✓ Сохраняется прямо в HTML</span>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className="cd-btn"
                style={{ padding: '4px 8px', fontSize: 11 }}
                onClick={onUndoHtml}
                title="Откатить последнюю правку в HTML (⌘Z)"
              >
                ↶ Undo
              </button>
              <button
                type="button"
                className="cd-btn ghost"
                style={{ padding: '4px 7px', fontSize: 11 }}
                onClick={onResetOverrides}
              >
                Сброс
              </button>
            </div>
          </div>
        ) : unpersistedCount > 0 ? (
          <>
            <button
              type="button"
              className="cd-btn primary"
              style={{ width: '100%' }}
              onClick={onSendPendingToCode}
            >
              Перенести в код проекта ({unpersistedCount}) ↵
            </button>
            <button
              type="button"
              className="cd-btn ghost"
              style={{ width: '100%', fontSize: 11 }}
              onClick={onResetOverrides}
            >
              Сбросить временные CSS-правки
            </button>
          </>
        ) : (
          <span style={{ color: '#66666e', fontSize: 11 }}>
            Любые изменения в Properties сразу видны на макете
          </span>
        )}
      </div>
    </aside>
  );
};
