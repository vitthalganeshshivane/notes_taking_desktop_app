import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import app from '../app.js';
import { setTestDb } from '../src/config/database.js';

function createInMemoryMongoDb() {
  const stores = new Map();

  function getCol(name) {
    if (!stores.has(name)) stores.set(name, []);
    const arr = stores.get(name);

    const matches = (doc, query = {}) => {
      return Object.entries(query).every(([k, v]) => {
        if (v && typeof v === 'object' && '$gt' in v) {
          return doc[k] > v.$gt;
        }
        return doc[k] === v;
      });
    };

    return {
      async findOne(query) {
        return arr.find((d) => matches(d, query)) || null;
      },
      async insertOne(doc) {
        arr.push(structuredClone(doc));
        return { insertedId: doc._id };
      },
      async replaceOne(query, doc, opts = {}) {
        const idx = arr.findIndex((d) => matches(d, query));
        if (idx >= 0) {
          arr[idx] = structuredClone(doc);
        } else if (opts.upsert) {
          arr.push(structuredClone(doc));
        }
      },
      async updateOne(query, update) {
        const doc = arr.find((d) => matches(d, query));
        if (doc && update.$set) Object.assign(doc, update.$set);
      },
      async updateMany(query, update) {
        for (const doc of arr) {
          if (matches(doc, query) && update.$set) Object.assign(doc, update.$set);
        }
      },
      async findOneAndUpdate(query, update) {
        const doc = arr.find((d) => matches(d, query));
        if (!doc) return null;
        if (update.$inc) {
          for (const [k, v] of Object.entries(update.$inc)) {
            doc[k] = (doc[k] || 0) + v;
          }
        }
        return structuredClone(doc);
      },
      async deleteOne(query) {
        const idx = arr.findIndex((d) => matches(d, query));
        if (idx >= 0) arr.splice(idx, 1);
      },
      async deleteMany(query) {
        let deletedCount = 0;
        for (let i = arr.length - 1; i >= 0; i--) {
          if (matches(arr[i], query)) {
            arr.splice(i, 1);
            deletedCount++;
          }
        }
        return { deletedCount };
      },
      async bulkWrite(ops) {
        for (const op of ops) {
          if (op.replaceOne) {
            const { filter, replacement, upsert } = op.replaceOne;
            const idx = arr.findIndex((d) => matches(d, filter));
            if (idx >= 0) arr[idx] = structuredClone(replacement);
            else if (upsert) arr.push(structuredClone(replacement));
          }
        }
      },
      aggregate() {
        const groups = new Map();
        for (const d of arr) {
          const g = groups.get(d.category) || { _id: d.category, count: 0, updatedAt: d.updatedAt };
          g.count++;
          groups.set(d.category, g);
        }
        return {
          async toArray() {
            return Array.from(groups.values()).sort((a, b) => a._id.localeCompare(b._id));
          }
        };
      },
      find(query = {}) {
        let filtered = arr.filter((d) => matches(d, query)).map((d) => structuredClone(d));
        const cursor = {
          sort(spec) {
            const [[key, dir]] = Object.entries(spec);
            filtered.sort((a, b) => (a[key] > b[key] ? dir : a[key] < b[key] ? -dir : 0));
            return cursor;
          },
          limit(n) {
            filtered = filtered.slice(0, n);
            return cursor;
          },
          async toArray() {
            return filtered;
          }
        };
        return cursor;
      }
    };
  }

  return {
    collection: getCol,
    clearAll: () => stores.clear()
  };
}

