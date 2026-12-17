import { MongoClient } from 'mongodb';
import { env } from './env.js';

let cachedClient = null;
let cachedDb = null;
let indexesInitialized = false;

export async function getDb() {
  if (cachedDb) return cachedDb;

  const client = new MongoClient(env.MONGODB_URI, {
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 5000
  });
  await client.connect();
  cachedClient = client;
  cachedDb = client.db(env.MONGODB_DATABASE);

  if (!indexesInitialized) {
    await ensureIndexes(cachedDb);
    indexesInitialized = true;
  }

  return cachedDb;
}

export async function ensureIndexes(db) {
  await db.collection('users').createIndex({ email: 1 }, { unique: true });
  await db.collection('refresh_tokens').createIndex({ tokenHash: 1 }, { unique: true });
  await db.collection('refresh_tokens').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await db.collection('notes').createIndex({ userId: 1, syncSeq: 1 });
  await db.collection('whiteboards').createIndex({ userId: 1, syncSeq: 1 });
  await db.collection('folders').createIndex({ userId: 1, syncSeq: 1 });
  await db.collection('tags').createIndex({ userId: 1, syncSeq: 1 });
  await db.collection('idempotency_keys').createIndex({ createdAt: 1 }, { expireAfterSeconds: 86400 });
  await db.collection('cloud_backups').createIndex({ userId: 1, createdAt: -1 });
  await db.collection('icon_libraries').createIndex({ category: 1, orderIndex: 1 });
  await db.collection('otp_codes').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await db.collection('vault_keys').createIndex({ userId: 1 }, { unique: true });
  await db.collection('mcp_tokens').createIndex({ userId: 1 });
  await db.collection('oauth_codes').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
}

export function setTestDb(dbInstance) {
  cachedDb = dbInstance;
  indexesInitialized = true;
}

export async function closeDb() {
  if (cachedClient) {
    await cachedClient.close();
    cachedClient = null;
    cachedDb = null;
    indexesInitialized = false;
  }
}
