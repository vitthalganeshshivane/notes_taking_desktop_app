import crypto from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { getDb } from '../config/database.js';
import { env } from '../config/env.js';
import { signAccessToken, signRefreshToken, verifyRefreshToken, hashToken } from '../utils/tokens.js';

export const oauthRoutes = Router();

export function getPublicBaseUrl(req) {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  if (host && !host.includes('127.0.0.1') && !host.includes('localhost')) {
    return `${proto}://${host}`;
  }
  if (host) {
    return `${proto}://${host}`;
  }
  return env.APPLICATION_URL.replace(/\/+$/, '');
}

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderAuthorizePage({ clientName, clientId, redirectUri, state, codeChallenge, codeChallengeMethod, scope, error = '' }) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Authorize Notes Access</title>
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #f5f5f7; color: #1d1d1f; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 16px; }
    .card { width: 100%; max-width: 400px; background: #ffffff; border: 1px solid rgba(0,0,0,0.09); border-radius: 16px; padding: 28px; box-shadow: 0 12px 32px rgba(0,0,0,0.08); }
    .badge { display: inline-block; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: #b45309; background: #fef3c7; padding: 4px 10px; border-radius: 999px; margin-bottom: 12px; }
    h1 { margin: 0 0 8px; font-size: 20px; font-weight: 700; }
    p { margin: 0 0 18px; font-size: 13.5px; color: #5e5e63; line-height: 1.5; }
    label { display: block; font-size: 12.5px; font-weight: 600; margin-bottom: 5px; }
    input[type="email"], input[type="password"] { width: 100%; box-sizing: border-box; padding: 10px 12px; border-radius: 8px; border: 1px solid #d1d5db; font-size: 14px; margin-bottom: 14px; }
    .err { background: #fee2e2; color: #b91c1c; padding: 9px 12px; border-radius: 8px; font-size: 13px; margin-bottom: 14px; }
    button { width: 100%; padding: 11px; border: none; border-radius: 9px; background: #007aff; color: #fff; font-size: 14px; font-weight: 600; cursor: pointer; }
    button:hover { background: #0066d6; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">Notes &amp; Whiteboards OAuth</div>
    <h1>Connect ${escapeHtml(clientName || 'Gemini')}</h1>
    <p>Sign in with your Notes account to authorize access to your unencrypted notes and Excalidraw whiteboards.</p>
    ${error ? `<div class="err">${escapeHtml(error)}</div>` : ''}
    <form method="POST" action="/oauth/authorize">
      <input type="hidden" name="client_id" value="${escapeHtml(clientId)}" />
      <input type="hidden" name="redirect_uri" value="${escapeHtml(redirectUri)}" />
      <input type="hidden" name="state" value="${escapeHtml(state)}" />
      <input type="hidden" name="code_challenge" value="${escapeHtml(codeChallenge)}" />
      <input type="hidden" name="code_challenge_method" value="${escapeHtml(codeChallengeMethod)}" />
      <input type="hidden" name="scope" value="${escapeHtml(scope)}" />
      <label for="email">Notes Account Email</label>
      <input id="email" name="email" type="email" required placeholder="you@example.com" />
      <label for="password">Password</label>
      <input id="password" name="password" type="password" required placeholder="Your Notes password" />
      <button type="submit">Authorize &amp; Connect</button>
    </form>
  </div>
</body>
</html>`;
}

// RFC 9728 Protected Resource Metadata
function protectedResourceHandler(req, res) {
  const base = getPublicBaseUrl(req);
  res.json({
    resource: `${base}/mcp`,
    authorization_servers: [base],
    bearer_methods_supported: ['header'],
    scopes_supported: ['notes:read', 'notes:write', 'whiteboards:read', 'whiteboards:write']
  });
}

oauthRoutes.get('/.well-known/oauth-protected-resource', protectedResourceHandler);
oauthRoutes.get('/.well-known/oauth-protected-resource/mcp', protectedResourceHandler);

// RFC 8414 Authorization Server Metadata
function authServerMetadataHandler(req, res) {
  const base = getPublicBaseUrl(req);
  res.json({
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/oauth/token`,
    registration_endpoint: `${base}/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    scopes_supported: ['notes:read', 'notes:write', 'whiteboards:read', 'whiteboards:write']
  });
}

oauthRoutes.get('/.well-known/oauth-authorization-server', authServerMetadataHandler);
oauthRoutes.get('/.well-known/openid-configuration', authServerMetadataHandler);

// RFC 7591 Dynamic Client Registration
oauthRoutes.post('/oauth/register', async (req, res, next) => {
  try {
    const body = req.body || {};
    const redirectUris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
    const clientName = typeof body.client_name === 'string' ? body.client_name : 'MCP Client';
    const clientId = `mcp_client_${crypto.randomBytes(12).toString('hex')}`;
    const authMethod = body.token_endpoint_auth_method || 'client_secret_post';
    const clientSecret = authMethod === 'none' ? undefined : crypto.randomBytes(24).toString('hex');
    const issuedAt = Math.floor(Date.now() / 1000);

    const db = await getDb();
    await db.collection('oauth_clients').insertOne({
      _id: clientId,
      clientName,
      redirectUris,
      authMethod,
      clientSecretHash: clientSecret ? hashToken(clientSecret) : null,
      createdAt: new Date().toISOString()
    });

    const resp = {
      client_id: clientId,
      client_id_issued_at: issuedAt,
      client_name: clientName,
      redirect_uris: redirectUris,
      grant_types: Array.isArray(body.grant_types) ? body.grant_types : ['authorization_code', 'refresh_token'],
      response_types: Array.isArray(body.response_types) ? body.response_types : ['code'],
      token_endpoint_auth_method: authMethod
    };
    if (clientSecret) {
      resp.client_secret = clientSecret;
      resp.client_secret_expires_at = 0;
    }
    return res.status(201).json(resp);
  } catch (err) {
    return next(err);
  }
});

// Authorization Endpoint (GET displays login/consent page)
oauthRoutes.get('/oauth/authorize', async (req, res, next) => {
  try {
    const {
      client_id: clientId = '',
      redirect_uri: redirectUri = '',
      state = '',
      code_challenge: codeChallenge = '',
      code_challenge_method: codeChallengeMethod = 'S256',
      scope = 'notes:read notes:write whiteboards:read whiteboards:write'
    } = req.query;

    if (!redirectUri) {
      return res.status(400).send('Missing redirect_uri');
    }

    const db = await getDb();
    const client = clientId ? await db.collection('oauth_clients').findOne({ _id: String(clientId) }) : null;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(
      renderAuthorizePage({
        clientName: client?.clientName || 'Gemini',
        clientId: String(clientId),
        redirectUri: String(redirectUri),
        state: String(state),
        codeChallenge: String(codeChallenge),
        codeChallengeMethod: String(codeChallengeMethod),
        scope: String(scope)
      })
    );
  } catch (err) {
    return next(err);
  }
});

// Authorization Endpoint (POST verifies Notes email & password, issues auth code)
oauthRoutes.post('/oauth/authorize', async (req, res, next) => {
  try {
    const {
      client_id: clientId = '',
      redirect_uri: redirectUri = '',
      state = '',
      code_challenge: codeChallenge = '',
      code_challenge_method: codeChallengeMethod = 'S256',
      scope = '',
      email = '',
      password = ''
    } = req.body || {};

    const db = await getDb();
    const client = clientId ? await db.collection('oauth_clients').findOne({ _id: String(clientId) }) : null;

    const normalizedEmail = String(email).toLowerCase().trim();
    const user = await db.collection('users').findOne({ email: normalizedEmail });
    const valid = user && (await bcrypt.compare(String(password), user.passwordHash));

    if (!valid) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(401).send(
        renderAuthorizePage({
          clientName: client?.clientName || 'Gemini',
          clientId,
          redirectUri,
          state,
          codeChallenge,
          codeChallengeMethod,
          scope,
          error: 'Invalid Notes email or password.'
        })
      );
    }

    const code = crypto.randomBytes(24).toString('hex');
    await db.collection('oauth_codes').insertOne({
      _id: hashToken(code),
      userId: user._id,
      email: user.email,
      clientId: String(clientId),
      redirectUri: String(redirectUri),
      codeChallenge: String(codeChallenge),
      codeChallengeMethod: String(codeChallengeMethod || 'S256'),
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      createdAt: new Date().toISOString()
    });

    const target = new URL(String(redirectUri));
    target.searchParams.set('code', code);
    if (state) target.searchParams.set('state', String(state));
    return res.redirect(302, target.toString());
  } catch (err) {
    return next(err);
  }
});

// Token Endpoint (Authorization Code + PKCE S256 & Refresh Token)
oauthRoutes.post('/oauth/token', async (req, res, next) => {
  try {
    const body = req.body || {};
    const grantType = body.grant_type;
    const db = await getDb();

    if (grantType === 'authorization_code') {
      const { code, code_verifier: codeVerifier, redirect_uri: redirectUri } = body;
      if (!code) return res.status(400).json({ error: 'invalid_request', error_description: 'Missing code' });

      const codeHash = hashToken(String(code));
      const record = await db.collection('oauth_codes').findOne({ _id: codeHash });
      if (!record || record.expiresAt < new Date()) {
        return res.status(400).json({ error: 'invalid_grant', error_description: 'Authorization code invalid or expired' });
      }
      if (redirectUri && record.redirectUri && String(redirectUri) !== record.redirectUri) {
        return res.status(400).json({ error: 'invalid_grant', error_description: 'redirect_uri mismatch' });
      }
      if (record.codeChallenge) {
        if (!codeVerifier) {
          return res.status(400).json({ error: 'invalid_grant', error_description: 'Missing code_verifier' });
        }
        const computed = crypto.createHash('sha256').update(String(codeVerifier)).digest('base64url');
        if (computed !== record.codeChallenge) {
          return res.status(400).json({ error: 'invalid_grant', error_description: 'PKCE verification failed' });
        }
      }

      await db.collection('oauth_codes').deleteOne({ _id: codeHash });

      const user = await db.collection('users').findOne({ _id: record.userId });
      if (!user) return res.status(400).json({ error: 'invalid_grant' });

      const accessToken = signAccessToken(user);
      const refreshToken = signRefreshToken(user);
      await db.collection('refresh_tokens').insertOne({
        _id: crypto.randomUUID(),
        userId: user._id,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + 30 * 86400 * 1000),
        revokedAt: null,
        createdAt: new Date().toISOString()
      });

      return res.json({
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: 900,
        refresh_token: refreshToken
      });
    }

    if (grantType === 'refresh_token') {
      const { refresh_token: refreshToken } = body;
      if (!refreshToken) return res.status(400).json({ error: 'invalid_request' });

      const payload = verifyRefreshToken(String(refreshToken));
      const tokenHash = hashToken(String(refreshToken));
      const stored = await db.collection('refresh_tokens').findOne({ tokenHash, revokedAt: null });
      if (!stored || stored.expiresAt < new Date()) {
        return res.status(400).json({ error: 'invalid_grant' });
      }
      const user = await db.collection('users').findOne({ _id: payload.sub });
      if (!user) return res.status(400).json({ error: 'invalid_grant' });

      await db.collection('refresh_tokens').updateOne({ _id: stored._id }, { $set: { revokedAt: new Date().toISOString() } });
      const nextAccess = signAccessToken(user);
      const nextRefresh = signRefreshToken(user);
      await db.collection('refresh_tokens').insertOne({
        _id: crypto.randomUUID(),
        userId: user._id,
        tokenHash: hashToken(nextRefresh),
        expiresAt: new Date(Date.now() + 30 * 86400 * 1000),
        revokedAt: null,
        createdAt: new Date().toISOString()
      });

      return res.json({
        access_token: nextAccess,
        token_type: 'Bearer',
        expires_in: 900,
        refresh_token: nextRefresh
      });
    }

    return res.status(400).json({ error: 'unsupported_grant_type' });
  } catch (err) {
    return next(err);
  }
});
