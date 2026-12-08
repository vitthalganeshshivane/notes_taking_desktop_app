# Deploying Backend to Render

Reference: `https://render.com/docs/deploy-node-express-app`

## 1. Prerequisites
- A MongoDB Atlas cluster with network access configured (`0.0.0.0/0` or Render outbound IPs) and a database user.
- This repository pushed to GitHub/GitLab.

## 2. Render Web Service Configuration
Create a **Web Service** in Render Dashboard:
- **Root Directory:** `backend`
- **Runtime:** `Node`
- **Build Command:** `npm install`
- **Start Command:** `node server.js`
- **Health Check Path:** `/health`

## 3. Required Environment Variables
Set these in the Render **Environment** tab (never commit secrets):
- `NODE_ENV=production`
- `MONGODB_URI=mongodb+srv://...`
- `MONGODB_DATABASE=notes_sync`
- `JWT_ACCESS_SECRET=<random-64-char-hex>`
- `JWT_REFRESH_SECRET=<random-64-char-hex>`
- `CORS_ORIGINS=https://your-allowed-origin`
- `APPLICATION_URL=https://your-service.onrender.com`

## 4. Verification
After deploying, verify `GET https://your-service.onrender.com/health` returns `{"status":"ok","timestamp":"..."}`.
Note: Actual deployment to a live Render account has not been executed in this local workspace.
