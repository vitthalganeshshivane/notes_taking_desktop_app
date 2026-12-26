import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FileText,
  Clock,
  Star,
  Pin,
  Archive,
  Trash2,
  Folder,
  FolderPlus,
  ChevronRight,
  ChevronDown,
  Hash,
  Plus,
  Settings,
  User
} from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore.js';

export function Sidebar({ width }) {
  const collection = useAppStore((s) => s.collection);
  const selectedFolderId = useAppStore((s) => s.selectedFolderId);
  const selectedTagId = useAppStore((s) => s.selectedTagId);
  const selectCollection = useAppStore((s) => s.selectCollection);
  const counts = useAppStore((s) => s.counts);
  const folders = useAppStore((s) => s.folders);
  const tags = useAppStore((s) => s.tags);
  const createFolder = useAppStore((s) => s.createFolder);
  const renameFolder = useAppStore((s) => s.renameFolder);
  const deleteFolder = useAppStore((s) => s.deleteFolder);
  const createTag = useAppStore((s) => s.createTag);
  const deleteTag = useAppStore((s) => s.deleteTag);
  const updateNote = useAppStore((s) => s.updateNote);
  const openSettings = useAppStore((s) => s.openSettings);
  const syncStatus = useAppStore((s) => s.syncStatus);

  const [expandedFolders, setExpandedFolders] = useState({});
  const [creatingFolderParent, setCreatingFolderParent] = useState(undefined);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingId, setRenamingId] = useState(null);
  const [renameValue, setRenameValue] = useState('');
  const [creatingTag, setCreatingTag] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [dragOverFolderId, setDragOverFolderId] = useState(null);
  const [contextMenu, setContextMenu] = useState(null);
  const [confirmDeleteFolder, setConfirmDeleteFolder] = useState(null);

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

  const smartItems = [
    { id: 'all', label: 'All Notes', icon: FileText, count: counts.all },
    { id: 'recent', label: 'Recent Notes', icon: Clock },
    { id: 'favorites', label: 'Favorites', icon: Star, count: counts.favorites },
    { id: 'pinned', label: 'Pinned', icon: Pin, count: counts.pinned },
    { id: 'archived', label: 'Archived', icon: Archive, count: counts.archived },
    { id: 'trash', label: 'Recently Deleted', icon: Trash2, count: counts.trash }
  ];

  const handleCreateFolderSubmit = async (e) => {
    e.preventDefault();
    if (newFolderName.trim()) {
      await createFolder(newFolderName.trim(), creatingFolderParent ?? null);
    }
    setCreatingFolderParent(undefined);
    setNewFolderName('');
  };

  const handleRenameSubmit = async (e) => {
    e.preventDefault();
    if (renamingId && renameValue.trim()) {
      await renameFolder(renamingId, renameValue.trim());
    }
    setRenamingId(null);
    setRenameValue('');
  };

  const handleCreateTagSubmit = async (e) => {
    e.preventDefault();
    if (newTagName.trim()) {
      await createTag(newTagName.trim());
    }
    setCreatingTag(false);
    setNewTagName('');
  };

  const renderFolderTree = (parentId = null, depth = 0) => {
    const children = folders.filter((f) => (f.parent_id || null) === parentId);
    return children.map((folder) => {
      const hasChildren = folders.some((f) => f.parent_id === folder.id);
      const isExpanded = expandedFolders[folder.id] ?? true;
      const isSelected = collection === 'folder' && selectedFolderId === folder.id;

      return (
        <div key={folder.id}>
          {renamingId === folder.id ? (
            <form onSubmit={handleRenameSubmit} style={{ padding: `2px 8px 2px ${10 + depth * 14}px` }}>
              <input
                autoFocus
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onBlur={handleRenameSubmit}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setRenamingId(null);
                    setRenameValue('');
                  }
                }}
                style={{
                  width: '100%',
                  padding: '4px 7px',
                  borderRadius: 6,
                  border: '1px solid var(--accent)',
                  background: 'var(--bg-elevated)',
                  fontSize: 'var(--text-sm)',
                  outline: 'none'
                }}
              />
            </form>
          ) : (
            <button
              className={`sidebar-item ${isSelected ? 'is-selected' : ''} ${dragOverFolderId === folder.id ? 'is-drop-target' : ''}`}
              style={{ paddingLeft: `${10 + depth * 14}px` }}
              onClick={() => selectCollection('folder', { folderId: folder.id })}
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu({ x: e.clientX, y: e.clientY, type: 'folder', item: folder });
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverFolderId(folder.id);
              }}
              onDragLeave={() => setDragOverFolderId(null)}
              onDrop={async (e) => {
                e.preventDefault();
                setDragOverFolderId(null);
                const noteId = e.dataTransfer.getData('text/note-id');
                if (noteId) {
                  await updateNote(noteId, { folderId: folder.id });
                }
              }}
            >
              {hasChildren ? (
                <span
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpandedFolders((prev) => ({ ...prev, [folder.id]: !isExpanded }));
                  }}
                  style={{ display: 'inline-flex', alignItems: 'center' }}
                >
                  {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                </span>
              ) : (
                <span style={{ width: 13 }} />
              )}
              <Folder size={15} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {folder.name}
              </span>
              {folder.note_count > 0 && <span className="count-badge">{folder.note_count}</span>}
            </button>
          )}
          {hasChildren && isExpanded && renderFolderTree(folder.id, depth + 1)}
        </div>
      );
    });
  };

  return (
    <aside
      className="pane pane-sidebar"
      style={{ width }}
      onClick={() => contextMenu && setContextMenu(null)}
    >
      <div className="sidebar-scroll">
        <div className="sidebar-section-label">
          <span>Library</span>
        </div>
        {smartItems.map((item) => {
          const Icon = item.icon;
          const isSelected = collection === item.id;
          return (
            <button
              key={item.id}
              className={`sidebar-item ${isSelected ? 'is-selected' : ''}`}
              onClick={() => selectCollection(item.id)}
            >
              <Icon size={15} />
              <span>{item.label}</span>
              {item.count > 0 && <span className="count-badge">{item.count}</span>}
            </button>
          );
        })}

        <div className="sidebar-section-label" style={{ marginTop: 10 }}>
          <span>Folders</span>
          <button
            onClick={() => {
              setCreatingFolderParent(null);
              setNewFolderName('');
            }}
            title="New Folder"
            aria-label="New Folder"
            style={{ color: 'var(--text-secondary)', display: 'inline-flex' }}
          >
            <FolderPlus size={14} />
          </button>
        </div>

        {creatingFolderParent !== undefined && (
          <form onSubmit={handleCreateFolderSubmit} style={{ padding: '4px 8px' }}>
            <input
              autoFocus
              placeholder="Folder name..."
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onBlur={() => {
                if (!newFolderName.trim()) setCreatingFolderParent(undefined);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setCreatingFolderParent(undefined);
              }}
              style={{
                width: '100%',
                padding: '5px 8px',
                borderRadius: 6,
                border: '1px solid var(--accent)',
                background: 'var(--bg-elevated)',
                fontSize: 'var(--text-sm)',
                outline: 'none'
              }}
            />
          </form>
        )}

        {renderFolderTree(null, 0)}

        <div className="sidebar-section-label" style={{ marginTop: 10 }}>
          <span>Tags</span>
          <button
            onClick={() => {
              setCreatingTag(true);
              setNewTagName('');
            }}
            title="New Tag"
            aria-label="New Tag"
            style={{ color: 'var(--text-secondary)', display: 'inline-flex' }}
          >
            <Plus size={14} />
          </button>
        </div>

        {creatingTag && (
          <form onSubmit={handleCreateTagSubmit} style={{ padding: '4px 8px' }}>
            <input
              autoFocus
              placeholder="Tag name..."
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              onBlur={() => {
                if (!newTagName.trim()) setCreatingTag(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setCreatingTag(false);
              }}
              style={{
                width: '100%',
                padding: '5px 8px',
                borderRadius: 6,
                border: '1px solid var(--accent)',
                background: 'var(--bg-elevated)',
                fontSize: 'var(--text-sm)',
                outline: 'none'
              }}
            />
          </form>
        )}

        {tags.map((tag) => {
          const isSelected = collection === 'tag' && selectedTagId === tag.id;
          return (
            <button
              key={tag.id}
              className={`sidebar-item ${isSelected ? 'is-selected' : ''}`}
              onClick={() => selectCollection('tag', { tagId: tag.id })}
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu({ x: e.clientX, y: e.clientY, type: 'tag', item: tag });
              }}
            >
              <Hash size={14} style={{ color: tag.color || 'var(--accent)' }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {tag.name}
              </span>
              {tag.note_count > 0 && <span className="count-badge">{tag.note_count}</span>}
            </button>
          );
        })}
      </div>

      <div style={{ padding: '8px', borderTop: '1px solid var(--border-hairline)', display: 'flex', flexDirection: 'column', gap: 2 }}>
        <button
          className="sidebar-item"
          onClick={() => openSettings('sync')}
          title={syncStatus.connected ? `Signed in as ${syncStatus.account?.email}` : 'Sign in for Cloud Sync'}
        >
          {syncStatus.connected ? (
            <span
              style={{
                width: 22,
                height: 22,
                borderRadius: '50%',
                background: 'var(--accent)',
                color: '#fff',
                fontSize: 11,
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              {(syncStatus.account?.display_name || syncStatus.account?.email || 'U').slice(0, 2).toUpperCase()}
            </span>
          ) : (
            <User size={15} />
          )}
          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
            <span style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {syncStatus.connected ? (syncStatus.account?.display_name || syncStatus.account?.email) : 'Local Account'}
            </span>
            <span style={{ fontSize: 10.5, color: 'var(--text-tertiary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {syncStatus.connected ? syncStatus.account?.email : 'Sign in to sync'}
            </span>
          </div>
        </button>

        <button className="sidebar-item" onClick={() => openSettings('appearance')}>
          <Settings size={15} />
          <span>Settings</span>
        </button>
      </div>

      {contextMenu &&
        createPortal(
          <div
            className="context-menu"
            style={{
              left: Math.min(contextMenu.x, window.innerWidth - 200),
              top: Math.min(contextMenu.y, window.innerHeight - 160)
            }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            {contextMenu.type === 'folder' && (
              <>
                <button
                  className="context-menu-item"
                  onClick={() => {
                    setCreatingFolderParent(contextMenu.item.id);
                    setNewFolderName('');
                    setContextMenu(null);
                  }}
                >
                  New Subfolder
                </button>
                <button
                  className="context-menu-item"
                  onClick={() => {
                    setRenamingId(contextMenu.item.id);
                    setRenameValue(contextMenu.item.name);
                    setContextMenu(null);
                  }}
                >
                  Rename Folder
                </button>
                <button
                  className="context-menu-item danger"
                  onClick={() => {
                    setConfirmDeleteFolder(contextMenu.item);
                    setContextMenu(null);
                  }}
                >
                  Delete Folder
                </button>
              </>
            )}
            {contextMenu.type === 'tag' && (
              <button
                className="context-menu-item danger"
                onClick={async () => {
                  await deleteTag(contextMenu.item.id);
                  setContextMenu(null);
                }}
              >
                Delete Tag
              </button>
            )}
          </div>,
          document.body
        )}

      {confirmDeleteFolder && (
        <div className="modal-backdrop" onClick={() => setConfirmDeleteFolder(null)}>
          <div className="modal-card" style={{ width: 380, padding: 20 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 8px', fontSize: 16 }}>Delete "{confirmDeleteFolder.name}"?</h3>
            <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Notes inside this folder will be moved safely to All Notes and will not be deleted.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="btn-secondary" onClick={() => setConfirmDeleteFolder(null)}>
                Cancel
              </button>
              <button
                className="btn-danger"
                onClick={async () => {
                  await deleteFolder(confirmDeleteFolder.id);
                  setConfirmDeleteFolder(null);
                }}
              >
                Delete Folder
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
