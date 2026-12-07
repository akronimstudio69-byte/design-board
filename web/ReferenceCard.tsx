import React, { useEffect, useRef, useState } from 'react';
import type { ReferenceEntry, StickyEntry } from '../server/types';
import { IconClose, IconExternal } from './icons';

interface RefProps {
  reference: ReferenceEntry;
  serverOrigin: string;
  getBoardScale: () => number;
  onStartDrag: (e: React.PointerEvent, refItem: ReferenceEntry) => void;
  onUpdate: (id: string, patch: { title?: string; notes?: string; width?: number }) => void;
  onDelete: (id: string) => void;
  onOpenUrl: (url: string) => void;
  selected: boolean;
  onSelect: (id: string) => void;
  onOpenLightbox: (src: string, title: string) => void;
}

const isEditableTarget = (t: EventTarget | null) =>
  t instanceof HTMLElement && Boolean(t.closest('input, textarea, button, a, .cd-resize-grip'));

export const ReferenceCard: React.FC<RefProps> = ({
  reference,
  serverOrigin,
  getBoardScale,
  onStartDrag,
  onUpdate,
  onDelete,
  onOpenUrl,
  selected,
  onSelect,
  onOpenLightbox,
}) => {
  const cardRef = useRef<HTMLElement | null>(null);
  const [isRenaming, setIsRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState(reference.title);
  const [notesDraft, setNotesDraft] = useState(reference.notes || '');
  const [notesFocused, setNotesFocused] = useState(false);
  const cancelRenameRef = useRef(false);
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  // Keep drafts in sync with the manifest (⌘Z / ⌘⇧Z / SSE) while the field is not being edited
  useEffect(() => {
    if (!isRenaming) setTitleDraft(reference.title);
  }, [reference.title, isRenaming]);
  useEffect(() => {
    if (!notesFocused) setNotesDraft(reference.notes || '');
  }, [reference.notes, notesFocused]);
  useEffect(() => {
    if (isRenaming && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [isRenaming]);

  const commitTitle = () => {
    if (cancelRenameRef.current) {
      cancelRenameRef.current = false;
      return;
    }
    const v = titleDraft.trim() || 'Референс';
    setIsRenaming(false);
    if (v !== reference.title) onUpdate(reference.id, { title: v });
    else setTitleDraft(reference.title);
  };
  const imgSrc = reference.imageUrl
    ? reference.imageUrl.startsWith('http')
      ? reference.imageUrl
      : `${serverOrigin}${reference.imageUrl}`
    : '';
  const cardWidth = reference.width || 420;

  const handleResizeStart = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startW = cardWidth;
    let nextW = startW;

    const onMove = (ev: PointerEvent) => {
      const s = Math.max(0.05, getBoardScale());
      nextW = Math.min(960, Math.max(240, Math.round(startW + (ev.clientX - startX) / s)));
      if (cardRef.current) {
        cardRef.current.style.width = `${nextW}px`;
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (nextW !== startW) onUpdate(reference.id, { width: nextW });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <aside
      ref={cardRef}
      className={`cd-ref-card ${selected ? 'selected' : ''}`}
      style={{ left: reference.x, top: reference.y, width: cardWidth }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.button !== 0) return;
        onSelect(reference.id);
        // Drag the whole card (header + picture); fields, buttons and the grip keep their own behaviour
        if (!isEditableTarget(e.target)) onStartDrag(e, reference);
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          cursor: 'grab',
        }}
      >
        {isRenaming ? (
          <input
            ref={renameInputRef}
            className="cd-ref-title-input"
            value={titleDraft}
            placeholder="Название референса…"
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                (e.target as HTMLInputElement).blur();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                cancelRenameRef.current = true;
                setTitleDraft(reference.title);
                setIsRenaming(false);
              }
            }}
          />
        ) : (
          <div
            className="cd-ref-title"
            title="Двойной клик — переименовать (Enter — сохранить, Esc — отмена)"
            onDoubleClick={(e) => {
              e.stopPropagation();
              cancelRenameRef.current = false;
              setTitleDraft(reference.title);
              setIsRenaming(true);
            }}
          >
            {reference.title || 'Референс'}
          </div>
        )}
        <div style={{ display: 'flex', gap: 2 }} onPointerDown={(e) => e.stopPropagation()}>
          {reference.sourceUrl && (
            <button
              type="button"
              className="cd-btn ghost"
              style={{ padding: '4px 5px' }}
              title="Открыть источник"
              onClick={() => onOpenUrl(reference.sourceUrl!)}
            >
              <IconExternal size={13} />
            </button>
          )}
          <button
            type="button"
            className="cd-btn ghost"
            style={{ padding: '4px 5px' }}
            title="Удалить референс"
            onClick={() => onDelete(reference.id)}
          >
            <IconClose size={13} />
          </button>
        </div>
      </div>

      {imgSrc && (
        <img
          className="cd-ref-img"
          src={imgSrc}
          alt={reference.title}
          loading="lazy"
          draggable={false}
          title="Двойной клик — открыть крупно"
          onDoubleClick={(e) => {
            e.stopPropagation();
            onOpenLightbox(imgSrc, reference.title);
          }}
        />
      )}

      <textarea
        className="cd-ref-notes-input"
        value={notesDraft}
        placeholder="Добавить подпись или что берём отсюда…"
        rows={notesDraft ? Math.min(5, Math.max(2, Math.ceil(notesDraft.length / 46))) : 1}
        onChange={(e) => setNotesDraft(e.target.value)}
        onFocus={() => setNotesFocused(true)}
        onInput={(e) => {
          const ta = e.currentTarget;
          ta.style.height = 'auto';
          ta.style.height = `${ta.scrollHeight}px`;
        }}
        onKeyDown={(e) => e.stopPropagation()}
        onBlur={(e) => {
          setNotesFocused(false);
          const val = e.target.value.trim();
          if (val !== (reference.notes || '')) onUpdate(reference.id, { notes: val });
        }}
      />

      <div className="cd-resize-grip" onPointerDown={handleResizeStart} title="Потяните, чтобы изменить размер">
        <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1.4">
          <path d="M9 3L3 9M9 6.5L6.5 9" />
        </svg>
      </div>
    </aside>
  );
};

