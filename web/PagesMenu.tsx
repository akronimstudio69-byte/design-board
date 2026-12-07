import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ArtifactPreset,
  BoardPage,
  LibraryProjectInfo,
  LibraryProjectStatus,
  TrashedVariantEntry,
  VariantEntry,
} from '../server/types';
import {
  IconArchive,
  IconChevronDown,
  IconClose,
  IconFlask,
  IconFolder,
  IconGrid,
  IconLayers,
  IconPlus,
  IconSingleFrame,
} from './icons';

interface Props {
  projectName: string;
  projectDir: string;
  libraryProjects: LibraryProjectInfo[];
  pages: BoardPage[];
  activePageId: string;
  variants: VariantEntry[];
  trashedVariants: TrashedVariantEntry[];
  viewMode: 'canvas' | 'focus';
  focusedIndex: number;
  pageVariantsCount: number;
  onSwitchProject: (targetProjectDir: string) => void;
  onToggleProjectArchive: (targetProjectDir: string, nextStatus: LibraryProjectStatus) => void;
  onHideProject: (targetProjectDir: string) => void;
  onOpenNewProjectModal: () => void;
  onOpenAddVariantModal: () => void;
  onSwitchPage: (pageId: string) => void;
  onCreatePage: (name: string) => void;
  onDeletePage: (pageId: string) => void;
  onRestoreTrashedVariant: (variantId: string) => void;
  onSetViewMode: (mode: 'canvas' | 'focus') => void;
  onStepFocusedVariant: (delta: number) => void;
}

const renderPageIcon = (icon: BoardPage['icon']) => {
  if (icon === 'lab') return <IconFlask size={14} />;
  if (icon === 'archive') return <IconArchive size={14} />;
  return <IconFolder size={14} />;
};

const shortPresetBadge = (preset?: ArtifactPreset): string => {
  switch (preset) {
    case 'slide-16x9':
      return '16:9';
    case 'social-4x5':
      return '4:5';
    case 'reels-9x16':
      return '9:16';
    case 'component':
      return 'UI';
    case 'mobile-app':
      return 'App';
    case 'youtube-16x9':
      return 'YT';
    case 'custom':
      return 'W×H';
    case 'site':
    default:
      return 'Сайт';
  }
};

