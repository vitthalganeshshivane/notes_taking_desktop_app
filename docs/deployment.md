# Deployment Overview

- **Desktop App (`app/`):** Packaged via `electron-builder` (`app/electron-builder.json`) into Windows NSIS installer (`Notes-1.0.0-x64.exe`) and Portable executable (`app/release/`). Works 100% offline without the cloud backend.
- **Cloud Backend (`backend/`):** Independently deployable to **Render** (`backend/docs/deployment-render.md`) or **Vercel** (`backend/docs/deployment-vercel.md`).