interface StickyProps {
  sticky: StickyEntry;
  getBoardScale: () => number;
  onStartDrag: (e: React.PointerEvent, s: StickyEntry) => void;
  onUpdate: (
    id: string,
    patch: { text?: string; color?: StickyEntry['color']; width?: number; height?: number }
  ) => void;
  onDelete: (id: string) => void;
  selected: boolean;
  onSelect: (id: string) => void;
}

export const StickyCard: React.FC<StickyProps> = ({
  sticky,
  getBoardScale,
  onStartDrag,
  onUpdate,
  onDelete,
  selected,
  onSelect,
}) => {
  const cardRef = useRef<HTMLElement | null>(null);
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const w = sticky.width || 260;
  const h = sticky.height || 150;
  const [textDraft, setTextDraft] = useState(sticky.text);
  const [textFocused, setTextFocused] = useState(false);

  // Keep the textarea in sync with the manifest (⌘Z / ⌘⇧Z / SSE) while it is not being edited
  useEffect(() => {
    if (!textFocused) setTextDraft(sticky.text);
  }, [sticky.text, textFocused]);

  useEffect(() => {
    if (sticky.text === '' && taRef.current) {
      taRef.current.focus();
    }
  }, [sticky.id, sticky.text]);

  const handleResizeStart = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    let nextW = w;
    let nextH = h;

    const onMove = (ev: PointerEvent) => {
      const s = Math.max(0.05, getBoardScale());
      nextW = Math.max(190, Math.round(w + (ev.clientX - startX) / s));
      nextH = Math.max(120, Math.round(h + (ev.clientY - startY) / s));
      if (cardRef.current) {
        cardRef.current.style.width = `${nextW}px`;
        cardRef.current.style.height = `${nextH}px`;
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      // React renders `minHeight` — move the dragged size there so ⌘Z can shrink the card back
      if (cardRef.current) {
        cardRef.current.style.removeProperty('height');
        cardRef.current.style.minHeight = `${nextH}px`;
      }
      if (nextW !== w || nextH !== h) onUpdate(sticky.id, { width: nextW, height: nextH });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <aside
      ref={cardRef}
      className={`cd-sticky ${sticky.color} ${selected ? 'selected' : ''}`}
      style={{ left: sticky.x, top: sticky.y, width: w, minHeight: h }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.button !== 0) return;
        onSelect(sticky.id);
        if (!isEditableTarget(e.target)) onStartDrag(e, sticky);
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          cursor: 'grab',
        }}
      >
        <div
          style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {(
            [
              ['amber', '#eab308'],
              ['slate', '#3f3f46'],
              ['coral', '#fb7185'],
            ] as const
          ).map(([col, hex]) => (
            <button
              key={col}
              type="button"
              onClick={() => onUpdate(sticky.id, { color: col })}
              title="Цвет заметки"
              style={{
                width: 11,
                height: 11,
                borderRadius: '50%',
                border: sticky.color === col ? '1.5px solid currentColor' : '1px solid rgba(0,0,0,0.2)',
                background: hex,
                cursor: 'pointer',
                padding: 0,
              }}
            />
          ))}
        </div>
        <button
          type="button"
          style={{
            border: 'none',
            background: 'transparent',
            color: 'inherit',
            cursor: 'pointer',
            opacity: 0.6,
            padding: 2,
            display: 'flex',
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => onDelete(sticky.id)}
          title="Удалить заметку"
        >
          <IconClose size={12} />
        </button>
      </div>

      <textarea
        ref={taRef}
        className="cd-sticky-textarea"
        value={textDraft}
        placeholder="Напишите заметку…"
        onChange={(e) => setTextDraft(e.target.value)}
        onFocus={() => setTextFocused(true)}
        onKeyDown={(e) => e.stopPropagation()}
        onInput={(e) => {
          const ta = e.currentTarget;
          if (ta.scrollHeight > ta.clientHeight && cardRef.current) {
            cardRef.current.style.minHeight = `${ta.scrollHeight + 48}px`;
          }
        }}
        onBlur={(e) => {
          setTextFocused(false);
          if (e.target.value !== sticky.text) onUpdate(sticky.id, { text: e.target.value });
        }}
      />

      <div className="cd-resize-grip" onPointerDown={handleResizeStart} title="Потяните за уголок, чтобы расширить">
        <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1.4">
          <path d="M9 3L3 9M9 6.5L6.5 9" />
        </svg>
      </div>
    </aside>
  );
};
