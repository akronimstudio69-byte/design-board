import React, { useEffect, useRef, useState } from 'react';
import {
  getPresetFrameSpec,
  type BoardPage,
  type CommentPin,
  type DeviceKind,
  type ToolMode,
  type VariantEntry,
} from '../server/types';
import {
  IconClose,
  IconDownload,
  IconExternal,
  IconMore,
  IconPhoneExternal,
  IconPlay,
} from './icons';

export interface ActiveFrameState {
  variantId: string;
  device: DeviceKind;
  mode: ToolMode;
}

export interface DraftPinState {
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
}

interface Props {
  variant: VariantEntry;
  pages: BoardPage[];
  serverOrigin: string;
  projectDir: string;
  pins: CommentPin[];
  unpersistedCount: number;
  nextPinNumber: number;
  activeTool: ToolMode;
  activeFrame: ActiveFrameState | null;
  activeScrollY: number;
  activeIframeRef: React.RefObject<HTMLIFrameElement | null>;
  draftPin: DraftPinState | null;
  draftText: string;
  editingPinId: string | null;
  editingText: string;
  onStartCardDrag: (e: React.PointerEvent, variant: VariantEntry) => void;
  onWakeAndAct: (
    variantId: string,
    device: DeviceKind,
    modeOverride?: ToolMode,
    clickCoord?: { xPct: number; yPct: number }
  ) => void;
  onSleepFrame: () => void;
  onOpenUnpersistedInspector: (variantId: string, device: DeviceKind) => void;
  onOpenVariantInNewTab: (variant: VariantEntry) => void;
  onOpenMobileMockupTab: (variant: VariantEntry) => void;
  onInvalidateVariantPreviews: (variantId: string) => void;
  onRenameVariant: (variantId: string, newTitle: string) => void;
  onDuplicateVariant: (variantId: string) => void;
  onMoveVariantToPage: (variantId: string, pageId: string) => void;
  onDeleteVariant: (variantId: string) => void;
  onDraftTextChange: (val: string) => void;
  onSaveDraftPin: () => void;
  onCancelDraftPin: () => void;
  onOpenEditPin: (pin: CommentPin) => void;
  onEditTextChange: (val: string) => void;
  onSaveEditPin: (pinId: string) => void;
  onToggleResolvePin: (pin: CommentPin) => void;
  onDeletePin: (pinId: string) => void;
  onCloseEditPin: () => void;
  safeAreaOn: boolean;
  onToggleSafeArea: () => void;
  onExportPng: (variantId: string, device: DeviceKind, scale: 1 | 2) => void;
}

