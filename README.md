# Notes — macOS-Inspired Desktop Notes & Whiteboards Application

A local-first, **JavaScript-only** desktop note-taking and whiteboarding application built with **Electron**, **React 19**, **Tiptap 3**, **Excalidraw**, and **`node:sqlite`**, paired with an optional, independently deployable **Express 5 + MongoDB Atlas** synchronization backend.

---

## Key Features

### 1. Two User-Selectable Design Languages
- **Liquid Glass (Tahoe-inspired):** Translucent navigation surfaces with `backdrop-filter` blur, soft specular highlights, and a calm opaque writing canvas.
- **Sequoia Classic:** Restrained solid-tinted sidebars, crisp 1px hairline separators, and minimal chrome.
- Instant **Light**, **Dark**, and **System** appearance switching persisted locally.

### 2. Three-Pane Notes Workspace
- **Independent Pane Toggles:** Hide/show the Navigation Sidebar (`Ctrl+\`) and Notes List (`Ctrl+Shift+\`) for distraction-free writing.
- **Organization:** Smart collections (`All Notes`, `Recent`, `Favorites`, `Pinned`, `Archived`, `Recently Deleted`), nested folders with drag-and-drop, tags, search, and sorting.
- **Rich-Text Editor (Tiptap 3):** Paragraph, H1–H3, Bold, Italic, Underline, Strikethrough, Text & Highlight colors, Inline Code, Code Blocks, Links, Bullet/Numbered/Task lists, Blockquotes, Horizontal Rules, Tables with row/col controls, Images, Alignment, Find & Replace, Markdown import/export, and contextual `BubbleMenu`.

### 3. Separate Excalidraw Whiteboards Workspace
- **Full Excalidraw Canvas (`@excalidraw/excalidraw`):** Freehand drawing, shapes, arrows, text, image embedding, Light/Dark theme sync, PNG/SVG/`.excalidraw` export, and 500ms debounced autosave.
- **104 Offline CS & System Design Items:** Pre-loaded native vector icons (`lucide-react`) and architecture/CS diagram blocks.
- **960+ Cloud Icon Libraries:** 14 categorized MongoDB libraries (AWS Architecture, AWS Serverless, GCP, System Design, UX Wireframing, Database Engineering, Flowcharts, Mobile UI, IT & Infrastructure, VMware, etc.) with admin-only `.excalidrawlib` upload.

### 4. Local-First Storage, Encryption & Email OTP Recovery
- **Local SQLite (`node:sqlite`):** Migrations, transactions, `PRAGMA integrity_check`, and SHA-256 verified local backups with pre-restore safety snapshots.
- **AES-256-GCM Encrypted Vault:** Lock sensitive notes and whiteboards with a Vault Password (`scrypt` + `AES-256-GCM`).
- **Email OTP Recovery ([Veyron SMTP Gateway](https://github.com/vitthalganeshshivane/Veyron-smtp-gateway)):** Reset forgotten account passwords or recover encrypted vault passwords via 6-digit Email OTP dispatched over HTTPS using Google SMTP.
- **Optional Cloud Sync:** Incremental cursor-based push/pull sync, idempotency keys, `safeStorage` token encryption, and `[Conflict]` copy preservation.

---

## Project Structure

```
notes-application/
├── app/        # Electron + React + Tiptap 3 + Excalidraw desktop app
├── backend/    # Standalone Express 5 + MongoDB Atlas sync, libraries & OTP API
└── docs/       # Architecture, design research, schema, sync, security, testing & deployment
```

---

## Quick Start

### Desktop App (`app/`)
```powershell
cd app
npm install
npm run dev:electron   # Build renderer & launch Electron desktop app
npm run preview        # Browser-only frontend preview (http://localhost:5173)
npm test               # Run unit & integration tests (node --test)
npm run package:win    # Generate Windows NSIS installer & portable .exe in app/release/
```

### Standalone Backend (`backend/`)
```powershell
cd backend
npm install
cp .env.example .env   # Configure MONGODB_URI, JWT secrets, and Veyron SMTP vars
npm run dev            # Start Express 5 server with --watch
npm test               # Run backend API integration tests
```

See [docs/installation.md](docs/installation.md), [backend/docs/deployment-vercel.md](backend/docs/deployment-vercel.md), and [backend/docs/deployment-render.md](backend/docs/deployment-render.md) for full setup and deployment instructions.