export const PagesMenu: React.FC<Props> = ({
  projectName,
  projectDir,
  libraryProjects,
  pages,
  activePageId,
  variants,
  trashedVariants,
  viewMode,
  focusedIndex,
  pageVariantsCount,
  onSwitchProject,
  onToggleProjectArchive,
  onHideProject,
  onOpenNewProjectModal,
  onOpenAddVariantModal,
  onSwitchPage,
  onCreatePage,
  onDeletePage,
  onRestoreTrashedVariant,
  onSetViewMode,
  onStepFocusedVariant,
}) => {
  const [openMenu, setOpenMenu] = useState<'none' | 'projects' | 'pages'>('none');
  const [creating, setCreating] = useState(false);
  const [newPageName, setNewPageName] = useState('');
  const [trashOpen, setTrashOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [expandedArchived, setExpandedArchived] = useState<Record<string, boolean>>({});
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const cur = libraryProjects.find((p) => p.projectDir === projectDir);
    if (!cur) return;
    if (cur.group) {
      const grp = cur.group;
      setExpandedGroups((prev) => (prev[grp] ? prev : { ...prev, [grp]: true }));
    }
    if (cur.status === 'archived') {
      const archKey = cur.group || '__root__';
      setExpandedArchived((prev) => (prev[archKey] ? prev : { ...prev, [archKey]: true }));
    }
  }, [projectDir, libraryProjects]);

  const menuTree = useMemo(() => {
    type TopEntry =
      | { kind: 'project'; project: LibraryProjectInfo }
      | {
          kind: 'group';
          groupName: string;
          active: LibraryProjectInfo[];
          archived: LibraryProjectInfo[];
        };
    const entries: TopEntry[] = [];
    const groupMap = new Map<
      string,
      { kind: 'group'; groupName: string; active: LibraryProjectInfo[]; archived: LibraryProjectInfo[] }
    >();
    const rootArchived: LibraryProjectInfo[] = [];

    for (const proj of libraryProjects) {
      const isArch = proj.status === 'archived';
      if (proj.group) {
        let bucket = groupMap.get(proj.group);
        if (!bucket) {
          bucket = { kind: 'group', groupName: proj.group, active: [], archived: [] };
          groupMap.set(proj.group, bucket);
          entries.push(bucket);
        }
        if (isArch) bucket.archived.push(proj);
        else bucket.active.push(proj);
      } else if (isArch) {
        rootArchived.push(proj);
      } else {
        entries.push({ kind: 'project', project: proj });
      }
    }
    return { entries, rootArchived };
  }, [libraryProjects]);

  const renderProjectRow = (proj: LibraryProjectInfo, dimmed = false) => {
    const isCurrent = proj.projectDir === projectDir;
    const isArchived = proj.status === 'archived';
    return (
      <div
        key={proj.projectDir}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 2,
          opacity: dimmed && !isCurrent ? 0.78 : 1,
        }}
      >
        <button
          type="button"
          className={`cd-dropdown-row ${isCurrent ? 'selected' : ''}`}
          style={{ flex: 1, minWidth: 0 }}
          onClick={() => {
            setOpenMenu('none');
            if (!isCurrent) onSwitchProject(proj.projectDir);
          }}
        >
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 7,
              minWidth: 0,
              overflow: 'hidden',
            }}
          >
            <span
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {proj.title}
            </span>
            <span className="cd-count-tag">{shortPresetBadge(proj.preset)}</span>
          </span>
          {isCurrent && (
            <span style={{ color: '#60a5fa', fontWeight: 700, marginLeft: 6, flexShrink: 0 }}>✓</span>
          )}
        </button>
        <button
          type="button"
          className="cd-pill-btn"
          style={{
            padding: '5px',
            flexShrink: 0,
            color: isArchived ? '#60a5fa' : '#71717a',
          }}
          title={
            isArchived
              ? 'Вернуть из «Закрытых» в активные'
              : 'Перенести проект в «Закрытые»'
          }
          onClick={(e) => {
            e.stopPropagation();
            onToggleProjectArchive(proj.projectDir, isArchived ? 'active' : 'archived');
          }}
        >
          <IconArchive size={12} />
        </button>
        {libraryProjects.length > 1 && (
          <button
            type="button"
            className="cd-pill-btn"
            style={{ padding: '5px', flexShrink: 0, color: '#71717a' }}
            title="Убрать из списка Design-Library (файлы проекта на диске сохранятся)"
            onClick={(e) => {
              e.stopPropagation();
              onHideProject(proj.projectDir);
            }}
          >
            <IconClose size={12} />
          </button>
        )}
      </div>
    );
  };

  useEffect(() => {
    if (openMenu === 'none') return;
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpenMenu('none');
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu('none');
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [openMenu]);

  const activePage = pages.find((p) => p.id === activePageId) || pages[0];

  return (
    <div className="cd-float-topleft" ref={wrapRef}>
      <div className="cd-pill-bar" style={{ position: 'relative' }}>
        {/* CROSS-CHAT PROJECT SWITCHER */}
        <button
          type="button"
          className={`cd-pill-btn ${openMenu === 'projects' ? 'active' : ''}`}
          onClick={() => setOpenMenu((m) => (m === 'projects' ? 'none' : 'projects'))}
          title="Переключить дизайн-проект из общей библиотеки Design-Library"
          style={{ maxWidth: 210 }}
        >
          <IconLayers size={14} />
          <span
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              fontWeight: 600,
              color: '#ededef',
            }}
          >
            {projectName}
          </span>
          <IconChevronDown size={12} />
        </button>

        <span className="cd-divider-v" />

        {/* PAGES INSIDE PROJECT */}
        <button
          type="button"
          className="cd-pill-btn active"
          onClick={() => setOpenMenu((m) => (m === 'pages' ? 'none' : 'pages'))}
          title="Страницы внутри проекта (Main / Lab / Archive)"
        >
          <span className="cd-count-tag">{pageVariantsCount}</span>
          {renderPageIcon(activePage?.icon || 'folder')}
          <span>{activePage?.name || 'Main'}</span>
          <IconChevronDown size={12} />
        </button>

        {/* ADD NEW VARIANT / ARTIFACT FRAME */}
        <button
          type="button"
          className="cd-pill-btn"
          onClick={() => {
            setOpenMenu('none');
            onOpenAddVariantModal();
          }}
          title="Добавить новый макет / слайд / пост на текущую страницу"
        >
          <IconPlus size={14} />
        </button>

        <span className="cd-divider-v" />

        <button
          type="button"
          className={`cd-pill-btn ${viewMode === 'canvas' ? 'blue-active' : ''}`}
          onClick={() => onSetViewMode('canvas')}
          title="Все макеты рядом на столе"
        >
          <IconGrid size={14} />
        </button>
        <button
          type="button"
          className={`cd-pill-btn ${viewMode === 'focus' ? 'blue-active' : ''}`}
          onClick={() => onSetViewMode('focus')}
          title="Фокус на одном выбранном макете"
        >
          <IconSingleFrame size={14} />
        </button>

        {viewMode === 'focus' && pageVariantsCount > 1 && (
          <>
            <span className="cd-divider-v" />
            <button
              type="button"
              className="cd-pill-btn"
              onClick={() => onStepFocusedVariant(-1)}
              title="Предыдущий макет"
            >
              ‹
            </button>
            <span className="cd-count-tag" style={{ padding: '0 4px' }}>
              {focusedIndex + 1}/{pageVariantsCount}
            </span>
            <button
              type="button"
              className="cd-pill-btn"
              onClick={() => onStepFocusedVariant(1)}
              title="Следующий макет"
            >
              ›
            </button>
          </>
        )}
      </div>

      {/* PROJECTS DROPDOWN (outside .cd-pill-bar so overflow-x:auto never clips it on <=740px) */}
      {openMenu === 'projects' && (
          <div
            className="cd-dropdown-menu"
            style={{
              minWidth: 280,
              width: 'min(360px, calc(100vw - 20px))',
              maxWidth: 'calc(100vw - 20px)',
              maxHeight: 'min(72vh, 520px)',
              overflowY: 'auto',
              overflowX: 'hidden',
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div
              style={{
                padding: '4px 9px 6px',
                fontSize: 10.5,
                fontWeight: 600,
                letterSpacing: '0.05em',
                textTransform: 'uppercase',
                color: '#71717a',
              }}
            >
              Библиотека Design-Library
            </div>

            {menuTree.entries.map((entry) => {
              if (entry.kind === 'project') {
                return renderProjectRow(entry.project);
              }
              const { groupName, active, archived } = entry;
              const isExpanded = Boolean(expandedGroups[groupName]);
              const isArchExpanded = Boolean(expandedArchived[groupName]);
              const hasCurrentInside =
                active.some((p) => p.projectDir === projectDir) ||
                archived.some((p) => p.projectDir === projectDir);

              return (
                <div
                  key={`grp-${groupName}`}
                  style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}
                >
                  <button
                    type="button"
                    className={`cd-dropdown-row ${hasCurrentInside && !isExpanded ? 'selected' : ''}`}
                    onClick={() =>
                      setExpandedGroups((prev) => ({ ...prev, [groupName]: !prev[groupName] }))
                    }
                  >
                    <span
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 7,
                        minWidth: 0,
                        fontWeight: 600,
                        color: '#e4e4e7',
                      }}
                    >
                      <span
                        style={{
                          display: 'inline-flex',
                          transform: isExpanded ? 'rotate(0deg)' : 'rotate(-90deg)',
                          transition: 'transform 140ms ease',
                          color: '#8e8e98',
                        }}
                      >
                        <IconChevronDown size={11} />
                      </span>
                      <IconFolder size={13} />
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {groupName}
                      </span>
                      <span className="cd-count-tag">{active.length}</span>
                    </span>
                    {hasCurrentInside && !isExpanded && (
                      <span style={{ color: '#60a5fa', fontWeight: 700, marginLeft: 6 }}>•</span>
                    )}
                  </button>

                  {isExpanded && (
                    <div
                      style={{
                        marginLeft: 13,
                        paddingLeft: 8,
                        borderLeft: '1px solid rgba(255,255,255,0.08)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 2,
                        minWidth: 0,
                      }}
                    >
                      {active.map((proj) => renderProjectRow(proj))}

                      {archived.length > 0 && (
                        <div
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 2,
                            marginTop: 2,
                            minWidth: 0,
                          }}
                        >
                          <button
                            type="button"
                            className="cd-dropdown-row"
                            style={{ color: '#8e8e98', fontSize: 11.5, padding: '5px 8px' }}
                            onClick={() =>
                              setExpandedArchived((prev) => ({
                                ...prev,
                                [groupName]: !prev[groupName],
                              }))
                            }
                          >
                            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  transform: isArchExpanded ? 'rotate(0deg)' : 'rotate(-90deg)',
                                  transition: 'transform 140ms ease',
                                }}
                              >
                                <IconChevronDown size={11} />
                              </span>
                              <IconArchive size={12} />
                              <span>Закрытые</span>
                              <span className="cd-count-tag">{archived.length}</span>
                            </span>
                          </button>

                          {isArchExpanded && (
                            <div
                              style={{
                                marginLeft: 10,
                                paddingLeft: 7,
                                borderLeft: '1px dashed rgba(255,255,255,0.08)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 2,
                                minWidth: 0,
                              }}
                            >
                              {archived.map((proj) => renderProjectRow(proj, true))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {menuTree.rootArchived.length > 0 && (
              <div style={{ display: 'grid', gap: 2, marginTop: 2 }}>
                <button
                  type="button"
                  className="cd-dropdown-row"
                  style={{ color: '#8e8e98', fontSize: 11.5 }}
                  onClick={() =>
                    setExpandedArchived((prev) => ({ ...prev, __root__: !prev.__root__ }))
                  }
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span
                      style={{
                        display: 'inline-flex',
                        transform: expandedArchived.__root__ ? 'rotate(0deg)' : 'rotate(-90deg)',
                        transition: 'transform 140ms ease',
                      }}
                    >
                      <IconChevronDown size={11} />
                    </span>
                    <IconArchive size={12} />
                    <span>Закрытые</span>
                    <span className="cd-count-tag">{menuTree.rootArchived.length}</span>
                  </span>
                </button>
                {expandedArchived.__root__ && (
                  <div
                    style={{
                      marginLeft: 13,
                      paddingLeft: 8,
                      borderLeft: '1px dashed rgba(255,255,255,0.08)',
                      display: 'grid',
                      gap: 2,
                    }}
                  >
                    {menuTree.rootArchived.map((proj) => renderProjectRow(proj, true))}
                  </div>
                )}
              </div>
            )}

            <div className="cd-dropdown-sep" />

            <button
              type="button"
              className="cd-dropdown-row"
              style={{ color: '#e4e4e7', fontWeight: 500 }}
              onClick={() => {
                setOpenMenu('none');
                onOpenNewProjectModal();
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <IconPlus size={13} />
                <span>Новый проект в библиотеке…</span>
              </span>
            </button>
          </div>
        )}

        {/* PAGES DROPDOWN */}
        {openMenu === 'pages' && (
          <div className="cd-dropdown-menu" onPointerDown={(e) => e.stopPropagation()}>
            {pages.map((p) => {
              const count = variants.filter((v) => v.pageId === p.id).length;
              const isSelected = p.id === activePageId;
              return (
                <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <button
                    type="button"
                    className={`cd-dropdown-row ${isSelected ? 'selected' : ''}`}
                    onClick={() => {
                      onSwitchPage(p.id);
                      setOpenMenu('none');
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {renderPageIcon(p.icon)}
                      <span>{p.name}</span>
                      <span className="cd-count-tag">({count})</span>
                    </span>
                    {isSelected && <span style={{ color: '#60a5fa', fontWeight: 700 }}>✓</span>}
                  </button>
                  {p.id !== 'main' && pages.length > 1 && (
                    <button
                      type="button"
                      className="cd-pill-btn"
                      style={{ padding: '5px' }}
                      title="Удалить страницу (макеты сохранятся в Archive)"
                      onClick={() => onDeletePage(p.id)}
                    >
                      <IconClose size={12} />
                    </button>
                  )}
                </div>
              );
            })}

            <div className="cd-dropdown-sep" />

            {creating ? (
              <form
                style={{ display: 'flex', gap: 4, padding: '4px 2px' }}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newPageName.trim()) return;
                  onCreatePage(newPageName.trim());
                  setNewPageName('');
                  setCreating(false);
                  setOpenMenu('none');
                }}
              >
                <input
                  className="cd-prop-input"
                  value={newPageName}
                  onChange={(e) => setNewPageName(e.target.value)}
                  placeholder="Название страницы…"
                  autoFocus
                />
                <button type="submit" className="cd-btn primary" style={{ padding: '4px 8px' }}>
                  +
                </button>
              </form>
            ) : (
              <button
                type="button"
                className="cd-dropdown-row"
                style={{ color: '#9898a0' }}
                onClick={() => setCreating(true)}
              >
                <span>+ Новая страница</span>
              </button>
            )}

            {trashedVariants.length > 0 && (
              <>
                <div className="cd-dropdown-sep" />
                <button
                  type="button"
                  className="cd-dropdown-row"
                  style={{ color: '#9898a0', fontSize: 11.5 }}
                  onClick={() => setTrashOpen((v) => !v)}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span
                      style={{
                        display: 'inline-flex',
                        transform: trashOpen ? 'rotate(0deg)' : 'rotate(-90deg)',
                        transition: 'transform 140ms ease',
                      }}
                    >
                      <IconChevronDown size={11} />
                    </span>
                    <IconArchive size={12} />
                    <span>Корзина проекта</span>
                    <span className="cd-count-tag">({trashedVariants.length})</span>
                  </span>
                </button>
                {trashOpen && (
                  <div
                    style={{
                      marginLeft: 10,
                      paddingLeft: 8,
                      borderLeft: '1px dashed rgba(255,255,255,0.1)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 3,
                      maxWidth: 260,
                    }}
                  >
                    {trashedVariants.map((item) => (
                      <div
                        key={item.variant.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                          padding: '3px 4px',
                        }}
                      >
                        <span
                          style={{
                            fontSize: 11.5,
                            color: '#b4b4bc',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            minWidth: 0,
                          }}
                          title={`${item.variant.id} · ${item.variant.title}`}
                        >
                          {item.variant.id} · {item.variant.title}
                        </span>
                        <button
                          type="button"
                          className="cd-btn ghost"
                          style={{
                            padding: '3px 7px',
                            fontSize: 11,
                            color: '#60a5fa',
                            flexShrink: 0,
                          }}
                          onClick={() => {
                            onRestoreTrashedVariant(item.variant.id);
                            setOpenMenu('none');
                          }}
                        >
                          ↺ Вернуть
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
    </div>
  );
};
