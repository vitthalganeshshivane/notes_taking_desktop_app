# Design Research & Dependency Verification

**Inspection Date:** 2026-12-08  
**Target Platform:** Windows 10/11 (primary), macOS & Linux compatible  
**Language:** JavaScript (ES Modules / JSX, strictly zero TypeScript)

---

## 1. Apple Human Interface Guidelines (HIG) Findings

### 1.1 Designing for macOS
- **Reference URL:** `https://developer.apple.com/design/human-interface-guidelines/designing-for-macos/`
- **Design Principle:** macOS apps prioritize productivity, high-resolution clarity, precision pointer & keyboard interaction, and content-driven layouts.
- **What we will implement:** Three-pane desktop layout (Navigation Sidebar, Notes List, Writing Canvas), keyboard shortcuts, context menus, native window controls (platform-aware: Windows caption controls on Windows, traffic-light spacing on macOS), and resizable panes.
- **Inspired vs. Specified:** Apple specifies interaction philosophy and spatial hierarchy, not CSS pixel tokens. Our exact pixel dimensions and colors are our own consistent design tokens inspired by macOS.

### 1.2 Materials & Liquid Glass
- **Reference URLs:**
  - `https://developer.apple.com/design/human-interface-guidelines/materials`
  - `https://developer.apple.com/documentation/technologyoverviews/liquid-glass`
- **Design Principle:**
  - **Liquid Glass** is a dynamic, translucent material reserved for **functional navigation and control layers** (sidebars, toolbars, floating contextual bars) that float above the content layer.
  - **Placement Rule:** Do NOT apply Liquid Glass inside the content layer (writing canvas, note body, standard document surfaces), as it creates visual clutter and degrades reading legibility.
  - **Sequoia Classic (Standard Materials):** Relies on restrained translucency, cleaner solid/semi-solid sidebar backgrounds, minimal borders, and subtle 1px hairline separators.
- **What we will implement:**
  - Two distinct, user-selectable design languages:
    1. **Liquid Glass (Tahoe-inspired):** Translucent sidebar and floating/top toolbars with `backdrop-filter: blur(...) saturate(...)`, soft specular top/inner highlights, rounded floating pills/toolbars, and layered depth—while keeping the writing canvas calm, solid, and high-contrast.
    2. **Sequoia Classic:** Restrained, flatter, solid-tinted sidebar, crisp 1px separators, minimal shadows, and traditional macOS toolbar chrome.
- **Limitation / Unverified:** Apple HIG does not publish CSS hex codes, blur radii, or opacity percentages. All CSS token values in `app/src/renderer/styles/tokens/` are measured/calibrated approximations designed for legibility on Windows/Electron.

### 1.3 Sidebars
- **Reference URL:** `https://developer.apple.com/design/human-interface-guidelines/sidebars`
- **Design Principle:** Sits on the leading edge of the window for top-level navigation (collections, folders, tags). Supports disclosure controls for nested hierarchies, selection highlighting, and collapsible/resizable behavior.
- **What we will implement:**
  - Collapsible & resizable Navigation Sidebar (default ~220px, min 180px, max 340px).
  - Sections: Smart Collections (All Notes, Recent, Favorites, Pinned, Archived, Recently Deleted), User Folders (nested), Tags, and Settings.
  - Keyboard navigation, inline rename, drag-and-drop note-to-folder / folder-to-folder, and right-click context menus.

### 1.4 Toolbars
- **Reference URL:** `https://developer.apple.com/design/human-interface-guidelines/toolbars`
- **Design Principle:** Horizontal bar along the top edge housing window title/context, navigation toggles, search, and primary actions. Must adapt gracefully to narrow window widths.
- **What we will implement:**
  - Unified, compact top toolbar (~44px–52px height) integrated with custom title bar drag region (`-webkit-app-region: drag`) and non-draggable interactive controls (`-webkit-app-region: no-drag`).
  - Contextual formatting via Tiptap `BubbleMenu` on text selection and a clean, minimal, toggleable format bar—avoiding an oversized permanent ribbon.

### 1.5 Typography
- **Reference URL:** `https://developer.apple.com/design/human-interface-guidelines/typography`
- **Verified Specifications from HIG:**
  - Default macOS body text size: **13 pt** (approx. 13–14px in CSS for UI chrome; 15–16px for comfortable long-form note reading).
  - Minimum readable size: **10 pt** (we will avoid going below 11px for metadata/badges).
  - Weight guidance: Avoid ultralight/thin weights for small text; use Regular (400), Medium (500), Semibold (600), and Bold (700).
- **What we will implement:**
  - System UI font stack (`-apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", system-ui, sans-serif`) for native crispness on both Windows 11 and macOS.
  - Monospace stack (`"SF Mono", "Cascadia Code", "Consolas", monospace`) for inline code and code blocks.

### 1.6 File Management
- **Reference URL:** `https://developer.apple.com/design/human-interface-guidelines/file-management`
- **Design Principle:** Safe, predictable creation, renaming, deletion (with Recently Deleted / Trash recovery), and confirmation before destructive actions.
- **What we will implement:** Soft delete to "Recently Deleted" with restore and permanent delete, folder deletion confirmation, and local backup/export workflows.

---

## 2. Open-Source Component & Library Research

