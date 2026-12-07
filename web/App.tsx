import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  clampCustomSize,
  getPresetFrameSpec,
  type ArtifactPreset,
  type BoardAppPayload,
  type BoardManifest,
  type CommentPin,
  type DeviceKind,
  type LibraryProjectInfo,
  type ReferenceEntry,
  type RootTokenItem,
  type SelectedElementPayload,
  type StickyEntry,
  type ToolMode,
  type VariantEntry,
} from '../server/types';
import { BoardBridge, buildAgentPrompt, copyTextToClipboard } from './api';
import {
  ArtboardPairCard,
  type ActiveFrameState,
  type DraftPinState,
} from './ArtboardPairCard';
import { BottomDock } from './BottomDock';
import {
  IconChevronDown,
  IconClose,
  IconDownload,
  IconExternal,
  IconGuides,
  IconPhoneExternal,
  IconPlay,
  IconSliders,
} from './icons';
import { InspectorPanel, type InspectorTab } from './InspectorPanel';
import { PagesMenu } from './PagesMenu';
import { ReferenceCard, StickyCard } from './ReferenceCard';

const bridge = new BoardBridge();

const PRESET_OPTIONS: Array<{ id: ArtifactPreset; title: string; sub: string }> = [
  { id: 'site', title: 'Сайт / Лендинг', sub: '1440 + 390 px' },
  { id: 'slide-16x9', title: 'Слайд / Обложка', sub: '1600 × 900 (16:9)' },
  { id: 'social-4x5', title: 'Пост / Карусель', sub: '1080 × 1350 (4:5)' },
  { id: 'reels-9x16', title: 'Reels / Stories', sub: '1080 × 1920 (9:16)' },
  { id: 'component', title: 'UI-блок / Юнит', sub: '800 × 600 px' },
  { id: 'mobile-app', title: 'Mobile App', sub: '390 × 844 px' },
  { id: 'youtube-16x9', title: 'YouTube', sub: '1280 × 720 (16:9)' },
  { id: 'custom', title: 'Свой размер', sub: 'W × H, 240–3840 px' },
];

const CUSTOM_SIZE_QUICK: Array<[number, number]> = [
  [1080, 1080],
  [1280, 720],
];

