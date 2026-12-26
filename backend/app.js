import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './src/config/env.js';
import { errorHandler } from './src/middleware/errorHandler.js';
import { authRoutes } from './src/routes/authRoutes.js';
import { syncRoutes } from './src/routes/syncRoutes.js';
import { backupRoutes } from './src/routes/backupRoutes.js';
import { accountRoutes } from './src/routes/accountRoutes.js';
import { libraryRoutes } from './src/routes/libraryRoutes.js';
import { vaultRoutes } from './src/routes/vaultRoutes.js';
import { mcpRoutes } from './src/routes/mcpRoutes.js';
import { oauthRoutes } from './src/routes/oauthRoutes.js';
import { webRoutes } from './src/routes/webRoutes.js';

const app = express();

app.set('trust proxy', 1);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        'form-action': ["'self'", 'https:', 'http:']
      }
    }
  })
);

const allowedOrigins = env.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
app.use(
  cors({
    origin: allowedOrigins.includes('*') ? true : allowedOrigins,
    credentials: true
  })
);

app.use(express.json({ limit: '16mb' }));
app.use(express.urlencoded({ extended: false }));

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use('/', oauthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/sync', syncRoutes);
app.use('/api/backups', backupRoutes);
app.use('/api/account', accountRoutes);
app.use('/api/libraries', libraryRoutes);
app.use('/api/vault', vaultRoutes);
app.use('/api/web', webRoutes);
app.use('/mcp', mcpRoutes);

app.use(errorHandler);

export default app;
