import React, { useState } from 'react';
import type {
  CommentPin,
  SelectedElementPayload,
  StyleOverrideEntry,
  TokenOverrideEntry,
  ToolMode,
} from '../server/types';
import {
  IconComment,
  IconCopy,
  IconCursor,
  IconHand,
  IconNote,
  IconSendUp,
  IconSparkChat,
  IconText,
} from './icons';

interface Props {
  activeTool: ToolMode;
  openPins: CommentPin[];
  pendingStyles: StyleOverrideEntry[];
  pendingTokens: TokenOverrideEntry[];
  selectedElement: SelectedElementPayload | null;
  onSelectTool: (tool: ToolMode) => void;
  onAddSticky: () => void;
  onSendChat: (customMessage?: string) => void;
  onCopyForAgent: () => void;
}

export const BottomDock: React.FC<Props> = ({
  activeTool,
  openPins,
  pendingStyles,
  pendingTokens,
  selectedElement,
  onSelectTool,
  onAddSticky,
  onSendChat,
  onCopyForAgent,
}) => {
  const [chatOpen, setChatOpen] = useState(false);
  const [prompt, setPrompt] = useState('');

  const totalPendingCount =
    openPins.length +
    pendingStyles.length +
    pendingTokens.reduce((sum, t) => sum + Object.keys(t.tokens).length, 0);

  const canSend = Boolean(prompt.trim() || totalPendingCount > 0 || selectedElement);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    onSendChat(prompt);
    setPrompt('');
    setChatOpen(false);
  };

  const hasContextChips = Boolean(
    selectedElement || openPins.length > 0 || pendingStyles.length > 0
  );

  return (
    <div className="cd-bottom-zone" onPointerDown={(e) => e.stopPropagation()}>
      {chatOpen && (
        <form className="cd-chat-composer" onSubmit={handleSubmit}>
          {hasContextChips && (
            <div className="cd-chat-context-row">
              {selectedElement && (
                <span className="cd-context-chip">
                  {selectedElement.tagName} · {selectedElement.device === 'mobile' ? '390' : '1440'}
                </span>
              )}
              {openPins.length > 0 && (
                <span className="cd-context-chip">Пинов: {openPins.length}</span>
              )}
              {pendingStyles.length > 0 && (
                <span className="cd-context-chip">Стилей: {pendingStyles.length}</span>
              )}
            </div>
          )}

          <div className="cd-chat-input-row">
            <input
              className="cd-chat-bare-input"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                totalPendingCount > 0
                  ? 'Пояснение к правкам (необязательно)…'
                  : selectedElement
                    ? `Что изменить в ${selectedElement.tagName}?`
                    : 'Напишите задачу для чата…'
              }
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Escape') setChatOpen(false);
              }}
            />
            <button
              type="submit"
              className="cd-chat-send-circle"
              disabled={!canSend}
              title="Отправить в чат Antigravity (Enter)"
            >
              <IconSendUp size={15} />
            </button>
          </div>
        </form>
      )}

      <div className="cd-dock">
        <button
          type="button"
          className={`cd-dock-tool ${activeTool === 'select' ? 'active' : ''}`}
          onClick={() => onSelectTool('select')}
          title="Выбор элемента и Properties (V)"
        >
          <IconCursor size={16} />
        </button>

        <button
          type="button"
          className={`cd-dock-tool ${activeTool === 'hand' ? 'active' : ''}`}
          onClick={() => onSelectTool('hand')}
          title="Перемещение по столу (H или зажатый Пробел)"
        >
          <IconHand size={16} />
        </button>

        <button
          type="button"
          className={`cd-dock-tool ${activeTool === 'text' ? 'active' : ''}`}
          onClick={() => onSelectTool('text')}
          title="Редактировать текст прямо на макете (T)"
        >
          <IconText size={16} />
        </button>

        <button
          type="button"
          className="cd-dock-tool"
          onClick={onAddSticky}
          title="Добавить заметку на стол (N)"
        >
          <IconNote size={16} />
        </button>

        <button
          type="button"
          className={`cd-dock-tool ${activeTool === 'comment' ? 'active' : ''}`}
          onClick={() => onSelectTool('comment')}
          title="Оставить пин-комментарий на блоке (C)"
        >
          <IconComment size={16} />
        </button>

        <span className="cd-divider-v" />

        <button
          type="button"
          className="cd-dock-tool"
          onClick={onCopyForAgent}
          disabled={totalPendingCount === 0}
          title={
            totalPendingCount > 0
              ? `Скопировать правки для агента (${totalPendingCount}): открытые пины + Properties + Tweaks одним текстом`
              : 'Скопировать правки для агента — пока нет открытых пинов и правок'
          }
        >
          <IconCopy size={15} />
        </button>

        <button
          type="button"
          className={`cd-dock-chat-btn ${chatOpen ? 'active' : ''} ${
            totalPendingCount > 0 ? 'has-badge' : ''
          }`}
          onClick={() => setChatOpen((v) => !v)}
          title="Отправить правки или сообщение в чат"
        >
          <IconSparkChat size={14} />
          <span>Чат{totalPendingCount > 0 ? ` · ${totalPendingCount}` : ''}</span>
        </button>
      </div>
    </div>
  );
};
