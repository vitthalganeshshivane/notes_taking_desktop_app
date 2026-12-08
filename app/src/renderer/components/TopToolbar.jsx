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
  const updateNote = useAppStore((s) => s.updateNote);
  const softDeleteNote = useAppStore((s) => s.softDeleteNote);
  const showFormatBar = useAppStore((s) => s.showFormatBar);
  const setShowFormatBar = useAppStore((s) => s.setShowFormatBar);
  const findOpen = useAppStore((s) => s.findOpen);
  const setFindOpen = useAppStore((s) => s.setFindOpen);
  const syncStatus = useAppStore((s) => s.syncStatus);
  const triggerSync = useAppStore((s) => s.triggerSync);
  const openSettings = useAppStore((s) => s.openSettings);

  const isMac = platform === 'darwin';
  const nextTheme = preferences.designLanguage === 'liquid-glass' ? 'sequoia' : 'liquid-glass';

  return (
    <header className="top-toolbar" style={{ paddingLeft: isMac ? '78px' : '12px' }}>
      <div className="toolbar-group">
        <button
          className={`toolbar-btn ${!preferences.sidebarCollapsed ? 'is-active' : ''}`}
          onClick={() => setPreference('sidebarCollapsed', !preferences.sidebarCollapsed)}
          title="Toggle Sidebar (Ctrl+\)"
          aria-label="Toggle Sidebar"
        >
          <PanelLeft size={16} />
        </button>

        <button
          className={`toolbar-btn ${!preferences.notesListCollapsed ? 'is-active' : ''}`}
          onClick={() => setPreference('notesListCollapsed', !preferences.notesListCollapsed)}
          title="Toggle Notes List (Ctrl+Shift+\)"
          aria-label="Toggle Notes List"
        >
          <Columns2 size={16} />
        </button>

        <button
          className="toolbar-btn"
          onClick={createNote}
          title="New Note (Ctrl+N)"
          aria-label="New Note"
        >
          <SquarePen size={16} />
          <span>New Note</span>
        </button>
      </div>

      <div className="toolbar-group">
        {activeNote && !activeNote.deleted_at && (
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

        <button
          className="toolbar-btn"
          onClick={() => setPreference('designLanguage', nextTheme)}
          title={`Switch to ${nextTheme === 'sequoia' ? 'Sequoia Classic' : 'Liquid Glass'}`}
          aria-label="Switch Design Language"
        >
          <Sparkles size={15} />
          <span>{preferences.designLanguage === 'liquid-glass' ? 'Liquid Glass' : 'Sequoia'}</span>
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
          onClick={() => openSettings('appearance')}
          title="Settings (Ctrl+,)"
          aria-label="Settings"
        >
          <Settings size={15} />
        </button>

        {!isMac && (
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
