import app from './app.js';
import { env } from './src/config/env.js';
import { getDb, closeDb } from './src/config/database.js';

async function start() {
  try {
    await getDb();
    console.log(`Connected to MongoDB database: ${env.MONGODB_DATABASE}`);
  } catch (err) {
    console.warn(`MongoDB connection deferred (${err.message}); server starting in health-check mode.`);
  }

  const server = app.listen(env.PORT, () => {
    console.log(`Notes Sync Backend listening on port ${env.PORT}`);
  });

  const shutdown = async () => {
    server.close();
    await closeDb();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start();
