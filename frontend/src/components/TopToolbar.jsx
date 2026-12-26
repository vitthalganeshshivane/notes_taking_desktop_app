import React from 'react';
import {
  PanelLeft,
  Columns2,
  SquarePen,
  Pin,
  Star,
  Archive,
  Trash2,
  Type,
  Search,
  Cloud,
  CloudOff,
  Settings,
  Sparkles,
  FileText,
  PenTool,
  Lock,
  Unlock,
  Minus,
  Square,
  Copy,
  X
} from 'lucide-react';
import { useAppStore } from '../stores/useAppStore.js';

export function TopToolbar() {
  const platform = useAppStore((s) => s.platform);
  const isMaximized = useAppStore((s) => s.isMaximized);
  const preferences = useAppStore((s) => s.preferences);
  const setPreference = useAppStore((s) => s.setPreference);
  const activeNote = useAppStore((s) => s.activeNote);
  const createNote = useAppStore((s) => s.createNote);
  const workspaceMode = useAppStore((s) => s.workspaceMode);
  const setWorkspaceMode = useAppStore((s) => s.setWorkspaceMode);
  const createWhiteboard = useAppStore((s) => s.createWhiteboard);
  const updateNote = useAppStore((s) => s.updateNote);
  const softDeleteNote = useAppStore((s) => s.softDeleteNote);
  const showFormatBar = useAppStore((s) => s.showFormatBar);
  const setShowFormatBar = useAppStore((s) => s.setShowFormatBar);
  const findOpen = useAppStore((s) => s.findOpen);
  const setFindOpen = useAppStore((s) => s.setFindOpen);
  const syncStatus = useAppStore((s) => s.syncStatus);
  const triggerSync = useAppStore((s) => s.triggerSync);
  const openSettings = useAppStore((s) => s.openSettings);
  const toggleItemLock = useAppStore((s) => s.toggleItemLock);
  const vaultStatus = useAppStore((s) => s.vaultStatus);
  const lockVault = useAppStore((s) => s.lockVault);

  const isMac = platform === 'darwin';
  const nextTheme = preferences.designLanguage === 'liquid-glass' ? 'sequoia' : 'liquid-glass';

  return (
    <header className="top-toolbar" data-tauri-drag-region style={{ paddingLeft: isMac ? '78px' : '12px' }}>
      <div className="toolbar-group">
        {workspaceMode === 'notes' && (
          <button
            className={`toolbar-btn ${!preferences.sidebarCollapsed ? 'is-active' : ''}`}
            onClick={() => setPreference('sidebarCollapsed', !preferences.sidebarCollapsed)}
            title="Toggle Sidebar (Ctrl+\)"
            aria-label="Toggle Sidebar"
          >
            <PanelLeft size={16} />
          </button>
        )}

        <button
          className={`toolbar-btn ${!preferences.notesListCollapsed ? 'is-active' : ''}`}
          onClick={() => setPreference('notesListCollapsed', !preferences.notesListCollapsed)}
          title="Toggle List Panel (Ctrl+Shift+\)"
          aria-label="Toggle Notes List"
        >
          <Columns2 size={16} />
        </button>

        <div
          style={{
            display: 'inline-flex',
            background: 'var(--bg-input)',
            borderRadius: 'var(--control-radius)',
            padding: 2,
            gap: 2
          }}
        >
          <button
            className={`toolbar-btn ${workspaceMode === 'notes' ? 'is-active' : ''}`}
            style={{ height: 24, padding: '0 10px' }}
            onClick={() => setWorkspaceMode('notes')}
          >
            <FileText size={13} />
            <span>Notes</span>
          </button>
          <button
            className={`toolbar-btn ${workspaceMode === 'whiteboards' ? 'is-active' : ''}`}
            style={{ height: 24, padding: '0 10px' }}
            onClick={() => setWorkspaceMode('whiteboards')}
          >
            <PenTool size={13} />
            <span>Whiteboards</span>
          </button>
        </div>

        <button
          className="toolbar-btn"
          onClick={workspaceMode === 'notes' ? createNote : createWhiteboard}
          title={workspaceMode === 'notes' ? 'New Note (Ctrl+N)' : 'New Whiteboard'}
          aria-label={workspaceMode === 'notes' ? 'New Note' : 'New Whiteboard'}
        >
          <SquarePen size={16} />
          <span className="toolbar-label">{workspaceMode === 'notes' ? 'New Note' : 'New Board'}</span>
        </button>
      </div>

      <div className="toolbar-group">
        {workspaceMode === 'notes' && activeNote && !activeNote.deleted_at && (
          <>
            <button
              className={`toolbar-btn ${activeNote.is_pinned ? 'is-active' : ''}`}
              onClick={() => updateNote(activeNote.id, { isPinned: !activeNote.is_pinned })}
              title={activeNote.is_pinned ? 'Unpin Note' : 'Pin Note'}
              aria-label="Pin Note"
            >
              <Pin size={15} />
            </button>
            <button
              className={`toolbar-btn ${activeNote.is_favorite ? 'is-active' : ''}`}
              onClick={() => updateNote(activeNote.id, { isFavorite: !activeNote.is_favorite })}
              title={activeNote.is_favorite ? 'Remove from Favorites' : 'Add to Favorites'}
              aria-label="Favorite Note"
            >
              <Star size={15} />
            </button>
            <button
              className={`toolbar-btn ${activeNote.is_archived ? 'is-active' : ''}`}
              onClick={() => updateNote(activeNote.id, { isArchived: !activeNote.is_archived })}
              title={activeNote.is_archived ? 'Unarchive Note' : 'Archive Note'}
              aria-label="Archive Note"
            >
              <Archive size={15} />
            </button>
            <button
              className="toolbar-btn"
              onClick={() => softDeleteNote(activeNote.id)}
              title="Move to Recently Deleted"
              aria-label="Delete Note"
            >
              <Trash2 size={15} />
            </button>
            <button
              className={`toolbar-btn ${activeNote.is_encrypted ? 'is-active' : ''}`}
              onClick={() => toggleItemLock('note', activeNote.id, !activeNote.is_encrypted)}
              title={activeNote.is_encrypted ? 'Remove Note Encryption' : 'Encrypt Note with Password'}
              aria-label="Encrypt Note"
            >
              {activeNote.is_encrypted ? <Lock size={15} /> : <Unlock size={15} />}
            </button>
            <div style={{ width: 1, height: 18, background: 'var(--border-hairline)', margin: '0 2px' }} />
            <button
              className={`toolbar-btn ${showFormatBar ? 'is-active' : ''}`}
              onClick={() => setShowFormatBar(!showFormatBar)}
              title="Toggle Formatting Bar"
              aria-label="Toggle Formatting Bar"
            >
              <Type size={15} />
            </button>
            <button
              className={`toolbar-btn ${findOpen ? 'is-active' : ''}`}
              onClick={() => setFindOpen(!findOpen)}
              title="Find & Replace (Ctrl+F)"
              aria-label="Find and Replace"
            >
              <Search size={15} />
            </button>
          </>
        )}

        {vaultStatus.configured && vaultStatus.unlocked && (
          <button
            className="toolbar-btn"
            onClick={lockVault}
            title="Lock Encrypted Vault"
            aria-label="Lock Vault"
          >
            <Lock size={14} />
          </button>
        )}

        <button
          className="toolbar-btn"
          onClick={() => setPreference('designLanguage', nextTheme)}
          title={`Switch to ${nextTheme === 'sequoia' ? 'Sequoia Classic' : 'Liquid Glass'}`}
          aria-label="Switch Design Language"
        >
          <Sparkles size={15} />
          <span className="toolbar-label">{preferences.designLanguage === 'liquid-glass' ? 'Liquid Glass' : 'Sequoia'}</span>
        </button>

        <button
          className={`toolbar-btn ${syncStatus.conflictCount > 0 ? 'is-active' : ''}`}
          onClick={() => (syncStatus.connected ? triggerSync() : openSettings('sync'))}
          title={syncStatus.connected ? 'Sync Now' : 'Cloud Sync (Optional)'}
          aria-label="Cloud Sync"
        >
          {syncStatus.connected ? <Cloud size={15} /> : <CloudOff size={15} />}
          {syncStatus.conflictCount > 0 && (
            <span style={{ color: 'var(--warning)', fontWeight: 700 }}>{syncStatus.conflictCount}</span>
          )}
        </button>

        <button
          className="toolbar-btn"
          onClick={() => openSettings('sync')}
          title={syncStatus.connected ? `Profile: ${syncStatus.account?.email}` : 'Sign In / Profile'}
          aria-label="User Profile"
        >
          {syncStatus.connected ? (
            <>
              <span
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: '50%',
                  background: 'var(--accent)',
                  color: '#fff',
                  fontSize: 9.5,
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                {(syncStatus.account?.display_name || syncStatus.account?.email || 'U').slice(0, 2).toUpperCase()}
              </span>
              <span className="toolbar-label">{syncStatus.account?.display_name || syncStatus.account?.email?.split('@')[0]}</span>
            </>
          ) : (
            <span>Sign In</span>
          )}
        </button>

        <button
          className="toolbar-btn"
          onClick={() => openSettings('appearance')}
          title="Settings (Ctrl+,)"
          aria-label="Settings"
        >
          <Settings size={15} />
        </button>

        {!isMac && platform !== 'web' && (
          <div className="window-controls">
            <button
              className="win-ctrl-btn"
              onClick={() => window.electronAPI?.window.minimize()}
              aria-label="Minimize"
            >
              <Minus size={14} />
            </button>
            <button
              className="win-ctrl-btn"
              onClick={() => window.electronAPI?.window.maximize()}
              aria-label="Maximize"
            >
              {isMaximized ? <Copy size={12} /> : <Square size={12} />}
            </button>
            <button
              className="win-ctrl-btn close"
              onClick={() => window.electronAPI?.window.close()}
              aria-label="Close"
            >
              <X size={14} />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
