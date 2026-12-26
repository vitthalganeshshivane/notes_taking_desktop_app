import React, { useEffect, useRef, useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Image from '@tiptap/extension-image';
import Highlight from '@tiptap/extension-highlight';
import TextAlign from '@tiptap/extension-text-align';
import { Color } from '@tiptap/extension-color';
import { TextStyle } from '@tiptap/extension-text-style';
import Placeholder from '@tiptap/extension-placeholder';
import CharacterCount from '@tiptap/extension-character-count';
import { Markdown } from '@tiptap/markdown';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Code,
  SquareCode,
  Link as LinkIcon,
  Highlighter,
  Palette,
  RemoveFormatting,
  Minus,
  List,
  ListOrdered,
  CheckSquare,
  Quote,
  Table as TableIcon,
  Image as ImageIcon,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  Undo2,
  Redo2,
  Download,
  Upload,
  Hash,
  X,
  AlertTriangle,
  Lock,
  FileText,
  ChevronDown
} from 'lucide-react';
import { buildDocxBlob, exportNoteToPdf } from '../../utils/exportNote.js';
import { useAppStore } from '../../stores/useAppStore.js';
import { PasswordInput } from '../../components/PasswordInput.jsx';

export function NoteEditor() {
  const activeNote = useAppStore((s) => s.activeNote);
  const updateNote = useAppStore((s) => s.updateNote);
  const saveStatus = useAppStore((s) => s.saveStatus);
  const showFormatBar = useAppStore((s) => s.showFormatBar);
  const findOpen = useAppStore((s) => s.findOpen);
  const setFindOpen = useAppStore((s) => s.setFindOpen);
  const tags = useAppStore((s) => s.tags);
  const createTag = useAppStore((s) => s.createTag);
  const setNoteTags = useAppStore((s) => s.setNoteTags);
  const preferences = useAppStore((s) => s.preferences);
  const showToast = useAppStore((s) => s.showToast);
  const openSettings = useAppStore((s) => s.openSettings);
  const createNote = useAppStore((s) => s.createNote);
  const unlockVault = useAppStore((s) => s.unlockVault);

  const [title, setTitle] = useState('');
  const [vaultPassInput, setVaultPassInput] = useState('');
  const [unlockErr, setUnlockErr] = useState('');
  const [linkPromptOpen, setLinkPromptOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [tagMenuOpen, setTagMenuOpen] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [colorMenuOpen, setColorMenuOpen] = useState(false);
  const [highlightMenuOpen, setHighlightMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  const TEXT_COLORS = [
    { label: 'Default', value: null },
    { label: 'Blue', value: '#007AFF' },
    { label: 'Purple', value: '#AF52DE' },
    { label: 'Pink', value: '#FF2D55' },
    { label: 'Red', value: '#FF3B30' },
    { label: 'Orange', value: '#FF9500' },
    { label: 'Green', value: '#28CD41' },
    { label: 'Gray', value: '#8E8E93' }
  ];

  const HIGHLIGHT_COLORS = [
    { label: 'None', value: null },
    { label: 'Yellow', value: '#FEF08A' },
    { label: 'Green', value: '#BBF7D0' },
    { label: 'Blue', value: '#BFDBFE' },
    { label: 'Pink', value: '#FBCFE8' },
    { label: 'Purple', value: '#DDD6FE' }
  ];

  const saveTimerRef = useRef(null);
  const loadedNoteIdRef = useRef(null);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: {
          openOnClick: false,
          HTMLAttributes: { rel: 'noopener noreferrer nofollow' }
        }
      }),
      TableKit.configure({ resizable: true }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Image.configure({ allowBase64: true }),
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      TextStyle,
      Color,
      Placeholder.configure({ placeholder: 'Start writing...' }),
      CharacterCount,
      Markdown
    ],
    content: '',
    onUpdate({ editor: ed }) {
      const noteId = loadedNoteIdRef.current;
      if (!noteId) return;
      scheduleSave(noteId, {
        contentJson: JSON.stringify(ed.getJSON()),
        contentText: ed.getText({ blockSeparator: ' ' })
      });
    }
  });

  const scheduleSave = (noteId, patch) => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      updateNote(noteId, patch);
    }, 350);
  };

  useEffect(() => {
    if (!editor) return;
    if (!activeNote) {
      loadedNoteIdRef.current = null;
      setTitle('');
      editor.commands.setContent('');
      return;
    }

    if (loadedNoteIdRef.current !== activeNote.id) {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      loadedNoteIdRef.current = activeNote.id;
      setTitle(activeNote.title || '');
      try {
        const parsed = JSON.parse(activeNote.content_json);
        editor.commands.setContent(parsed, { emitUpdate: false });
      } catch {
        editor.commands.setContent(activeNote.content_text || '', { emitUpdate: false });
      }
      editor.setEditable(!activeNote.deleted_at);
    }
  }, [activeNote, editor]);

  const handleTitleChange = (e) => {
    const val = e.target.value;
    setTitle(val);
    if (activeNote) {
      scheduleSave(activeNote.id, { title: val });
    }
  };

  const handleInsertImage = async () => {
    if (!activeNote || !editor || !window.electronAPI) return;
    const res = await window.electronAPI.attachments.saveImage({ noteId: activeNote.id });
    if (!res.canceled && res.src) {
      editor.chain().focus().setImage({ src: res.src, alt: res.filename }).run();
    }
  };

  const handleExportMarkdown = async () => {
    setExportMenuOpen(false);
    if (!activeNote || !editor || !window.electronAPI) return;
    const md = editor.getMarkdown ? editor.getMarkdown() : editor.getText();
    const res = await window.electronAPI.notes.exportMarkdown({
      title: title || 'Untitled',
      markdown: `# ${title || 'Untitled'}\n\n${md}`
    });
    if (!res.canceled) showToast('Exported Markdown');
  };

  const handleExportPdf = () => {
    setExportMenuOpen(false);
    if (!activeNote || !editor) return;
    exportNoteToPdf({
      title: title || 'Untitled',
      html: editor.getHTML(),
      tags: activeNote.tags || [],
      updatedAt: activeNote.updated_at
    });
  };

  const handleExportDocx = async () => {
    setExportMenuOpen(false);
    if (!activeNote || !editor) return;
    try {
      const blob = await buildDocxBlob({
        title: title || 'Untitled',
        tiptapJson: editor.getJSON(),
        tags: activeNote.tags || [],
        updatedAt: activeNote.updated_at
      });
      if (window.electronAPI?.notes?.exportDocx) {
        const res = await window.electronAPI.notes.exportDocx({
          title: title || 'Untitled',
          blob
        });
        if (!res?.canceled) showToast('Exported Word (.docx)');
      } else {
        const safe = (title || 'note').replace(/[<>:"/\\|?*]+/g, '_').slice(0, 60);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safe}.docx`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast('Exported Word (.docx)');
      }
    } catch (err) {
      showToast(`Word export failed: ${err.message}`, 'error');
    }
  };

  const handleImportMarkdown = async () => {
    if (!editor || !window.electronAPI) return;
    const res = await window.electronAPI.notes.importMarkdown(activeNote?.folder_id || null);
    if (res.canceled) return;
    const created = await createNote();
    if (created) {
      setTitle(res.title);
      editor.commands.setContent(res.markdown, { contentType: 'markdown' });
      await updateNote(created.id, {
        title: res.title,
        contentJson: JSON.stringify(editor.getJSON()),
        contentText: editor.getText({ blockSeparator: ' ' })
      });
      showToast('Imported Markdown note');
    }
  };

  const handleReplaceAll = () => {
    if (!editor || !findQuery) return;
    const currentText = editor.getText();
    if (!currentText.includes(findQuery)) {
      showToast('No matches found');
      return;
    }
    const md = editor.getMarkdown ? editor.getMarkdown() : currentText;
    const updated = md.split(findQuery).join(replaceQuery);
    editor.commands.setContent(updated, { contentType: 'markdown' });
    showToast('Replaced matches');
  };

  const applyLink = (e) => {
    e.preventDefault();
    if (!editor) return;
    if (!linkUrl.trim()) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
    } else {
      const href = /^https?:\/\//i.test(linkUrl.trim()) ? linkUrl.trim() : `https://${linkUrl.trim()}`;
      editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    }
    setLinkPromptOpen(false);
    setLinkUrl('');
  };

  if (!activeNote) {
    return (
      <main className="pane pane-canvas" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ textAlign: 'center', color: 'var(--text-tertiary)', maxWidth: 320 }}>
          <p style={{ fontSize: 16, fontWeight: 500, marginBottom: 12 }}>No Note Selected</p>
          <button className="btn-primary" onClick={createNote}>
            Create New Note
          </button>
        </div>
      </main>
    );
  }

  if (activeNote.locked) {
    return (
      <main className="pane pane-canvas" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setUnlockErr('');
            try {
              await unlockVault(vaultPassInput);
              setVaultPassInput('');
            } catch (err) {
              setUnlockErr(err.message);
            }
          }}
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 10,
            maxWidth: 320,
            width: '100%',
            padding: 24,
            borderRadius: 14,
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-hairline)'
          }}
        >
          <Lock size={28} style={{ color: 'var(--accent)' }} />
          <div style={{ fontWeight: 600, fontSize: 15 }}>"{activeNote.title || 'Untitled Note'}" is Locked</div>
          <PasswordInput
            placeholder="Enter vault password"
            value={vaultPassInput}
            onChange={(e) => setVaultPassInput(e.target.value)}
            required
          />
          {unlockErr && <div style={{ color: 'var(--danger)', fontSize: 12 }}>{unlockErr}</div>}
          <button type="submit" className="btn-primary" style={{ width: '100%' }}>
            Unlock Note
          </button>
          <button
            type="button"
            className="toolbar-btn"
            style={{ fontSize: 12 }}
            onClick={() => openSettings('sync')}
          >
            Forgot password? Reset via Email OTP
          </button>
        </form>
      </main>
    );
  }

  const words = editor?.storage.characterCount?.words() ?? 0;
  const chars = editor?.storage.characterCount?.characters() ?? 0;

  return (
    <main className="pane pane-canvas">
      <div className="canvas-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span>
            {saveStatus === 'saving' ? 'Saving...' : saveStatus === 'error' ? 'Save error' : 'Saved'}
          </span>
          <span>
            {words} {words === 1 ? 'word' : 'words'} · {chars} chars
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, position: 'relative' }}>
          <button className="toolbar-btn" onClick={handleImportMarkdown} title="Import Markdown">
            <Upload size={13} />
            <span>Import .md</span>
          </button>
          <div style={{ position: 'relative' }}>
            <button
              className={`toolbar-btn ${exportMenuOpen ? 'is-active' : ''}`}
              onClick={() => setExportMenuOpen((v) => !v)}
              title="Export Note (PDF, Word, Markdown)"
            >
              <Download size={13} />
              <span>Export</span>
              <ChevronDown size={12} />
            </button>
            {exportMenuOpen && (
              <div
                className="context-menu"
                style={{ position: 'absolute', right: 0, top: 32, minWidth: 185, zIndex: 80 }}
                onMouseLeave={() => setExportMenuOpen(false)}
              >
                <button className="context-menu-item" onClick={handleExportPdf}>
                  <FileText size={13} /> Export as PDF (.pdf)
                </button>
                <button className="context-menu-item" onClick={handleExportDocx}>
                  <FileText size={13} /> Export as Word (.docx)
                </button>
                <button className="context-menu-item" onClick={handleExportMarkdown}>
                  <Download size={13} /> Export as Markdown (.md)
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {activeNote.is_conflict_copy && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 20px',
            background: 'var(--warning-soft)',
            color: 'var(--text-primary)',
            fontSize: 12.5,
            borderBottom: '1px solid var(--border-hairline)'
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={15} style={{ color: 'var(--warning)' }} />
            This is a sync conflict copy preserved to prevent data loss.
          </span>
          <button className="btn-secondary" onClick={() => openSettings('sync')}>
            Resolve Conflict
          </button>
        </div>
      )}

      {showFormatBar && editor && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 3,
            padding: '6px 16px',
            borderBottom: '1px solid var(--border-hairline)',
            background: 'var(--bg-elevated)',
            position: 'relative'
          }}
        >
          <button className="bubble-btn" onClick={() => editor.chain().focus().undo().run()} title="Undo (Ctrl+Z)">
            <Undo2 size={14} />
          </button>
          <button className="bubble-btn" onClick={() => editor.chain().focus().redo().run()} title="Redo (Ctrl+Y)">
            <Redo2 size={14} />
          </button>
          <div style={{ width: 1, height: 16, background: 'var(--border-hairline)', margin: '0 4px' }} />

          <button
            className={`bubble-btn ${editor.isActive('paragraph') ? 'is-active' : ''}`}
            onClick={() => editor.chain().focus().setParagraph().run()}
            title="Paragraph"
          >
            P
          </button>
          {[1, 2, 3].map((lvl) => (
            <button
              key={lvl}
              className={`bubble-btn ${editor.isActive('heading', { level: lvl }) ? 'is-active' : ''}`}
              onClick={() => editor.chain().focus().toggleHeading({ level: lvl }).run()}
              title={`Heading ${lvl}`}
            >
              H{lvl}
            </button>
          ))}
          <div style={{ width: 1, height: 16, background: 'var(--border-hairline)', margin: '0 4px' }} />

          <button
            className={`bubble-btn ${editor.isActive('bold') ? 'is-active' : ''}`}
            onClick={() => editor.chain().focus().toggleBold().run()}
            title="Bold (Ctrl+B)"
          >
            <Bold size={14} />
          </button>
          <button
            className={`bubble-btn ${editor.isActive('italic') ? 'is-active' : ''}`}
            onClick={() => editor.chain().focus().toggleItalic().run()}
            title="Italic (Ctrl+I)"
          >
            <Italic size={14} />
          </button>
          <button
            className={`bubble-btn ${editor.isActive('underline') ? 'is-active' : ''}`}
            onClick={() => editor.chain().focus().toggleUnderline().run()}
            title="Underline (Ctrl+U)"
          >
            <Underline size={14} />
          </button>
          <button
            className={`bubble-btn ${editor.isActive('strike') ? 'is-active' : ''}`}
            onClick={() => editor.chain().focus().toggleStrike().run()}
            title="Strikethrough"
          >
            <Strikethrough size={14} />
          </button>

          {/* Text Color Picker */}
          <div style={{ position: 'relative' }}>
            <button
              className="bubble-btn"
              onClick={() => {
                setColorMenuOpen(!colorMenuOpen);
                setHighlightMenuOpen(false);
              }}
              title="Text Color"
            >
              <Palette size={14} />
            </button>
            {colorMenuOpen && (
              <div className="context-menu" style={{ position: 'absolute', left: 0, top: 30, minWidth: 140, display: 'flex', flexWrap: 'wrap', gap: 6, padding: 8 }}>
                {TEXT_COLORS.map((c) => (
                  <button
                    key={c.label}
                    title={c.label}
                    onClick={() => {
                      if (c.value) editor.chain().focus().setColor(c.value).run();
                      else editor.chain().focus().unsetColor().run();
                      setColorMenuOpen(false);
                    }}
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: '50%',
                      background: c.value || 'var(--text-primary)',
                      border: '1px solid var(--border-strong)'
                    }}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Highlight Color Picker */}
          <div style={{ position: 'relative' }}>
            <button
              className={`bubble-btn ${editor.isActive('highlight') ? 'is-active' : ''}`}
              onClick={() => {
                setHighlightMenuOpen(!highlightMenuOpen);
                setColorMenuOpen(false);
              }}
              title="Highlight Color"
            >
              <Highlighter size={14} />
            </button>
            {highlightMenuOpen && (
              <div className="context-menu" style={{ position: 'absolute', left: 0, top: 30, minWidth: 140, display: 'flex', flexWrap: 'wrap', gap: 6, padding: 8 }}>
                {HIGHLIGHT_COLORS.map((c) => (
                  <button
                    key={c.label}
                    title={c.label}
                    onClick={() => {
                      if (c.value) editor.chain().focus().toggleHighlight({ color: c.value }).run();
                      else editor.chain().focus().unsetHighlight().run();
                      setHighlightMenuOpen(false);
                    }}
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 6,
                      background: c.value || 'transparent',
                      border: '1px solid var(--border-strong)'
                    }}
                  />
                ))}
              </div>
            )}
          </div>

          <button
            className={`bubble-btn ${editor.isActive('link') ? 'is-active' : ''}`}
            onClick={() => {
              setLinkUrl(editor.getAttributes('link').href || '');
              setLinkPromptOpen(!linkPromptOpen);
            }}
            title="Insert / Edit Link"
          >
            <LinkIcon size={14} />
          </button>
          <button
            className="bubble-btn"
            onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
            title="Clear Formatting"
          >
            <RemoveFormatting size={14} />
          </button>

          <div style={{ width: 1, height: 16, background: 'var(--border-hairline)', margin: '0 4px' }} />

          <button
            className={`bubble-btn ${editor.isActive('bulletList') ? 'is-active' : ''}`}
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            title="Bullet List"
          >
            <List size={14} />
          </button>
          <button
            className={`bubble-btn ${editor.isActive('orderedList') ? 'is-active' : ''}`}
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
            title="Numbered List"
          >
            <ListOrdered size={14} />
          </button>
          <button
            className={`bubble-btn ${editor.isActive('taskList') ? 'is-active' : ''}`}
            onClick={() => editor.chain().focus().toggleTaskList().run()}
            title="Checklist"
          >
            <CheckSquare size={14} />
          </button>
          <button
            className={`bubble-btn ${editor.isActive('blockquote') ? 'is-active' : ''}`}
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
            title="Blockquote"
          >
            <Quote size={14} />
          </button>
          <button
            className={`bubble-btn ${editor.isActive('code') ? 'is-active' : ''}`}
            onClick={() => editor.chain().focus().toggleCode().run()}
            title="Inline Code"
          >
            <Code size={14} />
          </button>
          <button
            className={`bubble-btn ${editor.isActive('codeBlock') ? 'is-active' : ''}`}
            onClick={() => editor.chain().focus().toggleCodeBlock().run()}
            title="Code Block"
          >
            <SquareCode size={14} />
          </button>
          <button
            className="bubble-btn"
            onClick={() => editor.chain().focus().setHorizontalRule().run()}
            title="Horizontal Divider"
          >
            <Minus size={14} />
          </button>
          <button
            className="bubble-btn"
            onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
            title="Insert Table"
          >
            <TableIcon size={14} />
          </button>
          <button className="bubble-btn" onClick={handleInsertImage} title="Insert Image">
            <ImageIcon size={14} />
          </button>

          <div style={{ width: 1, height: 16, background: 'var(--border-hairline)', margin: '0 4px' }} />

          <button
            className={`bubble-btn ${editor.isActive({ textAlign: 'left' }) ? 'is-active' : ''}`}
            onClick={() => editor.chain().focus().setTextAlign('left').run()}
            title="Align Left"
          >
            <AlignLeft size={14} />
          </button>
          <button
            className={`bubble-btn ${editor.isActive({ textAlign: 'center' }) ? 'is-active' : ''}`}
            onClick={() => editor.chain().focus().setTextAlign('center').run()}
            title="Align Center"
          >
            <AlignCenter size={14} />
          </button>
          <button
            className={`bubble-btn ${editor.isActive({ textAlign: 'right' }) ? 'is-active' : ''}`}
            onClick={() => editor.chain().focus().setTextAlign('right').run()}
            title="Align Right"
          >
            <AlignRight size={14} />
          </button>
          <button
            className={`bubble-btn ${editor.isActive({ textAlign: 'justify' }) ? 'is-active' : ''}`}
            onClick={() => editor.chain().focus().setTextAlign('justify').run()}
            title="Justify"
          >
            <AlignJustify size={14} />
          </button>

          {editor.isActive('table') && (
            <>
              <div style={{ width: 1, height: 16, background: 'var(--border-hairline)', margin: '0 4px' }} />
              <button className="toolbar-btn" style={{ height: 24, fontSize: 11 }} onClick={() => editor.chain().focus().addRowAfter().run()}>+Row</button>
              <button className="toolbar-btn" style={{ height: 24, fontSize: 11 }} onClick={() => editor.chain().focus().addColumnAfter().run()}>+Col</button>
              <button className="toolbar-btn" style={{ height: 24, fontSize: 11 }} onClick={() => editor.chain().focus().deleteRow().run()}>-Row</button>
              <button className="toolbar-btn" style={{ height: 24, fontSize: 11 }} onClick={() => editor.chain().focus().deleteColumn().run()}>-Col</button>
              <button className="toolbar-btn" style={{ height: 24, fontSize: 11, color: 'var(--danger)' }} onClick={() => editor.chain().focus().deleteTable().run()}>Del Table</button>
            </>
          )}
        </div>
      )}

      {findOpen && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 20px',
            borderBottom: '1px solid var(--border-hairline)',
            background: 'var(--bg-elevated)'
          }}
        >
          <input
            placeholder="Find..."
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            style={{
              padding: '4px 8px',
              borderRadius: 6,
              border: '1px solid var(--border-strong)',
              background: 'var(--bg-input)',
              fontSize: 12.5
            }}
          />
          <input
            placeholder="Replace with..."
            value={replaceQuery}
            onChange={(e) => setReplaceQuery(e.target.value)}
            style={{
              padding: '4px 8px',
              borderRadius: 6,
              border: '1px solid var(--border-strong)',
              background: 'var(--bg-input)',
              fontSize: 12.5
            }}
          />
          <button className="btn-secondary" onClick={handleReplaceAll}>
            Replace All
          </button>
          <button className="bubble-btn" onClick={() => setFindOpen(false)} style={{ marginLeft: 'auto' }}>
            <X size={14} />
          </button>
        </div>
      )}

      <div className="canvas-scroll">
        <div
          className="canvas-inner"
          style={{
            maxWidth: preferences.editorWidth === 'wide' ? '1040px' : '740px'
          }}
        >
          <input
            className="note-title-input"
            type="text"
            placeholder="Note Title"
            value={title}
            disabled={Boolean(activeNote.deleted_at)}
            onChange={handleTitleChange}
          />

          {/* Tags row */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginBottom: 18 }}>
            {(activeNote.tags || []).map((t) => (
              <span
                key={t.id}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '2px 8px',
                  borderRadius: 9999,
                  background: 'var(--accent-soft)',
                  color: 'var(--accent)',
                  fontSize: 11.5,
                  fontWeight: 500
                }}
              >
                #{t.name}
                <button
                  onClick={() =>
                    setNoteTags(
                      activeNote.id,
                      activeNote.tags.filter((x) => x.id !== t.id).map((x) => x.id)
                    )
                  }
                  style={{ display: 'inline-flex', color: 'inherit' }}
                  aria-label={`Remove tag ${t.name}`}
                >
                  <X size={11} />
                </button>
              </span>
            ))}

            <div style={{ position: 'relative' }}>
              <button
                className="toolbar-btn"
                style={{ height: 22, padding: '0 8px', fontSize: 11.5 }}
                onClick={() => setTagMenuOpen(!tagMenuOpen)}
              >
                <Hash size={12} />
                <span>Add tag</span>
              </button>

              {tagMenuOpen && (
                <div className="context-menu" style={{ position: 'absolute', left: 0, top: 26, width: 200 }}>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!newTagInput.trim()) return;
                      const created = await createTag(newTagInput.trim());
                      if (created) {
                        const nextIds = Array.from(new Set([...(activeNote.tags || []).map((t) => t.id), created.id]));
                        await setNoteTags(activeNote.id, nextIds);
                      }
                      setNewTagInput('');
                      setTagMenuOpen(false);
                    }}
                    style={{ padding: 4 }}
                  >
                    <input
                      autoFocus
                      placeholder="New or existing tag..."
                      value={newTagInput}
                      onChange={(e) => setNewTagInput(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '4px 7px',
                        borderRadius: 5,
                        border: '1px solid var(--border-strong)',
                        background: 'var(--bg-input)',
                        fontSize: 12
                      }}
                    />
                  </form>
                  {tags.map((t) => {
                    const has = (activeNote.tags || []).some((nt) => nt.id === t.id);
                    return (
                      <button
                        key={t.id}
                        className="context-menu-item"
                        onClick={async () => {
                          const current = (activeNote.tags || []).map((nt) => nt.id);
                          const next = has ? current.filter((id) => id !== t.id) : [...current, t.id];
                          await setNoteTags(activeNote.id, next);
                          setTagMenuOpen(false);
                        }}
                      >
                        {has ? '✓ ' : ''}#{t.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {editor && (
            <>
              <BubbleMenu editor={editor} options={{ placement: 'top' }}>
                <div className="bubble-menu">
                  <button
                    className={`bubble-btn ${editor.isActive('bold') ? 'is-active' : ''}`}
                    onClick={() => editor.chain().focus().toggleBold().run()}
                  >
                    <Bold size={13} />
                  </button>
                  <button
                    className={`bubble-btn ${editor.isActive('italic') ? 'is-active' : ''}`}
                    onClick={() => editor.chain().focus().toggleItalic().run()}
                  >
                    <Italic size={13} />
                  </button>
                  <button
                    className={`bubble-btn ${editor.isActive('underline') ? 'is-active' : ''}`}
                    onClick={() => editor.chain().focus().toggleUnderline().run()}
                  >
                    <Underline size={13} />
                  </button>
                  <button
                    className={`bubble-btn ${editor.isActive('strike') ? 'is-active' : ''}`}
                    onClick={() => editor.chain().focus().toggleStrike().run()}
                  >
                    <Strikethrough size={13} />
                  </button>
                  <button
                    className={`bubble-btn ${editor.isActive('code') ? 'is-active' : ''}`}
                    onClick={() => editor.chain().focus().toggleCode().run()}
                  >
                    <Code size={13} />
                  </button>
                  <button
                    className={`bubble-btn ${editor.isActive('link') ? 'is-active' : ''}`}
                    onClick={() => {
                      setLinkUrl(editor.getAttributes('link').href || '');
                      setLinkPromptOpen(true);
                    }}
                  >
                    <LinkIcon size={13} />
                  </button>
                </div>
              </BubbleMenu>

              {linkPromptOpen && (
                <form
                  onSubmit={applyLink}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    marginBottom: 12,
                    padding: 8,
                    borderRadius: 8,
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-strong)'
                  }}
                >
                  <input
                    autoFocus
                    placeholder="https://example.com"
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    style={{
                      flex: 1,
                      padding: '4px 8px',
                      borderRadius: 5,
                      border: '1px solid var(--border-hairline)',
                      background: 'var(--bg-input)',
                      fontSize: 12.5
                    }}
                  />
                  <button type="submit" className="btn-primary">
                    Apply Link
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => setLinkPromptOpen(false)}>
                    Cancel
                  </button>
                </form>
              )}

              <div className="tiptap-editor" style={{ fontSize: `${preferences.fontSize || 15}px` }}>
                <EditorContent editor={editor} />
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
