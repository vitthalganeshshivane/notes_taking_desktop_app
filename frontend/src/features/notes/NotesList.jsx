import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, Plus, Pin, Star, AlertTriangle, ArrowUpDown, Trash2, RotateCcw } from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore.js';

function formatRelativeDate(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function NotesList({ width, searchInputRef }) {
  const collection = useAppStore((s) => s.collection);
  const selectedFolderId = useAppStore((s) => s.selectedFolderId);
  const selectedTagId = useAppStore((s) => s.selectedTagId);
  const folders = useAppStore((s) => s.folders);
  const tags = useAppStore((s) => s.tags);
  const notes = useAppStore((s) => s.notes);
  const selectedNoteId = useAppStore((s) => s.selectedNoteId);
  const selectNote = useAppStore((s) => s.selectNote);
  const searchQuery = useAppStore((s) => s.searchQuery);
  const setSearchQuery = useAppStore((s) => s.setSearchQuery);
  const sortBy = useAppStore((s) => s.sortBy);
  const sortOrder = useAppStore((s) => s.sortOrder);
  const setSort = useAppStore((s) => s.setSort);
  const createNote = useAppStore((s) => s.createNote);
  const updateNote = useAppStore((s) => s.updateNote);
  const softDeleteNote = useAppStore((s) => s.softDeleteNote);
  const restoreNote = useAppStore((s) => s.restoreNote);
  const permanentDeleteNote = useAppStore((s) => s.permanentDeleteNote);
  const emptyTrash = useAppStore((s) => s.emptyTrash);

  const [contextMenu, setContextMenu] = useState(null);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  const getHeaderTitle = () => {
    if (collection === 'all') return 'All Notes';
    if (collection === 'recent') return 'Recent Notes';
    if (collection === 'favorites') return 'Favorites';
    if (collection === 'pinned') return 'Pinned';
    if (collection === 'archived') return 'Archived';
    if (collection === 'trash') return 'Recently Deleted';
    if (collection === 'folder') {
      return folders.find((f) => f.id === selectedFolderId)?.name || 'Folder';
    }
    if (collection === 'tag') {
      const t = tags.find((tg) => tg.id === selectedTagId);
      return t ? `#${t.name}` : 'Tag';
    }
    return 'Notes';
  };

  return (
    <section
      className="pane pane-list"
      style={{ width }}
      onClick={() => contextMenu && setContextMenu(null)}
    >
      <div className="list-header">
        <div className="list-title-row">
          <div>
            <h2 className="list-title">{getHeaderTitle()}</h2>
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-tertiary)' }}>
              {notes.length} {notes.length === 1 ? 'note' : 'notes'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              className="toolbar-btn"
              style={{ padding: '0 6px' }}
              title="Cycle Sort Order"
              onClick={() => {
                const next =
                  sortBy === 'updated_at'
                    ? 'created_at'
                    : sortBy === 'created_at'
                      ? 'title'
                      : 'updated_at';
                setSort(next, next === 'title' ? 'asc' : 'desc');
              }}
            >
              <ArrowUpDown size={14} />
              <span style={{ fontSize: 11 }}>
                {sortBy === 'updated_at' ? 'Modified' : sortBy === 'created_at' ? 'Created' : 'Title'}
              </span>
            </button>

            {collection === 'trash' ? (
              notes.length > 0 && (
                <button
                  className="toolbar-btn"
                  style={{ color: 'var(--danger)' }}
                  onClick={emptyTrash}
                  title="Empty Trash"
                >
                  <Trash2 size={14} />
                </button>
              )
            ) : (
              <button className="toolbar-btn" onClick={createNote} title="New Note" aria-label="Create Note">
                <Plus size={16} />
              </button>
            )}
          </div>
        </div>

        <div className="search-box">
          <Search size={14} style={{ color: 'var(--text-tertiary)', flexShrink: 0 }} />
          <input
            ref={searchInputRef}
            type="text"
            placeholder="Search notes..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      <div className="notes-scroll">
        {notes.length === 0 ? (
          <div style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--text-tertiary)', fontSize: 13 }}>
            {searchQuery ? 'No matching notes found.' : 'No notes in this view.'}
          </div>
        ) : (
          notes.map((note) => {
            const isSelected = note.id === selectedNoteId;
            return (
              <div
                key={note.id}
                className={`note-row ${isSelected ? 'is-selected' : ''}`}
                draggable
                onDragStart={(e) => e.dataTransfer.setData('text/note-id', note.id)}
                onClick={() => selectNote(note.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  selectNote(note.id);
                  setContextMenu({ x: e.clientX, y: e.clientY, note });
                }}
              >
                <div className="note-row-title">
                  {note.is_conflict_copy && (
                    <AlertTriangle size={13} style={{ color: 'var(--warning)', flexShrink: 0 }} />
                  )}
                  {note.is_pinned && <Pin size={12} style={{ color: 'var(--accent)', flexShrink: 0 }} />}
                  {note.is_favorite && <Star size={12} style={{ color: 'var(--warning)', flexShrink: 0 }} />}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {note.title?.trim() || 'Untitled Note'}
                  </span>
                </div>
                <div className="note-row-snippet">
                  {note.content_text?.trim() || 'No additional text'}
                </div>
                <div className="note-row-meta">
                  <span>{formatRelativeDate(note.updated_at)}</span>
                  {note.tags?.slice(0, 2).map((t) => (
                    <span
                      key={t.id}
                      style={{
                        background: 'var(--bg-hover)',
                        padding: '1px 5px',
                        borderRadius: 4,
                        fontSize: 10.5
                      }}
                    >
                      #{t.name}
                    </span>
                  ))}
                </div>
              </div>
            );
          })
        )}
      </div>

      {contextMenu &&
        createPortal(
          <div
            className="context-menu"
            style={{
              left: Math.min(contextMenu.x, window.innerWidth - 200),
              top: Math.min(contextMenu.y, window.innerHeight - 190)
            }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            {contextMenu.note.deleted_at ? (
              <>
                <button
                  className="context-menu-item"
                  onClick={() => {
                    restoreNote(contextMenu.note.id);
                    setContextMenu(null);
                  }}
                >
                  <RotateCcw size={14} /> Restore Note
                </button>
                <button
                  className="context-menu-item danger"
                  onClick={() => {
                    permanentDeleteNote(contextMenu.note.id);
                    setContextMenu(null);
                  }}
                >
                  <Trash2 size={14} /> Delete Permanently
                </button>
              </>
            ) : (
              <>
                <button
                  className="context-menu-item"
                  onClick={() => {
                    updateNote(contextMenu.note.id, { isPinned: !contextMenu.note.is_pinned });
                    setContextMenu(null);
                  }}
                >
                  {contextMenu.note.is_pinned ? 'Unpin' : 'Pin to Top'}
                </button>
                <button
                  className="context-menu-item"
                  onClick={() => {
                    updateNote(contextMenu.note.id, { isFavorite: !contextMenu.note.is_favorite });
                    setContextMenu(null);
                  }}
                >
                  {contextMenu.note.is_favorite ? 'Remove from Favorites' : 'Add to Favorites'}
                </button>
                <button
                  className="context-menu-item"
                  onClick={() => {
                    updateNote(contextMenu.note.id, { isArchived: !contextMenu.note.is_archived });
                    setContextMenu(null);
                  }}
                >
                  {contextMenu.note.is_archived ? 'Unarchive' : 'Archive'}
                </button>
                <button
                  className="context-menu-item danger"
                  onClick={() => {
                    softDeleteNote(contextMenu.note.id);
                    setContextMenu(null);
                  }}
                >
                  Move to Trash
                </button>
              </>
            )}
          </div>,
          document.body
        )}
    </section>
  );
}
