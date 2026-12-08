# Notes — macOS-Inspired Desktop Notes Application

A local-first, JavaScript-only desktop note-taking application built with **Electron**, **React 19**, **Vite**, **Tiptap 3**, and **`node:sqlite`**, paired with an optional, independently deployable **Express 5 + MongoDB Atlas** synchronization backend.

## Key Features

- **Two User-Selectable Design Languages:**
  - **Liquid Glass (Tahoe-inspired):** Translucent navigation surfaces with `backdrop-filter` blur, soft highlights, and a calm opaque writing canvas.
  - **Sequoia Classic:** Restrained solid-tinted sidebars, crisp 1px hairline separators, and minimal chrome.
  - Full **Light**, **Dark**, and **System** appearance support with instant switching.
- **Three-Pane Desktop Layout:** Resizable & collapsible Navigation Sidebar, Notes List with search/sort/context menus, and Writing Canvas.
- **Rich-Text Editor (Tiptap 3):** Headings, lists, checklists, tables, code blocks, links, inline images, text alignment, highlights, contextual `BubbleMenu`, Find & Replace, word/character count, and Markdown import/export.
- **Local-First SQLite Storage:** Powered by Node.js built-in `node:sqlite` with migrations, transactions, integrity checks, and SHA-256 verified local backups.
- **Optional Cloud Sync:** Incremental cursor-based push/pull sync, idempotency keys, Electron `safeStorage` credential protection, and non-destructive `[Conflict]` copy preservation.

## Project Structure

- `app/` — Electron + React desktop application
- `backend/` — Standalone Express 5 + MongoDB Atlas sync & backup API
- `docs/` — Architecture, design research, design system, schema, sync, security, testing, installation, and deployment documentation

## Quick Start

See [docs/installation.md](docs/installation.md) for setup, development, testing, and Windows packaging commands.
