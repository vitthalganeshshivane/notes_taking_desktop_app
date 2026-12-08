# Deploying Backend to Vercel

Reference: `https://vercel.com/docs/frameworks/backend/express`

## 1. Architecture Compatibility
`backend/app.js` exports the Express 5 `app` instance directly without calling `app.listen()`, which matches Vercel's zero-config Express serverless adapter.
- All sync state (`syncCursor`, `idempotency_keys`, `refresh_tokens`) is persisted in MongoDB Atlas—zero in-memory session state or local disk writes.

## 2. Vercel Project Configuration
1. Import the repository in Vercel.
2. Set **Root Directory** to `backend`.
3. Add the environment variables from `backend/.env.example` in Vercel Project Settings -> Environment Variables.
4. Deploy with `vercel --prod` or Git push.

## 3. Serverless Constraints
- Vercel functions are stateless and have execution timeouts; our HTTP push/pull sync batches 30–100 records per request, staying well within serverless limits.
- MongoDB Atlas connection caching in `backend/src/config/database.js` reuses `cachedDb` across warm invocations.
- Note: Actual deployment to a live Vercel account has not been executed in this local workspace.