export const App: React.FC = () => {
  const [manifest, setManifest] = useState<BoardManifest | null>(null);
  const [libraryProjects, setLibraryProjects] = useState<LibraryProjectInfo[]>([]);
  const [serverOrigin, setServerOrigin] = useState<string>('');
  const [activeTool, setActiveTool] = useState<ToolMode>('select');
  const [spaceHeld, setSpaceHeld] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<'canvas' | 'focus'>('canvas');
  const [focusedIndex, setFocusedIndex] = useState<number>(0);

  const [activeFrame, setActiveFrame] = useState<ActiveFrameState | null>(null);
  const [activeScrollY, setActiveScrollY] = useState<number>(0);
  const [selectedElement, setSelectedElement] = useState<SelectedElementPayload | null>(null);
  const [rootTokens, setRootTokens] = useState<RootTokenItem[]>([]);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('properties');

  const [draftPin, setDraftPin] = useState<DraftPinState | null>(null);
  const [draftText, setDraftText] = useState<string>('');
  const [editingPinId, setEditingPinId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState<string>('');

  const [zoomPercent, setZoomPercent] = useState<number>(24);
  const [zoomMenuOpen, setZoomMenuOpen] = useState<boolean>(false);
  const [exportMenuOpen, setExportMenuOpen] = useState<boolean>(false);
  const [wheelMode, setWheelMode] = useState<'pan' | 'zoom'>('pan');
  const wheelModeRef = useRef<'pan' | 'zoom'>('pan');
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const [toast, setToast] = useState<string | null>(null);

  // Modals
  const [showAddVariant, setShowAddVariant] = useState<boolean>(false);
  const [newVarId, setNewVarId] = useState<string>('');
  const [newVarTitle, setNewVarTitle] = useState<string>('');
  const [newVarPreset, setNewVarPreset] = useState<ArtifactPreset>('site');
  const [newVarW, setNewVarW] = useState<string>('1080');
  const [newVarH, setNewVarH] = useState<string>('1080');
  const [newVarUrl, setNewVarUrl] = useState<string>('');

  const [showNewProject, setShowNewProject] = useState<boolean>(false);
  const [newProjTitle, setNewProjTitle] = useState<string>('');
  const [newProjNiche, setNewProjNiche] = useState<string>('');
  const [newProjPreset, setNewProjPreset] = useState<ArtifactPreset>('site');
  const [newProjW, setNewProjW] = useState<string>('1080');
  const [newProjH, setNewProjH] = useState<string>('1080');
  // Safe Area guides on Reels 9:16 — board DOM only (never exported, never in undo)
  const [safeAreaOn, setSafeAreaOn] = useState<boolean>(false);

  const [showAddRef, setShowAddRef] = useState<boolean>(false);
  const [newRefTitle, setNewRefTitle] = useState<string>('');
  const [newRefNotes, setNewRefNotes] = useState<string>('');
  const [newRefSource, setNewRefSource] = useState<string>('');
  const [newRefDataUrl, setNewRefDataUrl] = useState<string>('');

  const [failedSnapshots, setFailedSnapshots] = useState<Record<string, boolean>>({});

  // v2.5: selected reference / sticky on the canvas + picture lightbox
  const [selectedCanvasItem, setSelectedCanvasItem] = useState<{
    kind: 'reference' | 'sticky';
    id: string;
  } | null>(null);
  const [lightbox, setLightbox] = useState<{ src: string; title: string } | null>(null);

  // v2.6: ⌘V / drop of a picture goes to the selected image (Properties) instead of a new reference
  const replaceImageRef = useRef<((dataUrl: string) => boolean) | null>(null);

  // v2.4: 8px grid, tweak ↔ element links, keyboard nudge
  const [gridOn, setGridOn] = useState<boolean>(false);
  const [frameReadyTick, setFrameReadyTick] = useState<number>(0);
  const [tweakCounts, setTweakCounts] = useState<Record<string, number>>({});
  const [tweakHoverNames, setTweakHoverNames] = useState<string[]>([]);
  const [tweakSelectionNames, setTweakSelectionNames] = useState<string[]>([]);
  const pendingNudgeRef = useRef<{
    variantId: string;
    device: DeviceKind;
    selector: string;
    cid?: string;
    tagName: string;
    value: string;
  } | null>(null);
  const nudgeTimerRef = useRef<number | null>(null);
  const nudgeFlushRef = useRef<Promise<void>>(Promise.resolve());

  // Refs for 120 FPS direct GPU camera transforms
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<HTMLDivElement | null>(null);
  const activeIframeRef = useRef<HTMLIFrameElement | null>(null);
  const pendingWakeClickRef = useRef<{
    variantId: string;
    device: DeviceKind;
    mode: ToolMode;
    xPct: number;
    yPct: number;
  } | null>(null);

  const camRef = useRef<{ panX: number; panY: number; scale: number }>({
    panX: 60,
    panY: 80,
    scale: 0.24,
  });
  const rafPendingRef = useRef<boolean>(false);
  const saveCamTimerRef = useRef<number | null>(null);
  const zoomReadoutTimerRef = useRef<number | null>(null);

  const effectiveTool: ToolMode = spaceHeld ? 'hand' : activeTool;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 3200);
  }, []);

  const applyCameraTransform = useCallback((persist = true) => {
    if (!rafPendingRef.current) {
      rafPendingRef.current = true;
      window.requestAnimationFrame(() => {
        rafPendingRef.current = false;
        const el = worldRef.current;
        if (!el) return;
        const { panX, panY, scale } = camRef.current;
        el.style.transform = `translate3d(${panX.toFixed(1)}px, ${panY.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
        const inv = 1 / Math.max(0.05, scale);
        el.style.setProperty('--inv-scale', inv.toFixed(3));
        // Cap header title scale so titles remain legible at 6% zoom without becoming gigantic
        el.style.setProperty('--label-scale', Math.min(7.5, Math.max(1, inv * 0.85)).toFixed(3));
      });
    }

    if (zoomReadoutTimerRef.current) window.clearTimeout(zoomReadoutTimerRef.current);
    zoomReadoutTimerRef.current = window.setTimeout(() => {
      setZoomPercent(Math.max(1, Math.round(camRef.current.scale * 100)));
    }, 50);

    if (persist) {
      if (saveCamTimerRef.current) window.clearTimeout(saveCamTimerRef.current);
      saveCamTimerRef.current = window.setTimeout(() => {
        const { panX, panY, scale } = camRef.current;
        void bridge.rpc('save_viewport', { panX, panY, scale }).catch(() => undefined);
      }, 450);
    }
  }, []);

  const pageVariants = useMemo(
    () => (manifest ? manifest.variants.filter((v) => v.pageId === manifest.activePageId) : []),
    [manifest]
  );

  const visibleVariants = useMemo(() => {
    if (viewMode === 'focus' && pageVariants.length > 0) {
      const clamped = Math.min(pageVariants.length - 1, Math.max(0, focusedIndex));
      return [pageVariants[clamped]];
    }
    return pageVariants;
  }, [viewMode, pageVariants, focusedIndex]);

  const pageReferences = useMemo(
    () =>
      manifest && viewMode === 'canvas'
        ? manifest.references.filter((r) => r.pageId === manifest.activePageId)
        : [],
    [manifest, viewMode]
  );

  const pageStickies = useMemo(
    () =>
      manifest && viewMode === 'canvas'
        ? manifest.stickies.filter((s) => s.pageId === manifest.activePageId)
        : [],
    [manifest, viewMode]
  );

  const focusOnVariant = useCallback(
    (v: VariantEntry) => {
      const vp = viewportRef.current;
      if (!vp) return;
      const rect = vp.getBoundingClientRect();
      const dSpec = getPresetFrameSpec(v.preset, 'desktop', v);
      const isSingle = Boolean(v.preset && v.preset !== 'site');
      const pairW = isSingle
        ? dSpec.width
        : v.devices === 'both'
          ? 1860
          : v.devices === 'mobile'
            ? 400
            : dSpec.width;
      const topFoldH = Math.max(640, dSpec.height + 60);
      const pad = rect.width < 560 ? 20 : 64;
      const scale = Math.min(
        0.75,
        Math.max(0.06, Math.min((rect.width - pad * 2) / pairW, (rect.height - pad * 2) / topFoldH))
      );
      camRef.current = {
        scale,
        panX: (rect.width - pairW * scale) / 2 - v.x * scale,
        panY: Math.max(58, (rect.height - topFoldH * scale) / 2) - v.y * scale,
      };
      applyCameraTransform(true);
    },
    [applyCameraTransform]
  );

  const fitAllOnPage = useCallback(
    (m?: BoardManifest | null) => {
      const target = m || manifest;
      const vp = viewportRef.current;
      if (!target || !vp) return;

      const vars = target.variants.filter((v) => v.pageId === target.activePageId);
      const refs = target.references.filter((r) => r.pageId === target.activePageId);
      if (vars.length === 0 && refs.length === 0) return;

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      vars.forEach((v) => {
        const dSpec = getPresetFrameSpec(v.preset, 'desktop', v);
        const isSingle = Boolean(v.preset && v.preset !== 'site');
        const w = isSingle
          ? dSpec.width
          : v.devices === 'both'
            ? 1860
            : v.devices === 'mobile'
              ? 400
              : dSpec.width;
        const h = dSpec.height;
        minX = Math.min(minX, v.x);
        minY = Math.min(minY, v.y - 48);
        maxX = Math.max(maxX, v.x + w);
        maxY = Math.max(maxY, v.y + h);
      });

      refs.forEach((r) => {
        minX = Math.min(minX, r.x);
        minY = Math.min(minY, r.y);
        maxX = Math.max(maxX, r.x + (r.width || 440));
        maxY = Math.max(maxY, r.y + 360);
      });

      const rect = vp.getBoundingClientRect();
      const boxW = Math.max(600, maxX - minX);
      const boxH = Math.max(600, maxY - minY);
      const padX = rect.width < 560 ? 18 : 64;
      const padTop = 64;
      const padBottom = 72;
      const availW = Math.max(120, rect.width - padX * 2);
      const availH = Math.max(120, rect.height - padTop - padBottom);
      const scale = Math.min(0.7, Math.max(0.04, Math.min(availW / boxW, availH / boxH)));

      camRef.current = {
        scale,
        panX: (rect.width - boxW * scale) / 2 - minX * scale,
        panY: padTop + (availH - boxH * scale) / 2 - minY * scale,
      };
      applyCameraTransform(true);
    },
    [applyCameraTransform, manifest]
  );

  // Boot bridge
  useEffect(() => {
    bridge.onPayloadUpdate = (payload: BoardAppPayload) => {
      setServerOrigin(payload.serverOrigin);
      setManifest(payload.manifest);
      if (payload.libraryProjects) setLibraryProjects(payload.libraryProjects);
    };

    void bridge
      .init()
      .then((payload) => {
        setServerOrigin(payload.serverOrigin);
        setManifest(payload.manifest);
        if (payload.libraryProjects) setLibraryProjects(payload.libraryProjects);
        if (payload.manifest.wheelMode) {
          setWheelMode(payload.manifest.wheelMode);
          wheelModeRef.current = payload.manifest.wheelMode;
        }
        if (payload.manifest.viewport) {
          camRef.current = { ...payload.manifest.viewport };
          setZoomPercent(Math.max(1, Math.round(payload.manifest.viewport.scale * 100)));
        }
        window.requestAnimationFrame(() => applyCameraTransform(false));
      })
      .catch((err) => showToast(`Ошибка подключения: ${String(err)}`));
  }, [applyCameraTransform, showToast]);

  // Keep upstream server alive while a card is actively awake (Play/Select/Text/Comment) on a visible board
  useEffect(() => {
    if (!activeFrame?.variantId || !manifest?.projectDir || !serverOrigin) return;
    const sendHeartbeat = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void fetch(`${serverOrigin}/__db/api/play-heartbeat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectDir: manifest.projectDir,
          variantId: activeFrame.variantId,
        }),
      }).catch(() => {});
    };
    sendHeartbeat();
    const timer = window.setInterval(sendHeartbeat, 60_000);
    return () => window.clearInterval(timer);
  }, [activeFrame?.variantId, manifest?.projectDir, serverOrigin]);

  // Commit a burst of arrow-key nudges as ONE style edit (= one ⌘Z step)
  const flushNudge = useCallback((): Promise<void> => {
    if (nudgeTimerRef.current) {
      window.clearTimeout(nudgeTimerRef.current);
      nudgeTimerRef.current = null;
    }
    const pending = pendingNudgeRef.current;
    pendingNudgeRef.current = null;
    if (!pending) return nudgeFlushRef.current;
    nudgeFlushRef.current = nudgeFlushRef.current
      .then(() =>
        bridge.rpc<BoardAppPayload>('apply_element_style', {
          variantId: pending.variantId,
          device: pending.device,
          selector: pending.selector,
          cid: pending.cid,
          tagName: pending.tagName,
          prop: 'translate',
          value: pending.value === '0px 0px' ? '' : pending.value,
        })
      )
      .then((res) => {
        if (res?.manifest) setManifest(res.manifest);
      })
      .catch(() => undefined);
    return nudgeFlushRef.current;
  }, []);

  const queueNudge = useCallback(
    (n: {
      variantId: string;
      device: DeviceKind;
      selector: string;
      cid?: string;
      tagName: string;
      value: string;
    }) => {
      const prev = pendingNudgeRef.current;
      if (prev && (prev.selector !== n.selector || prev.variantId !== n.variantId || prev.device !== n.device)) {
        void flushNudge();
      }
      pendingNudgeRef.current = n;
      if (nudgeTimerRef.current) window.clearTimeout(nudgeTimerRef.current);
      nudgeTimerRef.current = window.setTimeout(() => {
        void flushNudge();
      }, 400);
    },
    [flushNudge]
  );

  // Mouse drag of an element: commit right away as one undo step, superseding a pending nudge burst
  const commitNudgeNow = useCallback(
    (n: {
      variantId: string;
      device: DeviceKind;
      selector: string;
      cid?: string;
      tagName: string;
      value: string;
    }) => {
      const prev = pendingNudgeRef.current;
      if (prev && (prev.selector !== n.selector || prev.variantId !== n.variantId || prev.device !== n.device)) {
        void flushNudge();
      }
      pendingNudgeRef.current = n;
      void flushNudge();
    },
    [flushNudge]
  );

  const runUndoRedo = useCallback(
    (kind: 'undo' | 'redo') => {
      const vid = activeFrame?.variantId || selectedElement?.variantId || pageVariants[0]?.id;
      void flushNudge()
        .then(() =>
          bridge.rpc<
            BoardAppPayload & {
              undoneLabel?: string | null;
              undoneKind?: string;
              undoneVariantId?: string | null;
            }
          >(kind === 'redo' ? 'redo_board' : 'undo_board', { variantId: vid })
        )
        .then((res) => {
          if (res?.manifest) setManifest(res.manifest);
          if (res?.undoneLabel) {
            if (
              activeIframeRef.current &&
              (res.undoneKind === 'html' ||
                (res.undoneVariantId && res.undoneVariantId === activeFrame?.variantId))
            ) {
              activeIframeRef.current.contentWindow?.location.reload();
            }
            showToast(
              kind === 'redo' ? `↷ Повторено: ${res.undoneLabel}` : `↶ Отменено: ${res.undoneLabel}`
            );
          } else {
            showToast(kind === 'redo' ? 'Нечего повторять' : 'Нечего отменять');
          }
        });
    },
    [activeFrame?.variantId, selectedElement?.variantId, pageVariants, showToast, flushNudge]
  );

  const triggerBoardUndo = useCallback(() => runUndoRedo('undo'), [runUndoRedo]);
  const triggerBoardRedo = useCallback(() => runUndoRedo('redo'), [runUndoRedo]);

  const gridOnRef = useRef<boolean>(false);
  const toggleGrid = useCallback(() => {
    const next = !gridOnRef.current;
    gridOnRef.current = next;
    setGridOn(next);
    showToast(next ? 'Сетка 8px включена (Shift+G — скрыть)' : 'Сетка 8px скрыта');
  }, [showToast]);

  // Keyboard shortcuts: V (Select), H (Hand), T (Text), C (Comment), F (Frame), Space (Temporary Hand), Cmd+Z (Undo)
  useEffect(() => {
    const isTyping = () => {
      const el = document.activeElement;
      return (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement ||
        (el instanceof HTMLElement && el.isContentEditable)
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping()) return;
      const isZ = e.code === 'KeyZ' || e.key.toLowerCase() === 'z';
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && isZ) {
        e.preventDefault();
        triggerBoardUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && isZ) {
        e.preventDefault();
        triggerBoardRedo();
        return;
      }
      if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && (e.code === 'KeyG' || e.key.toLowerCase() === 'g')) {
        e.preventDefault();
        toggleGrid();
        return;
      }
      if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown')
      ) {
        if (selectedElement && activeFrame && activeFrame.mode === 'select' && activeIframeRef.current) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          activeIframeRef.current.contentWindow?.postMessage(
            {
              target: 'design-board-frame',
              type: 'nudge',
              dx: e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0,
              dy: e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0,
            },
            '*'
          );
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === '1') {
        e.preventDefault();
        fitAllOnPage();
        return;
      }
      // Figma: Shift+1 — fit all, ⌘0 — 100%
      if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && (e.code === 'Digit1' || e.key === '!')) {
        e.preventDefault();
        fitAllOnPage();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && (e.code === 'Digit0' || e.key === '0')) {
        e.preventDefault();
        handleSetExactZoom(1.0);
        return;
      }
      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        !e.metaKey &&
        !e.ctrlKey &&
        selectedCanvasItem &&
        !editingPinId &&
        !draftPin
      ) {
        e.preventDefault();
        const item = selectedCanvasItem;
        setSelectedCanvasItem(null);
        void bridge
          .rpc<BoardAppPayload>(
            item.kind === 'reference' ? 'delete_reference' : 'delete_sticky',
            item.kind === 'reference' ? { referenceId: item.id } : { stickyId: item.id }
          )
          .then((res) => {
            if (res?.manifest) setManifest(res.manifest);
            showToast(item.kind === 'reference' ? 'Референс удалён (⌘Z — вернуть)' : 'Заметка удалена (⌘Z — вернуть)');
          });
        return;
      }
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setSpaceHeld(true);
        return;
      }
      const k = e.key.toLowerCase();
      if (k === 'v') handleSelectTool('select');
      else if (k === 'h') handleSelectTool('hand');
      else if (k === 't') handleSelectTool('text');
      else if (k === 'c') handleSelectTool('comment');
      else if (k === 'n') {
        const vp = viewportRef.current?.getBoundingClientRect();
        const cx = vp ? (vp.width / 2 - camRef.current.panX) / camRef.current.scale : 200;
        const cy = vp ? (vp.height / 2 - camRef.current.panY) / camRef.current.scale : 200;
        void bridge
          .rpc<BoardAppPayload>('upsert_sticky', {
            text: '',
            x: Math.round(cx - 130),
            y: Math.round(cy - 75),
          })
          .then((res) => res?.manifest && setManifest(res.manifest));
      } else if (e.key === 'Escape') {
        setDraftPin(null);
        setEditingPinId(null);
        setZoomMenuOpen(false);
        setExportMenuOpen(false);
        setLightbox(null);
        setSelectedCanvasItem(null);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceHeld(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  });

  const zoomAroundViewportPoint = useCallback(
    (cursorX: number, cursorY: number, zoomFactor: number, persist = true) => {
      const prevScale = camRef.current.scale;
      const nextScale = Math.min(2.0, Math.max(0.04, prevScale * zoomFactor));
      const worldX = (cursorX - camRef.current.panX) / prevScale;
      const worldY = (cursorY - camRef.current.panY) / prevScale;
      camRef.current = {
        scale: nextScale,
        panX: cursorX - worldX * nextScale,
        panY: cursorY - worldY * nextScale,
      };
      applyCameraTransform(persist);
    },
    [applyCameraTransform]
  );

  // Mac trackpad pinch (Chromium ctrl+wheel + Safari GestureEvents) & two-finger pan/zoom
  useEffect(() => {
    let inSafariGesture = false;
    let lastGestureScale = 1;

    const onWheel = (e: WheelEvent) => {
      if (
        e.target instanceof HTMLElement &&
        (e.target.closest('.cd-inspector') ||
          e.target.closest('.cd-pin-popover') ||
          e.target.closest('.cd-modal') ||
          e.target.closest('.cd-dropdown-menu') ||
          e.target.closest('.cd-lightbox'))
      ) {
        return;
      }
      const vp = viewportRef.current;
      if (!vp) return;

      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        if (inSafariGesture) return;
        const rect = vp.getBoundingClientRect();
        const cursorX = e.clientX - rect.left;
        const cursorY = e.clientY - rect.top;
        const isTrackpadPinch =
          e.ctrlKey && !e.metaKey && e.deltaMode === 0 && Math.abs(e.deltaY) < 40;
        const zoomFactor = isTrackpadPinch
          ? Math.exp(-e.deltaY * 0.022)
          : Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.0065);
        zoomAroundViewportPoint(cursorX, cursorY, zoomFactor, true);
        return;
      }

      if (vp.contains(e.target as Node)) {
        e.preventDefault();
        if (inSafariGesture) return;
        const rect = vp.getBoundingClientRect();
        const cursorX = e.clientX - rect.left;
        const cursorY = e.clientY - rect.top;

        if (wheelModeRef.current === 'zoom') {
          const clamped = Math.max(-80, Math.min(80, e.deltaY));
          zoomAroundViewportPoint(cursorX, cursorY, Math.exp(-clamped * 0.0045), true);
        } else {
          camRef.current = {
            ...camRef.current,
            panX: camRef.current.panX - e.deltaX,
            panY: camRef.current.panY - e.deltaY,
          };
          applyCameraTransform(true);
        }
      }
    };

    type WebKitGestureEvent = UIEvent & { scale: number; clientX: number; clientY: number };

    const onGestureStart = (ev: Event) => {
      ev.preventDefault();
      inSafariGesture = true;
      lastGestureScale = (ev as WebKitGestureEvent).scale || 1;
    };
    const onGestureChange = (ev: Event) => {
      ev.preventDefault();
      const vp = viewportRef.current;
      if (!vp) return;
      const ge = ev as WebKitGestureEvent;
      const cur = ge.scale || 1;
      const ratio = cur / Math.max(0.01, lastGestureScale);
      lastGestureScale = cur;
      const rect = vp.getBoundingClientRect();
      zoomAroundViewportPoint(ge.clientX - rect.left, ge.clientY - rect.top, ratio, false);
    };
    const onGestureEnd = (ev: Event) => {
      ev.preventDefault();
      inSafariGesture = false;
      applyCameraTransform(true);
    };

    window.addEventListener('wheel', onWheel, { passive: false, capture: true });
    window.addEventListener('gesturestart', onGestureStart, { passive: false });
    window.addEventListener('gesturechange', onGestureChange, { passive: false });
    window.addEventListener('gestureend', onGestureEnd, { passive: false });
    return () => {
      window.removeEventListener('wheel', onWheel, { capture: true } as EventListenerOptions);
      window.removeEventListener('gesturestart', onGestureStart);
      window.removeEventListener('gesturechange', onGestureChange);
      window.removeEventListener('gestureend', onGestureEnd);
    };
  }, [applyCameraTransform, zoomAroundViewportPoint]);

  // Listen to messages from awakened frame & offscreen snapshotter
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const d = e.data;
      if (!d || d.source !== 'design-board-frame') return;

      if (d.type === 'ready') {
        setFrameReadyTick((t) => t + 1);
        setTweakCounts({});
        setTweakHoverNames([]);
        setTweakSelectionNames([]);
        const pending = pendingWakeClickRef.current;
        if (
          pending &&
          pending.variantId === d.variantId &&
          pending.device === d.device
        ) {
          pendingWakeClickRef.current = null;
          const msgType =
            pending.mode === 'text'
              ? 'edit-text-at-point'
              : pending.mode === 'comment'
                ? 'comment-at-point'
                : pending.mode === 'select'
                  ? 'select-at-point'
                  : null;
          if (msgType) {
            window.setTimeout(() => {
              activeIframeRef.current?.contentWindow?.postMessage(
                {
                  target: 'design-board-frame',
                  type: msgType,
                  xPct: pending.xPct,
                  yPct: pending.yPct,
                },
                '*'
              );
            }, 140);
          }
        }
      } else if (d.type === 'element-selected' && d.payload) {
        const sel = d.payload as SelectedElementPayload;
        setSelectedElement(sel);
        if (sel.rootTokens?.length) setRootTokens(sel.rootTokens);
        setTweakSelectionNames(Array.isArray(sel.tweakNames) ? sel.tweakNames : []);
        setInspectorOpen(true);
      } else if (d.type === 'tweak-uses' && d.counts && typeof d.counts === 'object') {
        setTweakCounts(d.counts as Record<string, number>);
      } else if (d.type === 'tweak-hover' && Array.isArray(d.names)) {
        setTweakHoverNames(d.names as string[]);
      } else if (d.type === 'tweak-selection' && Array.isArray(d.names)) {
        setTweakSelectionNames(d.names as string[]);
      } else if (d.type === 'element-nudged' && typeof d.selector === 'string') {
        queueNudge({
          variantId: String(d.variantId),
          device: d.device === 'mobile' ? 'mobile' : 'desktop',
          selector: d.selector,
          cid: typeof d.cid === 'string' ? d.cid : undefined,
          tagName: String(d.tagName || 'div'),
          value: String(d.value || ''),
        });
      } else if (d.type === 'element-dragged' && typeof d.selector === 'string') {
        commitNudgeNow({
          variantId: String(d.variantId),
          device: d.device === 'mobile' ? 'mobile' : 'desktop',
          selector: d.selector,
          cid: typeof d.cid === 'string' ? d.cid : undefined,
          tagName: String(d.tagName || 'div'),
          value: String(d.value || ''),
        });
      } else if (d.type === 'paste-image' && typeof d.dataUrl === 'string' && d.dataUrl) {
        if (!replaceImageRef.current?.(d.dataUrl)) {
          void bridge
            .rpc<BoardAppPayload>('add_reference', {
              title: `Референс ${new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`,
              dataUrl: d.dataUrl,
            })
            .then((res) => {
              if (res?.manifest) setManifest(res.manifest);
              showToast('Референс вставлен на стол');
            });
        }
      } else if (d.type === 'fit-all') {
        fitAllOnPage();
      } else if (d.type === 'zoom-100') {
        const vp = viewportRef.current;
        if (vp) {
          const rect = vp.getBoundingClientRect();
          zoomAroundViewportPoint(rect.width / 2, rect.height / 2, 1 / Math.max(0.04, camRef.current.scale), true);
        }
      } else if (d.type === 'nudge-blocked') {
        showToast(
          d.reason === 'inline'
            ? 'Строчный элемент (display: inline) не сдвигается — выберите родителя или задайте display в Properties'
            : 'Этот элемент сдвинут в %, его не подвинуть стрелками и мышью — поправьте в Properties'
        );
      } else if (d.type === 'board-redo-shortcut') {
        triggerBoardRedo();
      } else if (d.type === 'toggle-grid') {
        toggleGrid();
      } else if (d.type === 'root-tokens' && Array.isArray(d.rootTokens)) {
        setRootTokens(d.rootTokens as RootTokenItem[]);
      } else if (d.type === 'text-edited') {
        void bridge
          .rpc<BoardAppPayload>('apply_element_text', {
            variantId: d.variantId,
            device: d.device,
            selector: d.selector,
            cid: d.cid,
            tagName: d.tagName,
            newText: d.newText,
            newHtml: typeof d.newHtml === 'string' ? d.newHtml : undefined,
          })
          .then((res) => {
            if (res?.manifest) setManifest(res.manifest);
            showToast('Текст обновлён');
          });
      } else if (d.type === 'element-clicked') {
        setEditingPinId(null);
        setDraftText('');
        setDraftPin({
          variantId: String(d.variantId),
          device: d.device === 'mobile' ? 'mobile' : 'desktop',
          selector: String(d.selector || 'body'),
          cid: typeof d.cid === 'string' ? d.cid : undefined,
          tagName: String(d.tagName || 'div'),
          textSnippet: String(d.textSnippet || ''),
          xPct: Number(d.xPct) || 50,
          yPct: Number(d.yPct) || 50,
          scrollY: Number(d.scrollY) || 0,
          rectPx: d.rectPx || { x: 0, y: 0, w: 0, h: 0 },
        });
      } else if (d.type === 'frame-scroll') {
        setActiveScrollY(Number(d.scrollY) || 0);
      } else if (d.type === 'page-height') {
        const h = Math.round(Number(d.pageHeight) || 900);
        setManifest((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            variants: prev.variants.map((v) => {
              if (v.id !== d.variantId) return v;
              return d.device === 'mobile'
                ? { ...v, mobileHeight: Math.max(844, h) }
                : { ...v, desktopHeight: Math.max(900, h) };
            }),
          };
        });
      } else if (d.type === 'frame-pinch-zoom') {
        const vp = viewportRef.current;
        const ifr = activeIframeRef.current;
        if (vp && ifr) {
          const vpRect = vp.getBoundingClientRect();
          const ifrRect = ifr.getBoundingClientRect();
          const scaleRatio = ifrRect.width / Math.max(1, ifr.width ? Number(ifr.width) : 1440);
          const cursorX = ifrRect.left - vpRect.left + Number(d.clientX || 0) * scaleRatio;
          const cursorY = ifrRect.top - vpRect.top + Number(d.clientY || 0) * scaleRatio;
          zoomAroundViewportPoint(cursorX, cursorY, Number(d.zoomFactor) || 1, true);
        }
      } else if (d.type === 'board-undo-shortcut') {
        triggerBoardUndo();
      } else if (d.type === 'snapshot-saved') {
        void bridge.rpc<BoardAppPayload>('get_state').then((p) => {
          if (p?.manifest) setManifest(p.manifest);
        });
      } else if (d.type === 'snapshot-failed') {
        setFailedSnapshots((prev) => ({ ...prev, [`${d.variantId}:${d.device}`]: true }));
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [
    showToast,
    triggerBoardUndo,
    triggerBoardRedo,
    toggleGrid,
    queueNudge,
    commitNudgeNow,
    fitAllOnPage,
    zoomAroundViewportPoint,
  ]);

  // Tweaks ↔ elements: ask the awake frame which elements each :root variable touches
  const tweakNamesKey = useMemo(() => {
    const list =
      selectedElement && selectedElement.rootTokens.length > 0
        ? selectedElement.rootTokens
        : rootTokens;
    return list.map((t) => t.name).join('|');
  }, [selectedElement, rootTokens]);

  useEffect(() => {
    const win = activeIframeRef.current?.contentWindow;
    if (!win) return;
    const active = inspectorOpen && inspectorTab === 'tweaks' && activeFrame?.mode !== 'play';
    const names = active && tweakNamesKey ? tweakNamesKey.split('|') : [];
    win.postMessage({ target: 'design-board-frame', type: 'tweak-scan', names }, '*');
    if (!active) {
      win.postMessage({ target: 'design-board-frame', type: 'tweak-show', name: null }, '*');
      setTweakHoverNames([]);
    }
  }, [
    inspectorOpen,
    inspectorTab,
    tweakNamesKey,
    activeFrame?.variantId,
    activeFrame?.device,
    activeFrame?.mode,
    frameReadyTick,
  ]);

  // Clipboard screenshot paste (Cmd+V)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const el = document.activeElement;
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        (el instanceof HTMLElement && el.isContentEditable)
      ) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith('image/')) {
          const file = items[i].getAsFile();
          if (!file) continue;
          const reader = new FileReader();
          reader.onload = () => {
            const dataUrl = String(reader.result || '');
            if (!dataUrl) return;
            if (replaceImageRef.current?.(dataUrl)) return;
            void bridge
              .rpc<BoardAppPayload>('add_reference', {
                title: `Референс ${new Date().toLocaleTimeString('ru-RU', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}`,
                dataUrl,
              })
              .then((res) => {
                if (res?.manifest) setManifest(res.manifest);
                showToast('Референс вставлен на стол');
              });
          };
          reader.readAsDataURL(file);
          break;
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [showToast]);

  // Sequential 1-at-a-time offscreen snapshotter (preset-aware)
  const nextSnapshotJob = useMemo(() => {
    if (!manifest || !serverOrigin) return null;
    for (const v of pageVariants) {
      const isSingle = Boolean(v.preset && v.preset !== 'site');
      const dSpec = getPresetFrameSpec(v.preset, 'desktop', v);
      const mSpec = getPresetFrameSpec(v.preset, 'mobile', v);
      if ((isSingle || v.devices !== 'mobile') && !v.previewDesktopUrl) {
        const key = `${v.id}:desktop`;
        if (
          !failedSnapshots[key] &&
          !(activeFrame?.variantId === v.id && activeFrame?.device === 'desktop')
        ) {
          return {
            variantId: v.id,
            device: 'desktop' as DeviceKind,
            width: dSpec.width,
            height: dSpec.height,
          };
        }
      }
      if (!isSingle && v.devices !== 'desktop' && !v.previewMobileUrl) {
        const key = `${v.id}:mobile`;
        if (
          !failedSnapshots[key] &&
          !(activeFrame?.variantId === v.id && activeFrame?.device === 'mobile')
        ) {
          return {
            variantId: v.id,
            device: 'mobile' as DeviceKind,
            width: mSpec.width,
            height: mSpec.height,
          };
        }
      }
    }
    return null;
  }, [manifest, serverOrigin, pageVariants, failedSnapshots, activeFrame]);

  useEffect(() => {
    if (!nextSnapshotJob) return;
    const key = `${nextSnapshotJob.variantId}:${nextSnapshotJob.device}`;
    const timer = window.setTimeout(() => {
      setFailedSnapshots((prev) => ({ ...prev, [key]: true }));
    }, 6500);
    return () => window.clearTimeout(timer);
  }, [nextSnapshotJob]);

  const handleSelectTool = (tool: ToolMode) => {
    setActiveTool(tool);
    setDraftPin(null);
    if (activeFrame) {
      setActiveFrame((prev) => (prev ? { ...prev, mode: tool } : null));
      activeIframeRef.current?.contentWindow?.postMessage(
        { target: 'design-board-frame', type: 'set-mode', mode: tool },
        '*'
      );
    }
  };

  const handleWakeAndAct = (
    variantId: string,
    device: DeviceKind,
    modeOverride?: ToolMode,
    clickCoord?: { xPct: number; yPct: number }
  ) => {
    const nextMode = modeOverride || effectiveTool;
    setDraftPin(null);
    setEditingPinId(null);
    setSelectedCanvasItem(null);
    setActiveScrollY(0);
    if (
      clickCoord &&
      (nextMode === 'select' || nextMode === 'text' || nextMode === 'comment')
    ) {
      pendingWakeClickRef.current = {
        variantId,
        device,
        mode: nextMode,
        xPct: clickCoord.xPct,
        yPct: clickCoord.yPct,
      };
    }
    setActiveFrame({ variantId, device, mode: nextMode });
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    setZoomMenuOpen(false);
    setExportMenuOpen(false);
    setDraftPin(null);
    setEditingPinId(null);
    setSelectedCanvasItem(null);

    const startX = e.clientX;
    const startY = e.clientY;
    const origPanX = camRef.current.panX;
    const origPanY = camRef.current.panY;
    let moved = false;

    setIsPanning(true);

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
      camRef.current = {
        ...camRef.current,
        panX: origPanX + dx,
        panY: origPanY + dy,
      };
      applyCameraTransform(false);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setIsPanning(false);
      applyCameraTransform(true);
      if (!moved) {
        if (activeFrame) {
          setActiveFrame(null);
        }
        setSelectedElement(null);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startItemDrag = (
    e: React.PointerEvent,
    itemKind: 'variant' | 'reference' | 'sticky',
    id: string,
    initialX: number,
    initialY: number
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (itemKind === 'variant') setSelectedCanvasItem(null);
    const startX = e.clientX;
    const startY = e.clientY;
    const altDuplicate = e.altKey;
    let finalX = initialX;
    let finalY = initialY;
    let movedPx = 0;

    const setItemPos = (x: number, y: number) =>
      setManifest((prev) => {
        if (!prev) return prev;
        if (itemKind === 'variant') {
          return { ...prev, variants: prev.variants.map((v) => (v.id === id ? { ...v, x, y } : v)) };
        }
        if (itemKind === 'reference') {
          return { ...prev, references: prev.references.map((r) => (r.id === id ? { ...r, x, y } : r)) };
        }
        return { ...prev, stickies: prev.stickies.map((st) => (st.id === id ? { ...st, x, y } : st)) };
      });

    const onMove = (ev: PointerEvent) => {
      movedPx = Math.max(movedPx, Math.hypot(ev.clientX - startX, ev.clientY - startY));
      const s = camRef.current.scale;
      finalX = Math.round(initialX + (ev.clientX - startX) / s);
      finalY = Math.round(initialY + (ev.clientY - startY) / s);
      setManifest((prev) => {
        if (!prev) return prev;
        if (itemKind === 'variant') {
          return {
            ...prev,
            variants: prev.variants.map((v) => (v.id === id ? { ...v, x: finalX, y: finalY } : v)),
          };
        }
        if (itemKind === 'reference') {
          return {
            ...prev,
            references: prev.references.map((r) =>
              r.id === id ? { ...r, x: finalX, y: finalY } : r
            ),
          };
        }
        return {
          ...prev,
          stickies: prev.stickies.map((st) =>
            st.id === id ? { ...st, x: finalX, y: finalY } : st
          ),
        };
      });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      // A plain click (or tiny jitter) is not a move: no RPC, no phantom undo step
      if (movedPx <= 4 || (finalX === initialX && finalY === initialY)) {
        if (finalX !== initialX || finalY !== initialY) setItemPos(initialX, initialY);
        return;
      }
      if (altDuplicate) {
        // Alt+drag: the original stays, a copy lands where the pointer was released
        setItemPos(initialX, initialY);
        const action =
          itemKind === 'variant'
            ? 'duplicate_variant'
            : itemKind === 'reference'
              ? 'duplicate_reference'
              : 'duplicate_sticky';
        const idArg =
          itemKind === 'variant'
            ? { variantId: id }
            : itemKind === 'reference'
              ? { referenceId: id }
              : { stickyId: id };
        void bridge
          .rpc<BoardAppPayload>(action, { ...idArg, x: finalX, y: finalY })
          .then((res) => {
            if (res?.manifest) setManifest(res.manifest);
            showToast('Дубликат создан (⌘Z — убрать)');
          });
        return;
      }
      void bridge.rpc('move_item', { itemKind, id, x: finalX, y: finalY });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Changing the page drops the canvas selection
  useEffect(() => {
    setSelectedCanvasItem(null);
    setLightbox(null);
  }, [manifest?.activePageId]);

  const openPins = useMemo(
    () => (manifest?.pins || []).filter((p) => !p.resolved),
    [manifest?.pins]
  );
  const pendingStyles = useMemo(
    () => (manifest?.styleOverrides || []).filter((s) => !s.persistedToHtml),
    [manifest?.styleOverrides]
  );
  const pendingTokens = useMemo(
    () => (manifest?.tokenOverrides || []).filter((t) => !t.persistedToHtml),
    [manifest?.tokenOverrides]
  );

  const activeVariantObj = useMemo(() => {
    const focusedVid = viewMode === 'focus' ? pageVariants[focusedIndex]?.id : undefined;
    const vid = activeFrame?.variantId || selectedElement?.variantId || focusedVid || pageVariants[0]?.id;
    return manifest?.variants.find((v) => v.id === vid) || null;
  }, [
    manifest?.variants,
    activeFrame?.variantId,
    selectedElement?.variantId,
    viewMode,
    focusedIndex,
    pageVariants,
  ]);

  const handleChangeStyle = (prop: string, value: string) => {
    if (!selectedElement) return;
    activeIframeRef.current?.contentWindow?.postMessage(
      {
        target: 'design-board-frame',
        type: 'live-style',
        selector: selectedElement.selector,
        prop,
        value,
      },
      '*'
    );
    void bridge
      .rpc<BoardAppPayload>('apply_element_style', {
        variantId: selectedElement.variantId,
        device: selectedElement.device,
        selector: selectedElement.selector,
        cid: selectedElement.cid,
        tagName: selectedElement.tagName,
        prop,
        value,
      })
      .then((res) => res?.manifest && setManifest(res.manifest));
  };

  const handleChangeText = (newText: string) => {
    if (!selectedElement) return;
    void bridge
      .rpc<BoardAppPayload>('apply_element_text', {
        variantId: selectedElement.variantId,
        device: selectedElement.device,
        selector: selectedElement.selector,
        cid: selectedElement.cid,
        tagName: selectedElement.tagName,
        newText,
      })
      .then((res) => {
        if (res?.manifest) setManifest(res.manifest);
        if (activeFrame?.variantId === selectedElement.variantId) {
          // Reload HTML frame or update text live
          activeIframeRef.current?.contentWindow?.location.reload();
        }
      });
  };

  const handleChangeToken = (tokenName: string, tokenValue: string) => {
    const vid = activeVariantObj?.id;
    if (!vid) return;
    activeIframeRef.current?.contentWindow?.postMessage(
      { target: 'design-board-frame', type: 'live-token', tokenName, tokenValue },
      '*'
    );
    void bridge
      .rpc<BoardAppPayload>('apply_root_token', { variantId: vid, tokenName, tokenValue })
      .then((res) => res?.manifest && setManifest(res.manifest));
  };

  // ---- v2.6: picture replacement from Properties ----
  const readBlobAsDataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });

  const handleReplaceImageDataUrl = async (dataUrl: string) => {
    const sel = selectedElement;
    if (!sel?.image) return;
    setToast('Заменяю фото…');
    try {
      const res = await bridge.rpc<BoardAppPayload & { imageSrc?: string }>('replace_element_image', {
        variantId: sel.variantId,
        device: sel.device,
        selector: sel.selector,
        cid: sel.cid,
        tagName: sel.tagName,
        kind: sel.image.kind,
        dataUrl,
      });
      if (res?.manifest) setManifest(res.manifest);
      if (res?.imageSrc) {
        activeIframeRef.current?.contentWindow?.postMessage(
          { target: 'design-board-frame', type: 'live-image', selector: sel.selector, kind: sel.image.kind, src: res.imageSrc },
          '*'
        );
        showToast('Фото заменено (⌘Z — вернуть)');
      } else {
        showToast('Не удалось заменить фото');
      }
    } catch (err) {
      showToast(`Не удалось заменить фото: ${String(err).slice(0, 120)}`);
    }
  };

  const handleReplaceImage = async (file: Blob) => {
    if (!file.type.startsWith('image/')) {
      showToast('Нужна картинка: PNG, JPG, WebP, GIF, AVIF или SVG');
      return;
    }
    await handleReplaceImageDataUrl(await readBlobAsDataUrl(file));
  };

  const handleChangeImageFit = (fit: 'cover' | 'contain') => {
    const sel = selectedElement;
    if (!sel?.image) return;
    const styles: Record<string, string> =
      sel.image.kind === 'bg'
        ? { backgroundSize: fit, backgroundPosition: 'center', backgroundRepeat: 'no-repeat' }
        : { objectFit: fit };
    Object.entries(styles).forEach(([prop, value]) =>
      activeIframeRef.current?.contentWindow?.postMessage(
        { target: 'design-board-frame', type: 'live-style', selector: sel.selector, prop, value },
        '*'
      )
    );
    void bridge
      .rpc<BoardAppPayload>('apply_element_style', {
        variantId: sel.variantId,
        device: sel.device,
        selector: sel.selector,
        cid: sel.cid,
        tagName: sel.tagName,
        styles,
        undoLabel: 'посадка фото',
      })
      .then((res) => res?.manifest && setManifest(res.manifest));
  };

  // ⌘V / frame paste goes to the selected picture only while Properties shows it
  replaceImageRef.current =
    inspectorOpen &&
    inspectorTab === 'properties' &&
    selectedElement?.image &&
    activeFrame &&
    activeFrame.variantId === selectedElement.variantId &&
    activeFrame.mode !== 'play'
      ? (dataUrl: string) => {
          void handleReplaceImageDataUrl(dataUrl);
          return true;
        }
      : null;

  // ---- v2.6: PNG / ZIP export with feedback (renders take 2–8 s) ----
  const downloadExport = async (url: string, fallbackName: string, busyText: string) => {
    setToast(busyText);
    try {
      const res = await fetch(url);
      if (!res.ok) {
        const msg = (await res.text().catch(() => '')).slice(0, 160);
        showToast(msg || `Экспорт не удался (${res.status})`);
        return;
      }
      const blob = await res.blob();
      const cd = res.headers.get('content-disposition') || '';
      const name = cd.match(/filename="([^"]+)"/)?.[1] || fallbackName;
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
      showToast(`Готово: ${name}`);
    } catch {
      bridge.openExternalUrl(url);
      showToast('Не удалось скачать прямо с доски — открыл ссылку экспорта в браузере');
    }
  };

  const exportPng = (variantId: string, device: DeviceKind, scale: 1 | 2) => {
    if (!manifest) return;
    const url = `${serverOrigin}/__db/export-png/${encodeURIComponent(variantId)}?device=${device}&scale=${scale}&project=${encodeURIComponent(manifest.projectDir)}`;
    void downloadExport(url, `${variantId}@${scale}x.png`, `Готовлю PNG ${scale}x…`);
  };

  const exportPageZip = (scale: 1 | 2) => {
    if (!manifest) return;
    const url = `${serverOrigin}/__db/export-page-zip?scale=${scale}&pageId=${encodeURIComponent(
      manifest.activePageId
    )}&project=${encodeURIComponent(manifest.projectDir)}`;
    void downloadExport(url, `page-png${scale}x.zip`, `Собираю ZIP (PNG ${scale}x)…`);
  };

  const handleSendBundle = async (customMessage?: string) => {
    if (!manifest) return;
    const titleMap = new Map(manifest.variants.map((v) => [v.id, v.title]));
    const status = await bridge.sendBundleToChat({
      customMessage,
      selectedElement,
      openPins,
      pendingStyles,
      pendingTokens,
      variantTitles: titleMap,
    });
    if (status === 'sent') {
      showToast('Отправлено в чат Antigravity');
    } else {
      showToast('Промпт с точными правками скопирован (вставьте ⌘V в чат Antigravity)');
    }
  };

  const renderCustomSizeFields = (
    w: string,
    setW: (v: string) => void,
    h: string,
    setH: (v: string) => void
  ) => (
    <div style={{ display: 'grid', gap: 6, paddingTop: 2 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <input
          className="cd-prop-input"
          style={{ width: 84 }}
          inputMode="numeric"
          aria-label="Ширина, px"
          value={w}
          onChange={(e) => setW(e.target.value.replace(/[^0-9]/g, ''))}
          onBlur={() => setW(String(clampCustomSize(w, 1080)))}
        />
        <span style={{ color: '#66666e' }}>×</span>
        <input
          className="cd-prop-input"
          style={{ width: 84 }}
          inputMode="numeric"
          aria-label="Высота, px"
          value={h}
          onChange={(e) => setH(e.target.value.replace(/[^0-9]/g, ''))}
          onBlur={() => setH(String(clampCustomSize(h, 1080)))}
        />
        <span style={{ fontSize: 10.5, color: '#66666e' }}>px, 240–3840</span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        {CUSTOM_SIZE_QUICK.map(([qw, qh]) => (
          <button
            key={`${qw}x${qh}`}
            type="button"
            className={`cd-btn ${String(qw) === w && String(qh) === h ? 'primary' : 'ghost'}`}
            style={{ padding: '3px 8px', fontSize: 11 }}
            onClick={() => {
              setW(String(qw));
              setH(String(qh));
            }}
          >
            {qw} × {qh}
          </button>
        ))}
      </div>
    </div>
  );

  const handleCopyForAgent = async () => {
    if (!manifest) return;
    const tokenCount = pendingTokens.reduce((sum, t) => sum + Object.keys(t.tokens).length, 0);
    if (openPins.length + pendingStyles.length + tokenCount === 0) {
      showToast('Нет открытых пинов и правок для агента');
      return;
    }
    const text = buildAgentPrompt({
      openPins: [...openPins].sort((a, b) => a.number - b.number),
      pendingStyles,
      pendingTokens,
      variantTitles: new Map(manifest.variants.map((v) => [v.id, v.title])),
    });
    await copyTextToClipboard(text);
    const parts = [
      openPins.length ? `пинов: ${openPins.length}` : '',
      pendingStyles.length ? `Properties: ${pendingStyles.length}` : '',
      tokenCount ? `Tweaks: ${tokenCount}` : '',
    ].filter(Boolean);
    showToast(`Скопировано для агента — ${parts.join(', ')}. Вставьте ⌘V в чат`);
  };

  const handleSetExactZoom = (scale: number) => {
    const vp = viewportRef.current;
    if (!vp) return;
    const rect = vp.getBoundingClientRect();
    const factor = scale / Math.max(0.04, camRef.current.scale);
    zoomAroundViewportPoint(rect.width / 2, rect.height / 2, factor, true);
    setZoomMenuOpen(false);
  };

  if (!manifest) {
    return (
      <div
        style={{
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#9898a0',
        }}
      >
        Загружаю Design Board…
      </div>
    );
  }

  const fullscreenUrl = `${serverOrigin}/__db/board?project=${encodeURIComponent(
    manifest.projectDir
  )}`;

  return (
    <div className="cd-shell">
      <div className="cd-stage-wrap">
        {/* TOP-LEFT FLOATING PROJECT + PAGES + VIEW BAR */}
        <PagesMenu
          projectName={manifest.projectName}
          projectDir={manifest.projectDir}
          libraryProjects={libraryProjects}
          pages={manifest.pages}
          activePageId={manifest.activePageId}
          variants={manifest.variants}
          trashedVariants={manifest.trashedVariants || []}
          viewMode={viewMode}
          focusedIndex={focusedIndex}
          pageVariantsCount={pageVariants.length}
          onSwitchProject={(targetProjectDir) => {
            setActiveFrame(null);
            setSelectedElement(null);
            setFocusedIndex(0);
            setFailedSnapshots({});
            void bridge
              .rpc<BoardAppPayload>('switch_project', { targetProjectDir })
              .then((res) => {
                if (res?.manifest) {
                  setManifest(res.manifest);
                  if (res.libraryProjects) setLibraryProjects(res.libraryProjects);
                  if (res.manifest.viewport) {
                    camRef.current = { ...res.manifest.viewport };
                    applyCameraTransform(false);
                  }
                  window.requestAnimationFrame(() => fitAllOnPage(res.manifest));
                  showToast(`Проект: ${res.manifest.projectName}`);
                }
              });
          }}
          onToggleProjectArchive={(targetProjectDir, nextStatus) => {
            void bridge
              .rpc<BoardAppPayload>('set_project_meta', {
                targetProjectDir,
                status: nextStatus,
              })
              .then((res) => {
                if (res?.libraryProjects) setLibraryProjects(res.libraryProjects);
                showToast(
                  nextStatus === 'archived'
                    ? 'Проект перенесён в «Закрытые»'
                    : 'Проект возвращён в активные'
                );
              });
          }}
          onHideProject={(targetProjectDir) => {
            void bridge
              .rpc<BoardAppPayload>('hide_library_project', { targetProjectDir })
              .then((res) => {
                if (res?.manifest) {
                  setManifest(res.manifest);
                  if (res.libraryProjects) setLibraryProjects(res.libraryProjects);
                  showToast('Проект скрыт из списка (файлы на диске сохранены)');
                }
              });
          }}
          onOpenNewProjectModal={() => {
            setNewProjTitle('');
            setNewProjNiche('');
            setNewProjPreset('site');
            setShowNewProject(true);
          }}
          onOpenAddVariantModal={() => {
            const defPreset = manifest.defaultPreset || 'site';
            setNewVarPreset(defPreset);
            setNewVarId(`${manifest.activePageId === 'lab' ? 'Lab' : 'Main'}_${pageVariants.length + 1}`);
            setNewVarTitle('');
            setNewVarUrl('');
            setShowAddVariant(true);
          }}
          onSwitchPage={(pageId) => {
            setActiveFrame(null);
            setSelectedElement(null);
            setFocusedIndex(0);
            void bridge
              .rpc<BoardAppPayload>('switch_page', { pageId })
              .then((res) => {
                if (res?.manifest) {
                  setManifest(res.manifest);
                  window.requestAnimationFrame(() => fitAllOnPage(res.manifest));
                }
              });
          }}
          onCreatePage={(name) => {
            setActiveFrame(null);
            void bridge
              .rpc<BoardAppPayload>('create_page', { name })
              .then((res) => res?.manifest && setManifest(res.manifest));
          }}
          onDeletePage={(pageId) => {
            void bridge
              .rpc<BoardAppPayload>('delete_page', { pageId })
              .then((res) => res?.manifest && setManifest(res.manifest));
          }}
          onRestoreTrashedVariant={(variantId) => {
            void bridge
              .rpc<BoardAppPayload>('restore_trashed_variant', { variantId })
              .then((res) => {
                if (res?.manifest) {
                  setManifest(res.manifest);
                  showToast('Макет возвращён из корзины проекта');
                }
              });
          }}
          onSetViewMode={(mode) => {
            setViewMode(mode);
            if (mode === 'focus' && pageVariants[0]) {
              setFocusedIndex(0);
              window.requestAnimationFrame(() => focusOnVariant(pageVariants[0]));
            } else {
              window.requestAnimationFrame(() => fitAllOnPage());
            }
          }}
          onStepFocusedVariant={(delta) => {
            if (pageVariants.length === 0) return;
            const next = (focusedIndex + delta + pageVariants.length) % pageVariants.length;
            setFocusedIndex(next);
            focusOnVariant(pageVariants[next]);
          }}
        />

        {/* TOP-RIGHT FLOATING CONTROLS */}
        <div className="cd-float-topright" onPointerDown={(e) => e.stopPropagation()}>
          <div className="cd-pill-bar" style={{ position: 'relative' }}>
            <button
              type="button"
              className={`cd-pill-btn ${activeFrame?.mode === 'play' ? 'blue-active' : ''}`}
              onClick={() => {
                const target = activeVariantObj || pageVariants[0];
                if (!target) return;
                if (activeFrame?.variantId === target.id && activeFrame?.mode === 'play') {
                  setActiveFrame(null);
                } else {
                  handleWakeAndAct(target.id, 'desktop', 'play');
                }
              }}
              title="Интерактивный предпросмотр (Play)"
            >
              <IconPlay size={13} />
            </button>

            <button
              type="button"
              className={`cd-pill-btn ${inspectorOpen ? 'blue-active' : ''}`}
              onClick={() => {
                const nextOpen = !inspectorOpen;
                setInspectorOpen(nextOpen);
                if (nextOpen && !selectedElement && pageVariants[0]) {
                  setInspectorTab('tweaks');
                  if (!activeFrame) handleWakeAndAct(pageVariants[0].id, 'desktop', 'select');
                  window.setTimeout(() => {
                    activeIframeRef.current?.contentWindow?.postMessage(
                      { target: 'design-board-frame', type: 'request-tokens' },
                      '*'
                    );
                  }, 250);
                }
              }}
              title="Открыть / скрыть панель Properties · Code · Tweaks"
            >
              <IconSliders size={14} />
            </button>

            <button
              type="button"
              className={`cd-pill-btn ${gridOn ? 'blue-active' : ''}`}
              onClick={toggleGrid}
              title={gridOn ? 'Скрыть сетку 8px (Shift+G)' : 'Показать сетку 8px (Shift+G)'}
              aria-pressed={gridOn}
            >
              <IconGuides size={14} />
            </button>

            <button
              type="button"
              className={`cd-pill-btn ${exportMenuOpen ? 'active' : ''}`}
              onClick={() => {
                setZoomMenuOpen(false);
                setExportMenuOpen((v) => !v);
              }}
              title="Экспорт выбранного макета в чистый HTML или снимок JPG"
            >
              <IconDownload size={14} />
              <span>Экспорт</span>
              <IconChevronDown size={12} />
            </button>

            <button
              type="button"
              className="cd-pill-btn"
              onClick={() => {
                setExportMenuOpen(false);
                setZoomMenuOpen((v) => !v);
              }}
              title="Масштаб и настройки тачпада"
            >
              <span>{zoomPercent}%</span>
              <IconChevronDown size={12} />
            </button>

            <button
              type="button"
              className="cd-pill-btn"
              onClick={() => bridge.openExternalUrl(fullscreenUrl)}
              title="Открыть доску в отдельной широкой вкладке браузера"
            >
              <IconExternal size={13} />
            </button>

            {exportMenuOpen && (() => {
              const target = activeVariantObj || pageVariants[0];
              if (!target) return null;
              const isSingle = Boolean(target.preset && target.preset !== 'site');
              const htmlHref = `${serverOrigin}/__db/export-html/${encodeURIComponent(
                target.id
              )}?project=${encodeURIComponent(manifest.projectDir)}`;
              const jpgDesktopHref = `${serverOrigin}/__db/export-image/${encodeURIComponent(
                target.id
              )}?device=desktop&project=${encodeURIComponent(manifest.projectDir)}`;
              const jpgMobileHref = `${serverOrigin}/__db/export-image/${encodeURIComponent(
                target.id
              )}?device=mobile&project=${encodeURIComponent(manifest.projectDir)}`;

              return (
                <div
                  className="cd-dropdown-menu"
                  style={{ right: 0, left: 'auto', minWidth: 240 }}
                >
                  <div
                    style={{
                      padding: '4px 9px 6px',
                      fontSize: 10.5,
                      fontWeight: 600,
                      color: '#71717a',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    Экспорт · {target.id} ({target.title})
                  </div>

                  <a
                    href={htmlHref}
                    download={`${target.id}.html`}
                    className="cd-dropdown-row"
                    style={{ textDecoration: 'none' }}
                    onClick={() => setExportMenuOpen(false)}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <IconDownload size={13} />
                      <span>Скачать чистый .html</span>
                    </span>
                  </a>

                  <a
                    href={jpgDesktopHref}
                    download={`${target.id}-desktop.jpg`}
                    className="cd-dropdown-row"
                    style={{ textDecoration: 'none' }}
                    onClick={() => setExportMenuOpen(false)}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <IconDownload size={13} />
                      <span>
                        {isSingle ? 'Скачать снимок (.jpg)' : 'Скачать снимок 1440 px (.jpg)'}
                      </span>
                    </span>
                  </a>

                  {!isSingle && target.devices !== 'desktop' && (
                    <>
                      <a
                        href={jpgMobileHref}
                        download={`${target.id}-mobile.jpg`}
                        className="cd-dropdown-row"
                        style={{ textDecoration: 'none' }}
                        onClick={() => setExportMenuOpen(false)}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                          <IconDownload size={13} />
                          <span>Скачать снимок 390 px (.jpg)</span>
                        </span>
                      </a>

                      <div className="cd-dropdown-sep" />

                      <button
                        type="button"
                        className="cd-dropdown-row"
                        onClick={() => {
                          setExportMenuOpen(false);
                          bridge.openExternalUrl(
                            `${serverOrigin}/__db/mobile-preview/${encodeURIComponent(
                              target.id
                            )}?project=${encodeURIComponent(manifest.projectDir)}`
                          );
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                          <IconPhoneExternal size={13} />
                          <span>Открыть в мокапе iPhone ↗</span>
                        </span>
                      </button>
                    </>
                  )}

                  <div className="cd-dropdown-sep" />
                  {(() => {
                    const dSpec = getPresetFrameSpec(target.preset, 'desktop', target);
                    const pngRows: Array<{ device: DeviceKind; scale: 1 | 2; label: string }> = [];
                    if (isSingle || target.devices !== 'mobile') {
                      ([1, 2] as const).forEach((sc) =>
                        pngRows.push({
                          device: 'desktop',
                          scale: sc,
                          label: `PNG ${sc}x · ${dSpec.width * sc} × ${dSpec.height * sc}`,
                        })
                      );
                    }
                    if (!isSingle && target.devices !== 'desktop') {
                      ([1, 2] as const).forEach((sc) =>
                        pngRows.push({ device: 'mobile', scale: sc, label: `PNG 390 px ${sc}x · ${390 * sc} × ${844 * sc}` })
                      );
                    }
                    return pngRows.map((row) => (
                      <button
                        key={`${row.device}-${row.scale}`}
                        type="button"
                        className="cd-dropdown-row"
                        onClick={() => {
                          setExportMenuOpen(false);
                          exportPng(target.id, row.device, row.scale);
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                          <IconDownload size={13} />
                          <span>{row.label}</span>
                        </span>
                      </button>
                    ));
                  })()}

                  <div className="cd-dropdown-sep" />
                  {([1, 2] as const).map((sc) => (
                    <button
                      key={`zip-${sc}`}
                      type="button"
                      className="cd-dropdown-row"
                      onClick={() => {
                        setExportMenuOpen(false);
                        exportPageZip(sc);
                      }}
                      title="Все макеты и слайды текущей страницы одним архивом, по порядку на доске"
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                        <IconDownload size={13} />
                        <span>Скачать всю страницу (.zip) · PNG {sc}x</span>
                      </span>
                    </button>
                  ))}
                </div>
              );
            })()}

            {zoomMenuOpen && (
              <div className="cd-dropdown-menu" style={{ right: 0, left: 'auto' }}>
                <button
                  type="button"
                  className="cd-dropdown-row"
                  onClick={() => {
                    fitAllOnPage();
                    setZoomMenuOpen(false);
                  }}
                >
                  <span>Вписать всё</span>
                  <span className="cd-count-tag">Shift+1</span>
                </button>
                <button
                  type="button"
                  className="cd-dropdown-row"
                  onClick={() => handleSetExactZoom(0.25)}
                >
                  <span>Масштаб 25%</span>
                </button>
                <button
                  type="button"
                  className="cd-dropdown-row"
                  onClick={() => handleSetExactZoom(0.5)}
                >
                  <span>Масштаб 50%</span>
                </button>
                <button
                  type="button"
                  className="cd-dropdown-row"
                  onClick={() => handleSetExactZoom(1.0)}
                >
                  <span>Масштаб 100%</span>
                  <span className="cd-count-tag">⌘0</span>
                </button>

                <div className="cd-dropdown-sep" />

                <button
                  type="button"
                  className="cd-dropdown-row"
                  onClick={() => {
                    const next = wheelMode === 'pan' ? 'zoom' : 'pan';
                    setWheelMode(next);
                    wheelModeRef.current = next;
                    const { panX, panY, scale } = camRef.current;
                    void bridge.rpc('save_viewport', { panX, panY, scale, wheelMode: next });
                    setZoomMenuOpen(false);
                    showToast(
                      next === 'zoom'
                        ? 'Тачпад: 2 пальца вверх/вниз = Зум'
                        : 'Тачпад (как в Figma): 2 пальца = Стол, щипок / ⌘ = Зум'
                    );
                  }}
                >
                  <span>{wheelMode === 'zoom' ? '2 пальца: Зум' : '2 пальца: Стол'}</span>
                  <span className="cd-count-tag">Сменить</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* INFINITE CANVAS STAGE */}
        <main
          ref={viewportRef}
          className={`cd-viewport ${effectiveTool === 'hand' ? 'hand-mode' : ''} ${
            isPanning ? 'panning' : ''
          }`}
          onPointerDown={handleStagePointerDown}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) e.preventDefault();
          }}
          onDrop={(e) => {
            const file = e.dataTransfer.files?.[0];
            if (!file || !file.type.startsWith('image/')) return;
            e.preventDefault();
            const reader = new FileReader();
            reader.onload = () => {
              const dataUrl = String(reader.result || '');
              if (!dataUrl) return;
              void bridge
                .rpc<BoardAppPayload>('add_reference', {
                  title: file.name.replace(/\.[^.]+$/, '') || 'Референс',
                  dataUrl,
                })
                .then((res) => {
                  if (res?.manifest) setManifest(res.manifest);
                  showToast('Картинка добавлена на стол как референс');
                });
            };
            reader.readAsDataURL(file);
          }}
        >
          <div
            ref={worldRef}
            className={`cd-world ${gridOn ? 'grid-on' : ''} ${gridOn && zoomPercent >= 45 ? 'grid-fine' : ''}`}
          >
            {pageReferences.map((refItem: ReferenceEntry) => (
              <ReferenceCard
                key={refItem.id}
                reference={refItem}
                serverOrigin={serverOrigin}
                getBoardScale={() => camRef.current.scale}
                onStartDrag={(e, r) => startItemDrag(e, 'reference', r.id, r.x, r.y)}
                onUpdate={(referenceId, patch) => {
                  void bridge
                    .rpc<BoardAppPayload>('update_reference', { referenceId, ...patch })
                    .then((res) => res?.manifest && setManifest(res.manifest));
                }}
                onDelete={(id) => {
                  void bridge
                    .rpc<BoardAppPayload>('delete_reference', { referenceId: id })
                    .then((res) => res?.manifest && setManifest(res.manifest));
                }}
                onOpenUrl={(url) => bridge.openExternalUrl(url)}
                selected={
                  selectedCanvasItem?.kind === 'reference' && selectedCanvasItem.id === refItem.id
                }
                onSelect={(id) => setSelectedCanvasItem({ kind: 'reference', id })}
                onOpenLightbox={(src, title) => setLightbox({ src, title })}
              />
            ))}

            {pageStickies.map((st: StickyEntry) => (
              <StickyCard
                key={st.id}
                sticky={st}
                getBoardScale={() => camRef.current.scale}
                onStartDrag={(e, s) => startItemDrag(e, 'sticky', s.id, s.x, s.y)}
                onUpdate={(id, patch) => {
                  void bridge
                    .rpc<BoardAppPayload>('upsert_sticky', { id, ...patch })
                    .then((res) => res?.manifest && setManifest(res.manifest));
                }}
                onDelete={(id) => {
                  void bridge
                    .rpc<BoardAppPayload>('delete_sticky', { stickyId: id })
                    .then((res) => res?.manifest && setManifest(res.manifest));
                }}
                selected={selectedCanvasItem?.kind === 'sticky' && selectedCanvasItem.id === st.id}
                onSelect={(id) => setSelectedCanvasItem({ kind: 'sticky', id })}
              />
            ))}

            {visibleVariants.map((v) => {
              const unpersistedCount =
                pendingStyles
                  .filter((s) => s.variantId === v.id)
                  .reduce(
                    (acc, s) =>
                      acc +
                      Object.keys(s.styles || {}).filter(
                        (k) => s.styles[k] !== undefined && String(s.styles[k]).trim() !== ''
                      ).length +
                      (s.textOverride !== undefined ? 1 : 0) +
                      (s.imageSrcOverride ? 1 : 0),
                    0
                  ) +
                pendingTokens
                  .filter((t) => t.variantId === v.id)
                  .reduce(
                    (acc, t) =>
                      acc +
                      Object.keys(t.tokens || {}).filter(
                        (k) => t.tokens[k] !== undefined && String(t.tokens[k]).trim() !== ''
                      ).length,
                    0
                  );

              return (
              <ArtboardPairCard
                key={v.id}
                variant={v}
                pages={manifest.pages}
                serverOrigin={serverOrigin}
                projectDir={manifest.projectDir}
                pins={manifest.pins.filter((p) => p.variantId === v.id)}
                unpersistedCount={unpersistedCount}
                nextPinNumber={manifest.nextPinNumber || 1}
                activeTool={effectiveTool}
                activeFrame={activeFrame}
                activeScrollY={activeScrollY}
                activeIframeRef={activeIframeRef}
                draftPin={draftPin}
                draftText={draftText}
                editingPinId={editingPinId}
                editingText={editingText}
                onStartCardDrag={(e, item) =>
                  startItemDrag(e, 'variant', item.id, item.x, item.y)
                }
                onWakeAndAct={handleWakeAndAct}
                onSleepFrame={() => setActiveFrame(null)}
                onOpenUnpersistedInspector={(vid, dev) => {
                  setInspectorOpen(true);
                  setInspectorTab('properties');
                  if (!activeFrame || activeFrame.variantId !== vid) {
                    handleWakeAndAct(vid, dev, 'select');
                  }
                }}
                onOpenVariantInNewTab={(item) => {
                  const targetUrl =
                    item.kind === 'url' && item.url
                      ? item.url
                      : `${serverOrigin}/__db/view/${encodeURIComponent(
                          item.id
                        )}?project=${encodeURIComponent(manifest.projectDir)}`;
                  bridge.openExternalUrl(targetUrl);
                }}
                onOpenMobileMockupTab={(item) => {
                  const mockupUrl = `${serverOrigin}/__db/mobile-preview/${encodeURIComponent(
                    item.id
                  )}?project=${encodeURIComponent(manifest.projectDir)}`;
                  bridge.openExternalUrl(mockupUrl);
                }}
                onInvalidateVariantPreviews={(vid) => {
                  setFailedSnapshots({});
                  void bridge
                    .rpc<BoardAppPayload>('invalidate_preview', { variantId: vid })
                    .then((res) => res?.manifest && setManifest(res.manifest));
                }}
                onRenameVariant={(vid, newTitle) => {
                  void bridge
                    .rpc<BoardAppPayload>('rename_variant', {
                      variantId: vid,
                      title: newTitle,
                    })
                    .then((res) => {
                      if (res?.manifest) setManifest(res.manifest);
                      showToast(`Переименовано: ${newTitle}`);
                    });
                }}
                onDuplicateVariant={(vid) => {
                  void bridge
                    .rpc<BoardAppPayload>('duplicate_variant', { variantId: vid })
                    .then((res) => res?.manifest && setManifest(res.manifest));
                }}
                onMoveVariantToPage={(vid, pid) => {
                  if (activeFrame?.variantId === vid) setActiveFrame(null);
                  void bridge
                    .rpc<BoardAppPayload>('move_variant_to_page', {
                      variantId: vid,
                      pageId: pid,
                    })
                    .then((res) => {
                      if (res?.manifest) setManifest(res.manifest);
                      showToast('Макет перемещён на другую страницу');
                    });
                }}
                onDeleteVariant={(vid) => {
                  if (activeFrame?.variantId === vid) setActiveFrame(null);
                  void bridge
                    .rpc<BoardAppPayload>('delete_variant', { variantId: vid })
                    .then((res) => {
                      if (res?.manifest) setManifest(res.manifest);
                      showToast('Макет перемещён в корзину (⌘Z — вернуть)');
                    });
                }}
                onDraftTextChange={setDraftText}
                onSaveDraftPin={async () => {
                  if (!draftPin) return;
                  const res = await bridge.rpc<BoardAppPayload>('add_pin', {
                    ...draftPin,
                    comment: draftText.trim() || 'Поправь этот блок',
                  });
                  if (res?.manifest) setManifest(res.manifest);
                  setDraftPin(null);
                  setDraftText('');
                }}
                onCancelDraftPin={() => setDraftPin(null)}
                onOpenEditPin={(pin) => {
                  setDraftPin(null);
                  setEditingPinId(pin.id);
                  setEditingText(pin.comment);
                }}
                onEditTextChange={setEditingText}
                onSaveEditPin={async (pinId) => {
                  const res = await bridge.rpc<BoardAppPayload>('update_pin', {
                    pinId,
                    comment: editingText,
                  });
                  if (res?.manifest) setManifest(res.manifest);
                  setEditingPinId(null);
                }}
                onToggleResolvePin={async (pin) => {
                  const res = await bridge.rpc<BoardAppPayload>('update_pin', {
                    pinId: pin.id,
                    resolved: !pin.resolved,
                  });
                  if (res?.manifest) setManifest(res.manifest);
                  setEditingPinId(null);
                }}
                onDeletePin={async (pinId) => {
                  const res = await bridge.rpc<BoardAppPayload>('delete_pin', { pinId });
                  if (res?.manifest) setManifest(res.manifest);
                  setEditingPinId(null);
                }}
                onCloseEditPin={() => setEditingPinId(null)}
                safeAreaOn={safeAreaOn}
                onToggleSafeArea={() => setSafeAreaOn((v) => !v)}
                onExportPng={exportPng}
              />
              );
            })}
          </div>
        </main>

        {/* BOTTOM FLOATING DOCK */}
        <BottomDock
          activeTool={effectiveTool}
          openPins={openPins}
          pendingStyles={pendingStyles}
          pendingTokens={pendingTokens}
          selectedElement={selectedElement}
          onSelectTool={handleSelectTool}
          onAddSticky={() => {
            const vp = viewportRef.current?.getBoundingClientRect();
            const cx = vp ? (vp.width / 2 - camRef.current.panX) / camRef.current.scale : 200;
            const cy = vp ? (vp.height / 2 - camRef.current.panY) / camRef.current.scale : 200;
            void bridge
              .rpc<BoardAppPayload>('upsert_sticky', {
                text: '',
                x: Math.round(cx - 130),
                y: Math.round(cy - 75),
              })
              .then((res) => res?.manifest && setManifest(res.manifest));
          }}
          onSendChat={(msg) => void handleSendBundle(msg)}
          onCopyForAgent={() => void handleCopyForAgent()}
        />
      </div>

      {/* RIGHT SLIDE-OVER INSPECTOR (PROPERTIES | CODE | TWEAKS) */}
      {inspectorOpen && (
        <InspectorPanel
          activeTab={inspectorTab}
          selected={selectedElement}
          activeVariant={activeVariantObj}
          rootTokens={rootTokens}
          pendingStyles={pendingStyles}
          pendingTokens={pendingTokens}
          tweakCounts={activeFrame ? tweakCounts : {}}
          linkedTweakNames={
            tweakHoverNames.length > 0 ? tweakHoverNames : selectedElement ? tweakSelectionNames : []
          }
          onHoverToken={(name) => {
            activeIframeRef.current?.contentWindow?.postMessage(
              { target: 'design-board-frame', type: 'tweak-show', name },
              '*'
            );
          }}
          onReplaceImage={(file) => void handleReplaceImage(file)}
          onChangeImageFit={handleChangeImageFit}
          onHoverLayer={(selector) => {
            activeIframeRef.current?.contentWindow?.postMessage(
              { target: 'design-board-frame', type: 'highlight-by-selector', selector },
              '*'
            );
          }}
          onChangeTab={(tab) => {
            setInspectorTab(tab);
            if (tab === 'tweaks') {
              activeIframeRef.current?.contentWindow?.postMessage(
                { target: 'design-board-frame', type: 'request-tokens' },
                '*'
              );
            }
          }}
          onClose={() => setInspectorOpen(false)}
          onSelectAncestor={(selector) => {
            activeIframeRef.current?.contentWindow?.postMessage(
              { target: 'design-board-frame', type: 'select-by-selector', selector },
              '*'
            );
          }}
          onChangeStyle={handleChangeStyle}
          onChangeText={handleChangeText}
          onChangeToken={handleChangeToken}
          onUndoHtml={() => {
            triggerBoardUndo();
          }}
          onResetOverrides={() => {
            if (!activeVariantObj) return;
            void bridge
              .rpc<BoardAppPayload>('reset_variant_overrides', {
                variantId: activeVariantObj.id,
              })
              .then((res) => {
                if (res?.manifest) setManifest(res.manifest);
                activeIframeRef.current?.contentWindow?.location.reload();
                showToast('Свойства сброшены к исходным');
              });
          }}
          onSendPendingToCode={() => void handleSendBundle('')}
          onCopyText={(label, txt) => {
            void navigator.clipboard.writeText(txt).then(() => showToast(label));
          }}
        />
      )}

      {/* SEQUENTIAL 1-AT-A-TIME OFFSCREEN SNAPSHOTTER */}
      {nextSnapshotJob && serverOrigin && (
        <iframe
          key={`${nextSnapshotJob.variantId}-${nextSnapshotJob.device}`}
          className="cd-offscreen-snapshotter"
          width={nextSnapshotJob.width}
          height={nextSnapshotJob.height}
          src={`${serverOrigin}/__db/render/${encodeURIComponent(
            nextSnapshotJob.variantId
          )}?device=${nextSnapshotJob.device}&snapshot=1&mode=play&project=${encodeURIComponent(
            manifest.projectDir
          )}`}
          title="Snapshot Generator"
        />
      )}

      {/* NEW LIBRARY PROJECT MODAL */}
      {showNewProject && (
        <div className="cd-modal-backdrop" onClick={() => setShowNewProject(false)}>
          <form
            className="cd-modal"
            style={{ width: 460 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              const title = newProjTitle.trim() || 'Новый дизайн-проект';
              const niche = newProjNiche.trim() || 'Универсальный артефакт';
              const res = await bridge.rpc<BoardAppPayload>('create_library_project', {
                title,
                niche,
                preset: newProjPreset,
                ...(newProjPreset === 'custom'
                  ? { width: clampCustomSize(newProjW, 1080), height: clampCustomSize(newProjH, 1080) }
                  : {}),
              });
              if (res?.manifest) {
                setActiveFrame(null);
                setSelectedElement(null);
                setFailedSnapshots({});
                setManifest(res.manifest);
                if (res.libraryProjects) setLibraryProjects(res.libraryProjects);
                window.requestAnimationFrame(() => fitAllOnPage(res.manifest));
                showToast(`Создан в Design-Library: ${res.manifest.projectName}`);
              }
              setShowNewProject(false);
            }}
          >
            <div style={{ fontWeight: 700, fontSize: 14.5 }}>
              Новый проект в Design-Library
            </div>
            <div style={{ fontSize: 11.5, color: '#9898a0', marginTop: -4 }}>
              Хранится в <code>~/Documents/Antigravity/Design-Library/projects/</code> и открывается в любом чате.
            </div>
            <label style={{ display: 'grid', gap: 4, color: '#9898a0' }}>
              <span>Название проекта</span>
              <input
                className="cd-prop-input"
                value={newProjTitle}
                onChange={(e) => setNewProjTitle(e.target.value)}
                placeholder="Например: Макет До/После для клиники, Слайд Mechanics…"
                autoFocus
              />
            </label>
            <label style={{ display: 'grid', gap: 4, color: '#9898a0' }}>
              <span>Ниша / Задача</span>
              <input
                className="cd-prop-input"
                value={newProjNiche}
                onChange={(e) => setNewProjNiche(e.target.value)}
                placeholder="Холодное письмо / YouTube обложка / Презентация…"
              />
            </label>
            <div style={{ display: 'grid', gap: 6, color: '#9898a0' }}>
              <span>Формат холста по умолчанию</span>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: 6,
                }}
              >
                {PRESET_OPTIONS.map((opt) => {
                  const active = newProjPreset === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setNewProjPreset(opt.id)}
                      style={{
                        textAlign: 'left',
                        padding: '8px 10px',
                        borderRadius: 8,
                        border: active
                          ? '1px solid rgba(96, 165, 250, 0.7)'
                          : '1px solid rgba(255,255,255,0.09)',
                        background: active
                          ? 'rgba(59, 130, 246, 0.14)'
                          : 'rgba(255,255,255,0.03)',
                        color: '#ededef',
                        cursor: 'pointer',
                        display: 'grid',
                        gap: 2,
                      }}
                    >
                      <span style={{ fontSize: 12, fontWeight: 600 }}>{opt.title}</span>
                      <span style={{ fontSize: 10.5, color: '#8e8e98' }}>{opt.sub}</span>
                    </button>
                  );
                })}
              </div>
              {newProjPreset === 'custom' &&
                renderCustomSizeFields(newProjW, setNewProjW, newProjH, setNewProjH)}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 4 }}>
              <button type="button" className="cd-btn ghost" onClick={() => setShowNewProject(false)}>
                Отмена
              </button>
              <button type="submit" className="cd-btn primary">
                Создать проект
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ADD VARIANT MODAL */}
      {showAddVariant && (
        <div className="cd-modal-backdrop" onClick={() => setShowAddVariant(false)}>
          <form
            className="cd-modal"
            style={{ width: 460 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              const variantId = (newVarId.trim() || `N.0${manifest.variants.length + 1}`).replace(
                /[^a-zA-Z0-9._-]/g,
                '_'
              );
              const title = newVarTitle.trim() || variantId;
              const url = newVarUrl.trim();
              const res = await bridge.rpc<BoardAppPayload>('upsert_variant', {
                pageId: manifest.activePageId,
                variantId,
                title,
                preset: newVarPreset,
                ...(newVarPreset === 'custom'
                  ? { width: clampCustomSize(newVarW, 1080), height: clampCustomSize(newVarH, 1080) }
                  : {}),
                kind: url ? 'url' : 'html',
                url: url || undefined,
                devices: newVarPreset === 'site' ? 'both' : 'desktop',
              });
              if (res?.manifest) {
                setManifest(res.manifest);
                if (res.libraryProjects) setLibraryProjects(res.libraryProjects);
                const created = res.manifest.variants.find((v) => v.id === variantId);
                if (created) focusOnVariant(created);
              }
              setShowAddVariant(false);
              setNewVarTitle('');
            }}
          >
            <div style={{ fontWeight: 700, fontSize: 14 }}>Новый артефакт на текущей странице</div>
            <div style={{ display: 'grid', gap: 6, color: '#9898a0' }}>
              <span>Формат фрейма</span>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: 6,
                }}
              >
                {PRESET_OPTIONS.map((opt) => {
                  const active = newVarPreset === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setNewVarPreset(opt.id)}
                      style={{
                        textAlign: 'left',
                        padding: '7px 10px',
                        borderRadius: 8,
                        border: active
                          ? '1px solid rgba(96, 165, 250, 0.7)'
                          : '1px solid rgba(255,255,255,0.09)',
                        background: active
                          ? 'rgba(59, 130, 246, 0.14)'
                          : 'rgba(255,255,255,0.03)',
                        color: '#ededef',
                        cursor: 'pointer',
                        display: 'grid',
                        gap: 1,
                      }}
                    >
                      <span style={{ fontSize: 11.5, fontWeight: 600 }}>{opt.title}</span>
                      <span style={{ fontSize: 10, color: '#8e8e98' }}>{opt.sub}</span>
                    </button>
                  );
                })}
              </div>
              {newVarPreset === 'custom' &&
                renderCustomSizeFields(newVarW, setNewVarW, newVarH, setNewVarH)}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '130px 1fr', gap: 8 }}>
              <label style={{ display: 'grid', gap: 4, color: '#9898a0' }}>
                <span>Код / ID</span>
                <input
                  className="cd-prop-input"
                  value={newVarId}
                  onChange={(e) => setNewVarId(e.target.value)}
                />
              </label>
              <label style={{ display: 'grid', gap: 4, color: '#9898a0' }}>
                <span>Название</span>
                <input
                  className="cd-prop-input"
                  value={newVarTitle}
                  onChange={(e) => setNewVarTitle(e.target.value)}
                  placeholder="Вариант А, Обложка 16:9, Карусель…"
                  autoFocus
                />
              </label>
            </div>
            <label style={{ display: 'grid', gap: 4, color: '#9898a0' }}>
              <span>Локальный URL (оставьте пустым для автономного HTML-артефакта)</span>
              <input
                className="cd-prop-input"
                value={newVarUrl}
                onChange={(e) => setNewVarUrl(e.target.value)}
                placeholder="Опционально: http://127.0.0.1:4173/"
              />
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 4 }}>
              <button type="button" className="cd-btn ghost" onClick={() => setShowAddVariant(false)}>
                Отмена
              </button>
              <button type="submit" className="cd-btn primary">
                Создать макет
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ADD REFERENCE MODAL */}
      {showAddRef && (
        <div className="cd-modal-backdrop" onClick={() => setShowAddRef(false)}>
          <form
            className="cd-modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await bridge.rpc<BoardAppPayload>('add_reference', {
                title: newRefTitle.trim() || 'Референс',
                notes: newRefNotes.trim() || undefined,
                sourceUrl: newRefSource.trim() || undefined,
                dataUrl: newRefDataUrl || undefined,
              });
              if (res?.manifest) setManifest(res.manifest);
              setShowAddRef(false);
              setNewRefTitle('');
              setNewRefNotes('');
              setNewRefSource('');
              setNewRefDataUrl('');
            }}
          >
            <div style={{ fontWeight: 700, fontSize: 14 }}>Добавить референс</div>
            <div style={{ fontSize: 11.5, color: '#9898a0' }}>
              Можно также просто нажать ⌘V прямо на столе, чтобы вставить скриншот.
            </div>
            <input
              className="cd-prop-input"
              value={newRefTitle}
              onChange={(e) => setNewRefTitle(e.target.value)}
              placeholder="Название референса"
              autoFocus
            />
            <input
              type="file"
              accept="image/*"
              className="cd-prop-input"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const reader = new FileReader();
                reader.onload = () => setNewRefDataUrl(String(reader.result || ''));
                reader.readAsDataURL(f);
              }}
            />
            <input
              className="cd-prop-input"
              value={newRefSource}
              onChange={(e) => setNewRefSource(e.target.value)}
              placeholder="Ссылка (опционально)"
            />
            <input
              className="cd-prop-input"
              value={newRefNotes}
              onChange={(e) => setNewRefNotes(e.target.value)}
              placeholder="Заметка"
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="cd-btn ghost" onClick={() => setShowAddRef(false)}>
                Отмена
              </button>
              <button type="submit" className="cd-btn primary">
                Добавить
              </button>
            </div>
          </form>
        </div>
      )}

      {lightbox && (
        <div
          className="cd-lightbox"
          role="dialog"
          aria-label={lightbox.title}
          onPointerDown={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget) setLightbox(null);
          }}
        >
          <button
            type="button"
            className="cd-pill-btn cd-lightbox-close"
            title="Закрыть (Esc)"
            onClick={() => setLightbox(null)}
          >
            <IconClose size={14} />
          </button>
          <img src={lightbox.src} alt={lightbox.title} draggable={false} />
          <div className="cd-lightbox-title">{lightbox.title}</div>
        </div>
      )}

      {toast && <div className="cd-toast">{toast}</div>}
    </div>
  );
};