### 2.1 Reference UI Libraries Inspected
- **Darwin UI** (`https://darwin-ui.mandalsuraj.com/`, MIT License): Uses Tailwind + CSS `backdrop-filter: blur(...)` for macOS-like windows, sidebars, and modals. TypeScript-centric; we take visual/CSS inspiration rather than installing TS-heavy UI kits.
- **Sylonik macOS UI** (`https://ui.sylonik.se/`, MIT License): Registry-based macOS UI components (Window, Dock, MenuBar) built with Tailwind/TypeScript. Useful as visual reference for window chrome and subtle border/shadow layering.
- **React UI OS** (`https://github.com/saschb2b/react-ui-os`, MIT License): Demonstrates desktop windowing and macOS-style list/toolbar patterns in React.
- **Decision:** Build custom, lightweight, pure-JavaScript/CSS-variable components tailored to our two themes (`Liquid Glass` and `Sequoia Classic`) without importing TypeScript-only component registries.

### 2.2 Verified Package Versions & Licenses (npm registry, 2026-12-08)

| Package | Verified Version | License | Purpose & Notes |
|---|---|---|---|
| `electron` | `45.6.1` | MIT | Desktop shell; includes Node.js 24+ with built-in `node:sqlite` and `safeStorage` |
| `electron-builder` | `26.18.0` | MIT | Windows (NSIS/portable) & cross-platform packaging |
| `vite` | `8.4.2` | MIT | Fast renderer build & dev server |
| `@vitejs/plugin-react` | `6.3.1` | MIT | React JSX transform without TypeScript |
| `react` / `react-dom` | `19.3.1` | MIT | UI library |
| `@tiptap/react` | `3.35.2` | MIT | Rich-text editor React bindings (`BubbleMenu` via `@tiptap/react/menus`) |
| `@tiptap/pm` | `3.35.2` | MIT | ProseMirror core dependencies |
| `@tiptap/starter-kit` | `3.35.2` | MIT | Includes Paragraph, Heading, Bold, Italic, Underline, Strike, Link, Code, CodeBlock, Blockquote, BulletList, OrderedList, HorizontalRule, UndoRedo, ListKeymap, TrailingNode |
| `@tiptap/extension-table` | `3.35.2` | MIT | `TableKit` (Table, TableRow, TableHeader, TableCell) |
| `@tiptap/extension-task-list` | `3.35.2` | MIT | Checklist container |
| `@tiptap/extension-task-item` | `3.35.2` | MIT | Interactive checklist items |
| `@tiptap/extension-image` | `3.35.2` | MIT | Inline/block image support |
| `@tiptap/extension-highlight` | `3.35.2` | MIT | Text highlight colors |
| `@tiptap/extension-text-align` | `3.35.2` | MIT | Left/center/right/justify alignment |
| `@tiptap/extension-color` | `3.35.2` | MIT | Text color |
| `@tiptap/extension-text-style` | `3.35.2` | MIT | Required by Color extension |
| `@tiptap/extension-placeholder` | `3.35.2` | MIT | Editor placeholder text |
| `@tiptap/extension-character-count` | `3.35.2` | MIT | Word and character counts |
| `motion` | `15.0.2` | MIT | Smooth micro-animations (`motion/react`), React 19 compatible |
| `lucide-react` | `1.89.0` | ISC | Crisp, consistent vector icons |
| `zod` | `4.6.7` | MIT | Runtime schema validation for IPC, forms, and API |
| `zustand` | `5.1.0` | MIT | Lightweight client state management |
| `vitest` | `5.1.2` | MIT | Unit & integration testing |
| `playwright` | `1.65.2` | Apache-2.0 | E2E / Electron UI & screenshot testing |
| `express` | `5.3.0` | MIT | Standalone backend HTTP framework |
| `mongodb` | `7.10.0` | Apache-2.0 | Official MongoDB Node.js driver |
| `bcryptjs` | `3.0.3` | BSD-3-Clause | Pure-JS password hashing (zero native build issues) |
| `jsonwebtoken` | `9.0.3` | MIT | Access & refresh JWT signing/verification |
| `helmet` | `8.3.0` | MIT | Security HTTP headers |
| `cors` | `2.8.6` | MIT | Configurable CORS |
| `express-rate-limit` | `8.7.5` | MIT | Rate limiting on auth/sync endpoints |
| `dotenv` | `18.0.10` | BSD-2-Clause | Environment configuration |

### 2.3 Key Architectural Decisions from Research
1. **Local SQLite (`node:sqlite`):** Electron 45+ bundles Node.js 24+, which includes `node:sqlite` (`DatabaseSync`) natively. This eliminates `node-gyp` / `@electron/rebuild` native compilation failures on Windows while providing fast synchronous SQLite queries in the main process.
2. **Tiptap 3 (`@tiptap/*` v3.35.2):** All selected extensions are MIT-licensed. No paid Pro extensions are used. `StarterKit` v3 includes `Underline` and `Link` natively. `BubbleMenu` is imported from `@tiptap/react/menus`.
3. **Backend Deployment Compatibility:** Express 5 (`5.3.0`) + MongoDB (`7.10.0`) with stateless JWT auth and database-backed sync cursors works on both **Render** (persistent `server.js`) and **Vercel** (exported `app` serverless handler).