describe('Standalone Express Backend API', () => {
  let server;
  let baseUrl;
  let mockDb;

  before(async () => {
    mockDb = createInMemoryMongoDb();
    setTestDb(mockDb);
    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    mockDb.clearAll();
  });

  it('responds healthy on GET /health', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.status, 'ok');
  });

  it('supports signup, login, idempotent push, conflict detection, pull, backup, and account deletion', async () => {
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'dev@example.com', password: 'password123', displayName: 'Dev' })
    });
    assert.equal(signupRes.status, 201);
    const { accessToken, refreshToken } = await signupRes.json();
    assert.ok(accessToken);
    assert.ok(refreshToken);

    // Push note with idempotency key
    const pushBody = {
      items: [
        {
          queueId: 1,
          entityType: 'note',
          entityId: 'note-1',
          operation: 'upsert',
          idempotencyKey: 'idem-1',
          payload: {
            title: 'Cloud Note',
            content_json: '{"type":"doc","content":[]}',
            content_text: 'Hello cloud',
            cloud_revision: 0
          }
        }
      ]
    };

    const push1 = await fetch(`${baseUrl}/api/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(pushBody)
    });
    const push1Data = await push1.json();
    assert.equal(push1Data.results[0].status, 'accepted');
    assert.equal(push1Data.results[0].revision, 1);

    // Retry same idempotency key -> returns cached response without bumping revision
    const pushRetry = await fetch(`${baseUrl}/api/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(pushBody)
    });
    const pushRetryData = await pushRetry.json();
    assert.equal(pushRetryData.results[0].revision, 1);

    // Concurrent edit with stale baseRevision=0 -> returns conflict
    const pushConflict = await fetch(`${baseUrl}/api/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({
        items: [
          {
            queueId: 2,
            entityType: 'note',
            entityId: 'note-1',
            operation: 'upsert',
            idempotencyKey: 'idem-2',
            payload: { title: 'Stale', content_json: '{}', content_text: 'Stale', cloud_revision: 0 }
          }
        ]
      })
    });
    const conflictData = await pushConflict.json();
    assert.equal(conflictData.results[0].status, 'conflict');

    // Push whiteboard with idempotency key
    const wbPush = await fetch(`${baseUrl}/api/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({
        items: [
          {
            queueId: 3,
            entityType: 'whiteboard',
            entityId: 'wb-1',
            operation: 'upsert',
            idempotencyKey: 'idem-wb-1',
            payload: {
              title: 'Cloud Whiteboard',
              scene_json: '{"elements":[{"id":"e1","type":"rectangle"}],"appState":{},"files":{}}',
              cloud_revision: 0
            }
          }
        ]
      })
    });
    const wbPushData = await wbPush.json();
    assert.equal(wbPushData.results[0].status, 'accepted');

    // Pull changes
    const pullRes = await fetch(`${baseUrl}/api/sync/pull?cursor=0`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const pullData = await pullRes.json();
    assert.equal(pullData.changes.length, 2);
    assert.equal(pullData.nextCursor, 2);

    // Create & list cloud backup
    const backupRes = await fetch(`${baseUrl}/api/backups`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ noteCount: 1, snapshotJson: '{"notes":[]}' })
    });
    assert.equal(backupRes.status, 201);

    // Delete account
    const delRes = await fetch(`${baseUrl}/api/account`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    assert.equal(delRes.status, 200);
  });

  it('restricts library upload to vitthalganeshshivane@gmail.com while allowing all signed-in users to read', async () => {
    const adminSignup = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'vitthalganeshshivane@gmail.com', password: 'password123', displayName: 'Vitthal' })
    });
    const { accessToken: adminToken } = await adminSignup.json();

    const userSignup = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'normaluser@example.com', password: 'password123', displayName: 'User' })
    });
    const { accessToken: userToken } = await userSignup.json();

    // Normal user cannot upload (403 Forbidden)
    const forbiddenRes = await fetch(`${baseUrl}/api/libraries/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
      body: JSON.stringify({ category: 'Test', libraryItems: [{ id: 'i1', elements: [{ id: 'e1', type: 'rectangle' }] }] })
    });
    assert.equal(forbiddenRes.status, 403);

    // Admin (vitthalganeshshivane@gmail.com) CAN upload (201 Created)
    const okUpload = await fetch(`${baseUrl}/api/libraries/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ category: 'Cloud Icons', libraryItems: [{ id: 'i1', name: 'Box', elements: [{ id: 'e1', type: 'rectangle' }] }] })
    });
    assert.equal(okUpload.status, 201);

    // Normal user CAN list categories and fetch items
    const catsRes = await fetch(`${baseUrl}/api/libraries/categories`, {
      headers: { Authorization: `Bearer ${userToken}` }
    });
    const catsData = await catsRes.json();
    assert.equal(catsData.isAdmin, false);
    assert.equal(catsData.categories.length, 1);
    assert.equal(catsData.categories[0].category, 'Cloud Icons');

    const itemsRes = await fetch(`${baseUrl}/api/libraries?category=Cloud%20Icons`, {
      headers: { Authorization: `Bearer ${userToken}` }
    });
    const itemsData = await itemsRes.json();
    assert.equal(itemsData.items.length, 1);
  });

  it('supports Veyron SMTP Email OTP account password reset and vault DEK recovery', async () => {
    // Configure mock Veyron env and stub global fetch
    process.env.VEYRON_API_KEY = 'vsg_live_test';
    process.env.SMTP_USER = 'test@gmail.com';
    process.env.SMTP_PASS = 'app-pass';
    const { env } = await import('../src/config/env.js');
    env.VEYRON_API_KEY = 'vsg_live_test';
    env.SMTP_USER = 'test@gmail.com';
    env.SMTP_PASS = 'app-pass';

    let capturedOtp = null;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      if (String(url).includes('veyron')) {
        const body = JSON.parse(opts.body);
        const match = /(\d{6})/.exec(body.subject);
        capturedOtp = match?.[1];
        return new Response(JSON.stringify({ jobId: 'job-1' }), { status: 200 });
      }
      return origFetch(url, opts);
    };

    try {
      const signup = await fetch(`${baseUrl}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'otp@example.com', password: 'oldpassword1', displayName: 'OTP' })
      });
      const { accessToken } = await signup.json();

      // 1. Escrow vault DEK
      const dekHex = 'a'.repeat(64);
      const escrowRes = await fetch(`${baseUrl}/api/vault/escrow`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ dekHex, passwordSalt: '1234567890abcdef', wrappedDekByPassword: '{"v":1,"iv":"00","tag":"00","ct":"00"}' })
      });
      assert.equal(escrowRes.status, 200);

      // 2. Request vault recovery OTP
      const otpVaultReq = await fetch(`${baseUrl}/api/auth/otp/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'otp@example.com', purpose: 'vault_password_reset' })
      });
      assert.equal(otpVaultReq.status, 200);
      assert.ok(capturedOtp);

      // 3. Recover DEK with OTP
      const recoverRes = await fetch(`${baseUrl}/api/vault/recover`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ otp: capturedOtp })
      });
      assert.equal(recoverRes.status, 200);
      const recoverData = await recoverRes.json();
      assert.equal(recoverData.dekHex, dekHex);

      // 4. Request account password reset OTP & reset password
      const otpAccReq = await fetch(`${baseUrl}/api/auth/otp/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'otp@example.com', purpose: 'account_password_reset' })
      });
      assert.equal(otpAccReq.status, 200);

      const resetRes = await fetch(`${baseUrl}/api/auth/password/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'otp@example.com', otp: capturedOtp, newPassword: 'newpassword123' })
      });
      assert.equal(resetRes.status, 200);

      // 5. Login with new password
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'otp@example.com', password: 'newpassword123' })
      });
      assert.equal(loginRes.status, 200);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('exposes stateless Streamable HTTP MCP server at /mcp with personal token auth', async () => {
    const signup = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'mcp@example.com', password: 'password123', displayName: 'MCP' })
    });
    const { accessToken } = await signup.json();

    // Unauthenticated /mcp -> 401 with WWW-Authenticate resource_metadata
    const unauth = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' })
    });
    assert.equal(unauth.status, 401);
    assert.ok(unauth.headers.get('www-authenticate')?.includes('.well-known/oauth-protected-resource'));

    // Discovery metadata endpoints
    const prmRes = await fetch(`${baseUrl}/.well-known/oauth-protected-resource`);
    assert.equal(prmRes.status, 200);
    const prm = await prmRes.json();
    assert.ok(prm.authorization_servers.length >= 1);

    const asmRes = await fetch(`${baseUrl}/.well-known/oauth-authorization-server`);
    assert.equal(asmRes.status, 200);
    const asm = await asmRes.json();
    assert.ok(asm.registration_endpoint.endsWith('/oauth/register'));

    // Dynamic Client Registration (RFC 7591)
    const regRes = await fetch(`${baseUrl}/oauth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_name: 'Gemini Test', redirect_uris: ['https://gemini.google.com/callback'] })
    });
    assert.equal(regRes.status, 201);
    const regData = await regRes.json();
    assert.ok(regData.client_id);

    // PKCE Authorize -> Code -> Token Exchange
    const verifier = 'test-pkce-code-verifier-1234567890abcdef';
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const authRes = await fetch(`${baseUrl}/oauth/authorize`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: regData.client_id,
        redirect_uri: 'https://gemini.google.com/callback',
        state: 'xyz',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        email: 'mcp@example.com',
        password: 'password123'
      })
    });
    assert.equal(authRes.status, 302);
    const location = new URL(authRes.headers.get('location'));
    const code = location.searchParams.get('code');
    assert.ok(code);
    assert.equal(location.searchParams.get('state'), 'xyz');

    const tokenExchange = await fetch(`${baseUrl}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: verifier,
        redirect_uri: 'https://gemini.google.com/callback'
      })
    });
    assert.equal(tokenExchange.status, 200);
    const oauthTokens = await tokenExchange.json();
    assert.ok(oauthTokens.access_token);

    // Call /mcp tools/list using OAuth access_token
    const oauthListRes = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${oauthTokens.access_token}`
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
    });
    assert.equal(oauthListRes.status, 200);

    // Generate personal MCP token
    const tokenRes = await fetch(`${baseUrl}/api/account/mcp-token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    assert.equal(tokenRes.status, 201);
    const { token } = await tokenRes.json();
    assert.ok(token.startsWith('notes_mcp_'));

    // Call tools/list via Streamable HTTP MCP
    const listRes = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
    });
    assert.equal(listRes.status, 200);
    const listText = await listRes.text();
    assert.ok(listText.includes('create_note'));
    assert.ok(listText.includes('create_whiteboard'));
  });
});