export const ArtboardPairCard: React.FC<Props> = ({
  variant,
  pages,
  serverOrigin,
  projectDir,
  pins,
  unpersistedCount,
  nextPinNumber,
  activeTool,
  activeFrame,
  activeScrollY,
  activeIframeRef,
  draftPin,
  draftText,
  editingPinId,
  editingText,
  onStartCardDrag,
  onWakeAndAct,
  onSleepFrame,
  onOpenUnpersistedInspector,
  onOpenVariantInNewTab,
  onOpenMobileMockupTab,
  onInvalidateVariantPreviews,
  onRenameVariant,
  onDuplicateVariant,
  onMoveVariantToPage,
  onDeleteVariant,
  onDraftTextChange,
  onSaveDraftPin,
  onCancelDraftPin,
  onOpenEditPin,
  onEditTextChange,
  onSaveEditPin,
  onToggleResolvePin,
  onDeletePin,
  onCloseEditPin,
  safeAreaOn,
  onToggleSafeArea,
  onExportPng,
}) => {
  // Which strip's "..." menu is open (both 1440 and 390 headers have the button)
  const [menuOpenDevice, setMenuOpenDevice] = useState<DeviceKind | null>(null);
  const menuOpen = menuOpenDevice !== null;
  const setMenuOpen = (open: boolean) => {
    if (!open) setMenuOpenDevice(null);
  };
  const [isRenaming, setIsRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState(variant.title);
  const cancelRenameRef = useRef(false);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isRenaming) {
      setTitleDraft(variant.title);
    }
  }, [variant.title, isRenaming]);

  useEffect(() => {
    if (isRenaming && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [isRenaming]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const isSinglePreset = Boolean(variant.preset && variant.preset !== 'site');
  const showDesktop = isSinglePreset ? true : variant.devices !== 'mobile';
  const showMobile = isSinglePreset ? false : variant.devices !== 'desktop';
  const isVariantAwake = activeFrame?.variantId === variant.id;

  const exportHtmlUrl = `${serverOrigin}/__db/export-html/${encodeURIComponent(
    variant.id
  )}?project=${encodeURIComponent(projectDir)}`;
  const exportDesktopJpgUrl = `${serverOrigin}/__db/export-image/${encodeURIComponent(
    variant.id
  )}?device=desktop&project=${encodeURIComponent(projectDir)}`;

  const renderMoreMenu = (device: DeviceKind) => (
    <div
      ref={menuOpenDevice === device ? moreMenuRef : undefined}
      style={{ position: 'relative', display: 'inline-flex' }}
    >
      <button
        type="button"
        className="cd-play-chip"
        onClick={() => setMenuOpenDevice((cur) => (cur === device ? null : device))}
        title="Действия с макетом (экспорт, перенос на другую страницу, дубликат)"
      >
        <IconMore size={14} />
      </button>

      {menuOpenDevice === device && (
        <div
          className="cd-dropdown-menu"
          style={{
            right: 0,
            left: 'auto',
            minWidth: 210,
            transform: 'scale(var(--inv-scale, 1))',
            transformOrigin: '100% 0',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <a
            href={exportHtmlUrl}
            download={`${variant.id}.html`}
            className="cd-dropdown-row"
            style={{ textDecoration: 'none' }}
            onClick={() => setMenuOpen(false)}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <IconDownload size={13} />
              <span>Скачать чистый .html</span>
            </span>
          </a>
          <a
            href={exportDesktopJpgUrl}
            download={`${variant.id}-desktop.jpg`}
            className="cd-dropdown-row"
            style={{ textDecoration: 'none' }}
            onClick={() => setMenuOpen(false)}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <IconDownload size={13} />
              <span>Скачать снимок .jpg</span>
            </span>
          </a>
          {([1, 2] as const).map((sc) => (
            <button
              key={`png-${sc}`}
              type="button"
              className="cd-dropdown-row"
              onClick={() => {
                onExportPng(variant.id, device, sc);
                setMenuOpen(false);
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <IconDownload size={13} />
                <span>Скачать PNG {sc}x{sc === 2 ? ' (Retina)' : ''}</span>
              </span>
            </button>
          ))}

          <div className="cd-dropdown-sep" />

          <button
            type="button"
            className="cd-dropdown-row"
            onClick={() => {
              onInvalidateVariantPreviews(variant.id);
              setMenuOpen(false);
            }}
          >
            <span>↻ Переснять превью</span>
          </button>
          <button
            type="button"
            className="cd-dropdown-row"
            onClick={() => {
              onDuplicateVariant(variant.id);
              setMenuOpen(false);
            }}
          >
            <span>⧉ Дублировать</span>
          </button>

          <div className="cd-dropdown-sep" />
          <div style={{ padding: '3px 9px', fontSize: 10.5, color: '#66666e' }}>
            Переместить на страницу:
          </div>
          {pages
            .filter((p) => p.id !== variant.pageId)
            .map((p) => (
              <button
                key={p.id}
                type="button"
                className="cd-dropdown-row"
                onClick={() => {
                  onMoveVariantToPage(variant.id, p.id);
                  setMenuOpen(false);
                }}
              >
                <span>→ {p.name}</span>
              </button>
            ))}

          <div className="cd-dropdown-sep" />
          <button
            type="button"
            className="cd-dropdown-row"
            style={{ color: '#fca5a5' }}
            onClick={() => {
              onDeleteVariant(variant.id);
              setMenuOpen(false);
            }}
          >
            <span>✕ Удалить в корзину</span>
          </button>
        </div>
      )}
    </div>
  );

  const renderStrip = (device: DeviceKind) => {
    const spec = getPresetFrameSpec(variant.preset, device, variant);
    const w = spec.width;
    const h = spec.height;

    const isAwake = activeFrame?.variantId === variant.id && activeFrame?.device === device;
    const rawPreview = device === 'mobile' ? variant.previewMobileUrl : variant.previewDesktopUrl;
    const previewSrc = rawPreview
      ? rawPreview.startsWith('http')
        ? rawPreview
        : `${serverOrigin}${rawPreview}`
      : '';

    const framePins = pins.filter((p) => p.device === device);
    const frameDraft =
      draftPin && draftPin.variantId === variant.id && draftPin.device === device ? draftPin : null;

    const frameMode = isAwake ? activeFrame.mode : activeTool;
    const renderUrl = `${serverOrigin}/__db/render/${encodeURIComponent(
      variant.id
    )}?device=${device}&snapshot=0&mode=${frameMode}&project=${encodeURIComponent(projectDir)}`;

    const handleSleepingClick = (e: React.MouseEvent<HTMLDivElement>) => {
      if (activeTool === 'hand') return;
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      const xPct = Math.min(100, Math.max(0, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100));
      const yPct = Math.min(100, Math.max(0, ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100));
      onWakeAndAct(variant.id, device, activeTool, { xPct, yPct });
    };

    const isPlayingThis = isAwake && activeFrame?.mode === 'play';
    const showSafeArea = safeAreaOn && variant.preset === 'reels-9x16';
    const isPrimaryStrip = device === 'desktop' || !showDesktop;
    const headScaleStyle =
      w <= 500
        ? ({ '--strip-head-scale': 'min(var(--label-scale, 1), 1.8)' } as React.CSSProperties)
        : undefined;

    return (
      <div className="cd-strip-col" style={{ width: w, ...headScaleStyle }} key={device}>
        <header className="cd-col-head" onPointerDown={(e) => onStartCardDrag(e, variant)}>
          {isPrimaryStrip ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'calc(8px * var(--strip-head-scale, var(--label-scale, 1)))',
                minWidth: 0,
                maxWidth: Math.max(220, w - 90),
              }}
            >
              {isRenaming ? (
                <div
                  className="cd-artboard-title-row"
                  style={{ maxWidth: Math.max(200, w - 100), overflow: 'visible' }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                >
                  <span style={{ fontWeight: 700, color: '#ededef' }}>{variant.id}</span>
                  <input
                    ref={renameInputRef}
                    type="text"
                    className="cd-title-rename-input"
                    style={{ maxWidth: Math.max(140, w - 160) }}
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const trimmed = titleDraft.trim();
                        setIsRenaming(false);
                        if (trimmed && trimmed !== variant.title) {
                          onRenameVariant(variant.id, trimmed);
                        } else {
                          setTitleDraft(variant.title);
                        }
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        cancelRenameRef.current = true;
                        setTitleDraft(variant.title);
                        setIsRenaming(false);
                      }
                    }}
                    onBlur={() => {
                      if (cancelRenameRef.current) {
                        cancelRenameRef.current = false;
                        return;
                      }
                      const trimmed = titleDraft.trim();
                      setIsRenaming(false);
                      if (trimmed && trimmed !== variant.title) {
                        onRenameVariant(variant.id, trimmed);
                      } else {
                        setTitleDraft(variant.title);
                      }
                    }}
                  />
                </div>
              ) : (
                <div
                  className="cd-artboard-title-row"
                  style={{
                    minWidth: 0,
                    cursor: 'text',
                    fontSize: 'calc(13px * var(--strip-head-scale, var(--label-scale, 1)))',
                  }}
                  title="Двойной клик — переименовать карточку (Enter — сохранить, Esc — отмена)"
                  onDoubleClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    cancelRenameRef.current = false;
                    setTitleDraft(variant.title);
                    setIsRenaming(true);
                  }}
                >
                  <span style={{ fontWeight: 700, color: '#ededef', flexShrink: 0 }}>
                    {variant.id}
                  </span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {variant.title}
                  </span>
                </div>
              )}

              {unpersistedCount > 0 && !isRenaming && (
                <button
                  type="button"
                  className="cd-unpersisted-badge"
                  title={`На доске есть правки (${unpersistedCount}), ещё не перенесённые в файл макета. Нажмите, чтобы открыть инспектор.`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenUnpersistedInspector(variant.id, device);
                  }}
                >
                  <span className="cd-unpersisted-dot" />
                  <span>{unpersistedCount} не в файле</span>
                </button>
              )}
            </div>
          ) : (
            <span />
          )}

          <div className="cd-artboard-head-btns" onPointerDown={(e) => e.stopPropagation()}>
            {variant.preset === 'reels-9x16' && (
              <button
                type="button"
                className={`cd-play-chip ${safeAreaOn ? 'playing' : ''}`}
                onClick={onToggleSafeArea}
                aria-pressed={safeAreaOn}
                title="Safe Area: зоны интерфейса Instagram / TikTok (только на доске, в экспорт не попадает)"
              >
                Safe Area
              </button>
            )}
            <button
              type="button"
              className={`cd-play-chip ${isPlayingThis ? 'playing' : ''}`}
              onClick={() => {
                if (isPlayingThis) {
                  onSleepFrame();
                } else {
                  onWakeAndAct(variant.id, device, 'play');
                }
              }}
              title={
                device === 'mobile'
                  ? 'Запустить Live-режим мобильной версии (390px) прямо на доске'
                  : 'Запустить Live-режим десктопной версии (1440px) прямо на доске'
              }
            >
              <IconPlay size={13} />
            </button>

            {device === 'mobile' ? (
              <button
                type="button"
                className="cd-play-chip"
                onClick={() => onOpenMobileMockupTab(variant)}
                title="Открыть мобильную версию в новой вкладке внутри мокапов смартфонов (iPhone 16 Pro, S25 Ultra, Pixel 9 Pro)"
              >
                <IconPhoneExternal size={14} />
              </button>
            ) : (
              <button
                type="button"
                className="cd-play-chip"
                onClick={() => onOpenVariantInNewTab(variant)}
                title="Открыть десктопную версию в новой вкладке браузера"
              >
                <IconExternal size={13} />
              </button>
            )}

            {renderMoreMenu(device)}
          </div>
        </header>

        <div
          className={`cd-strip-frame ${isAwake ? 'awake' : ''} ${
            isAwake && activeFrame?.mode === 'play' ? 'play-mode' : ''
          }`}
          style={{ width: w, height: h }}
          onPointerDown={(e) => {
            if (activeTool !== 'hand') e.stopPropagation();
          }}
        >
        <div className="cd-strip-clip">
          {isAwake ? (
            <iframe
              ref={activeIframeRef}
              className="cd-strip-iframe"
              src={renderUrl}
              width={w}
              height={h}
              style={{ pointerEvents: activeTool === 'hand' ? 'none' : 'auto' }}
              title={`${variant.id} ${device}`}
            />
          ) : (
            <div
              style={{
                width: '100%',
                height: '100%',
                cursor: activeTool === 'hand' ? 'grab' : activeTool === 'comment' ? 'crosshair' : 'pointer',
              }}
              onClick={handleSleepingClick}
            >
              {previewSrc ? (
                <img
                  className="cd-strip-img"
                  src={previewSrc}
                  width={w}
                  height={h}
                  alt={`${variant.title} (${device})`}
                  decoding="async"
                  draggable={false}
                />
              ) : (
                <div className="cd-strip-skeleton">
                  <div>Снимаю макет {w} px…</div>
                </div>
              )}
            </div>
          )}
        </div>

        <span className="cd-strip-subtag">{spec.label}</span>

        {/* SAFE AREA (Reels 9:16) — board DOM only, outside the iframe: never exported */}
        {showSafeArea && (
          <div className="cd-safe-area" aria-hidden="true">
            <div className="cd-safe-band top" style={{ height: `${(250 / 1920) * 100}%` }} />
            <div className="cd-safe-band bottom" style={{ height: `${(420 / 1920) * 100}%` }} />
            <div
              className="cd-safe-band left"
              style={{ top: `${(250 / 1920) * 100}%`, bottom: `${(420 / 1920) * 100}%`, width: `${(60 / 1080) * 100}%` }}
            />
            <div
              className="cd-safe-band right"
              style={{ top: `${(250 / 1920) * 100}%`, bottom: `${(420 / 1920) * 100}%`, width: `${(160 / 1080) * 100}%` }}
            />
            <div
              className="cd-safe-frame"
              style={{
                top: `${(250 / 1920) * 100}%`,
                bottom: `${(420 / 1920) * 100}%`,
                left: `${(60 / 1080) * 100}%`,
                right: `${(160 / 1080) * 100}%`,
              }}
            >
              <span className="cd-safe-label">Safe Area</span>
            </div>
          </div>
        )}

        {/* NUMBERED COMMENT PINS */}
        <div className="cd-pins-layer">
          {framePins.map((pin) => {
            const flipLeft = pin.xPct > 65;
            const isEditing = editingPinId === pin.id;
            const scrollDelta = isAwake ? pin.scrollY - activeScrollY : 0;
            const liveY = (pin.yPct / 100) * h + scrollDelta;
            if (isAwake && !isEditing && (liveY < -8 || liveY > h + 8)) {
              return null;
            }
            const topStyle = isAwake ? `calc(${pin.yPct}% + ${scrollDelta}px)` : `${pin.yPct}%`;

            return (
              <React.Fragment key={pin.id}>
                <button
                  type="button"
                  className={`cd-pin-badge ${pin.resolved ? 'resolved' : ''}`}
                  style={{ left: `${pin.xPct}%`, top: topStyle }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenEditPin(pin);
                  }}
                  title={
                    pin.resolved
                      ? `#${pin.number} ✓ решено${pin.resolution ? `: ${pin.resolution}` : ''}\n${pin.comment}`
                      : `#${pin.number}: ${pin.comment}`
                  }
                >
                  {pin.number}
                </button>

                {isEditing && (
                  <div
                    className="cd-pin-popover"
                    style={{
                      left: `${pin.xPct}%`,
                      top: topStyle,
                      transform: flipLeft
                        ? 'translate(calc(-100% - 14px), -50%) scale(var(--inv-scale, 1))'
                        : 'translate(14px, -50%) scale(var(--inv-scale, 1))',
                      transformOrigin: flipLeft ? '100% 50%' : '0 50%',
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                      <span>
                        Пин #{pin.number} · {w}px
                      </span>
                      <button type="button" className="cd-btn ghost" style={{ padding: '2px 5px' }} onClick={onCloseEditPin}>
                        <IconClose size={12} />
                      </button>
                    </div>
                    <div style={{ fontSize: 11, color: '#9898a0' }}>
                      {pin.tagName} {pin.textSnippet ? `· «${pin.textSnippet}»` : ''}
                    </div>
                    {pin.resolved && (
                      <div className="cd-pin-resolution">
                        ✓ {pin.resolution || 'Решено'}
                      </div>
                    )}
                    <textarea
                      className="cd-prop-input"
                      style={{ minHeight: 60, resize: 'vertical' }}
                      value={editingText}
                      onChange={(e) => onEditTextChange(e.target.value)}
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          onSaveEditPin(pin.id);
                        } else if (e.key === 'Escape') {
                          onCloseEditPin();
                        }
                      }}
                    />
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 5 }}>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          type="button"
                          className="cd-btn"
                          style={{ padding: '4px 8px', fontSize: 11 }}
                          onClick={() => onToggleResolvePin(pin)}
                        >
                          {pin.resolved ? 'Вернуть' : '✓ Решено'}
                        </button>
                        <button
                          type="button"
                          className="cd-btn ghost"
                          style={{ padding: '4px 8px', fontSize: 11, color: '#fca5a5' }}
                          onClick={() => onDeletePin(pin.id)}
                        >
                          Удалить
                        </button>
                      </div>
                      <button
                        type="button"
                        className="cd-btn primary"
                        style={{ padding: '4px 10px', fontSize: 11 }}
                        onClick={() => onSaveEditPin(pin.id)}
                      >
                        Сохранить
                      </button>
                    </div>
                  </div>
                )}
              </React.Fragment>
            );
          })}

          {frameDraft && (
            <>
              <div
                className="cd-pin-badge draft"
                style={{ left: `${frameDraft.xPct}%`, top: `${frameDraft.yPct}%` }}
              >
                {nextPinNumber}
              </div>
              <div
                className="cd-pin-popover"
                style={{
                  left: `${frameDraft.xPct}%`,
                  top: `${frameDraft.yPct}%`,
                  transform:
                    frameDraft.xPct > 65
                      ? 'translate(calc(-100% - 14px), -50%) scale(var(--inv-scale, 1))'
                      : 'translate(14px, -50%) scale(var(--inv-scale, 1))',
                  transformOrigin: frameDraft.xPct > 65 ? '100% 50%' : '0 50%',
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                  <span>
                    Новый пин #{nextPinNumber} · {w}px
                  </span>
                  <button type="button" className="cd-btn ghost" style={{ padding: '2px 5px' }} onClick={onCancelDraftPin}>
                    <IconClose size={12} />
                  </button>
                </div>
                <div style={{ fontSize: 11, color: '#9898a0' }}>
                  {frameDraft.tagName} {frameDraft.textSnippet ? `· «${frameDraft.textSnippet}»` : ''}
                </div>
                <textarea
                  className="cd-prop-input"
                  style={{ minHeight: 60, resize: 'vertical' }}
                  value={draftText}
                  onChange={(e) => onDraftTextChange(e.target.value)}
                  placeholder="Напишите, что поправить в этом блоке…"
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      onSaveDraftPin();
                    } else if (e.key === 'Escape') {
                      onCancelDraftPin();
                    }
                  }}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                  <button
                    type="button"
                    className="cd-btn ghost"
                    style={{ padding: '4px 8px', fontSize: 11 }}
                    onClick={onCancelDraftPin}
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    className="cd-btn primary"
                    style={{ padding: '4px 10px', fontSize: 11 }}
                    onClick={onSaveDraftPin}
                  >
                    Поставить пин ↵
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
      </div>
    );
  };

  return (
    <section
      className={`cd-artboard-group ${isVariantAwake ? 'is-awake' : ''}`}
      style={{ left: variant.x, top: variant.y }}
    >
      <div className="cd-strips-pair">
        {showDesktop && renderStrip('desktop')}
        {showMobile && renderStrip('mobile')}
      </div>
    </section>
  );
};
