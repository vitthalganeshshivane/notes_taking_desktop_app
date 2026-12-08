# Installation & Development Guide

## Prerequisites
- Node.js 22+ (tested on Node.js v24.19.0)
- npm 10+ (tested on npm 12.0.2)
- Optional for cloud sync: MongoDB Atlas URI

## Desktop Application (`app/`)
```bash
cd app
npm install
npm run dev:electron   # Runs Vite + Electron desktop app
npm run build          # Builds production renderer bundle
npm test               # Runs Vitest unit/integration tests
npm run package:win    # Packages Windows NSIS installer & portable exe
```

## Standalone Cloud Backend (`backend/`)
```bash
cd backend
npm install
cp .env.example .env   # Fill in MONGODB_URI and JWT secrets
npm run dev            # Runs Express server with --watch
npm test               # Runs backend Vitest suite
```
