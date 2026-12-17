import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { getDb } from '../config/database.js';
import { hashToken, verifyAccessToken } from '../utils/tokens.js';
import { getPublicBaseUrl } from './oauthRoutes.js';

export const mcpRoutes = Router();

async function resolveMcpUser(req) {
  const auth = req.headers.authorization || '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const apiKey = typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : '';
  const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  const token = bearer || apiKey || queryToken;
  if (!token) return null;

  if (token.startsWith('notes_mcp_')) {
    const db = await getDb();
    const record = await db.collection('mcp_tokens').findOne({ _id: hashToken(token) });
    if (!record) return null;
    return { id: record.userId, email: record.email };
  }

  try {
    const payload = verifyAccessToken(token);
    return { id: payload.sub, email: payload.email };
  } catch {
    return null;
  }
}

function textToTiptapJson(text) {
  const paragraphs = String(text || '')
    .split(/\r?\n\r?\n/)
    .map((block) => block.trim())
    .filter(Boolean);

  const content =
    paragraphs.length > 0
      ? paragraphs.map((p) => ({
          type: 'paragraph',
          content: [{ type: 'text', text: p }]
        }))
      : [{ type: 'paragraph' }];

  return JSON.stringify({ type: 'doc', content });
}

async function nextSyncSeq(db, userId) {
  const result = await db
    .collection('users')
    .findOneAndUpdate({ _id: userId }, { $inc: { syncCursor: 1 } }, { returnDocument: 'after' });
  return result?.syncCursor ?? Date.now();
}

function buildMcpServer(db, userId) {
  const server = new McpServer({
    name: 'notes-and-whiteboards-mcp',
    version: '1.0.0'
  });

  server.tool(
    'list_notes',
    'List or search the user synced notes',
    {
      search: z.string().optional().describe('Optional search text'),
      limit: z.number().int().min(1).max(50).optional().default(20)
    },
    async ({ search = '', limit = 20 }) => {
      const notes = await db
        .collection('notes')
        .find({ userId, deletedAt: null })
        .sort({ updatedAt: -1 })
        .limit(100)
        .toArray();

      const q = search.trim().toLowerCase();
      const filtered = q
        ? notes.filter(
            (n) =>
              (n.title || '').toLowerCase().includes(q) ||
              (!n.isEncrypted && (n.contentText || '').toLowerCase().includes(q))
          )
        : notes;

      const summary = filtered.slice(0, limit).map((n) => ({
        id: n._id,
        title: n.title || 'Untitled Note',
        snippet: n.isEncrypted ? '[Encrypted Note]' : (n.contentText || '').slice(0, 160),
        isPinned: Boolean(n.isPinned),
        isEncrypted: Boolean(n.isEncrypted),
        updatedAt: n.updatedAt
      }));

      return { content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }] };
    }
  );

  server.tool(
    'get_note',
    'Get the full content of a note by ID',
    { noteId: z.string().min(1) },
    async ({ noteId }) => {
      const note = await db.collection('notes').findOne({ _id: noteId, userId });
      if (!note) {
        return { content: [{ type: 'text', text: 'Note not found.' }], isError: true };
      }
      if (note.isEncrypted) {
        return { content: [{ type: 'text', text: 'This note is password-encrypted in the Vault.' }] };
      }
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              { id: note._id, title: note.title, content: note.contentText, updatedAt: note.updatedAt },
              null,
              2
            )
          }
        ]
      };
    }
  );

  server.tool(
    'create_note',
    'Create a new note that syncs to the desktop app',
    {
      title: z.string().min(1).max(300),
      content: z.string().max(200000)
    },
    async ({ title, content }) => {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const syncSeq = await nextSyncSeq(db, userId);

      const doc = {
        _id: id,
        userId,
        title,
        contentJson: textToTiptapJson(content),
        contentText: content,
        folderId: null,
        isPinned: false,
        isFavorite: false,
        isArchived: false,
        isEncrypted: false,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
        revision: 1,
        syncSeq
      };
      await db.collection('notes').insertOne(doc);
      return {
        content: [{ type: 'text', text: `Created note "${title}" (id: ${id}). Sync Now in the desktop app to view it.` }]
      };
    }
  );

  server.tool(
    'update_note',
    'Update an existing unencrypted note title or content',
    {
      noteId: z.string().min(1),
      title: z.string().optional(),
      content: z.string().optional()
    },
    async ({ noteId, title, content }) => {
      const existing = await db.collection('notes').findOne({ _id: noteId, userId });
      if (!existing) {
        return { content: [{ type: 'text', text: 'Note not found.' }], isError: true };
      }
      if (existing.isEncrypted) {
        return { content: [{ type: 'text', text: 'Cannot modify an encrypted note via MCP.' }], isError: true };
      }

      const now = new Date().toISOString();
      const syncSeq = await nextSyncSeq(db, userId);
      const updated = {
        ...existing,
        title: title !== undefined ? title : existing.title,
        contentJson: content !== undefined ? textToTiptapJson(content) : existing.contentJson,
        contentText: content !== undefined ? content : existing.contentText,
        updatedAt: now,
        revision: (existing.revision || 1) + 1,
        syncSeq
      };
      await db.collection('notes').replaceOne({ _id: noteId, userId }, updated);
      return { content: [{ type: 'text', text: `Updated note "${updated.title}".` }] };
    }
  );

  server.tool(
    'list_whiteboards',
    'List the user Excalidraw whiteboards',
    { limit: z.number().int().min(1).max(50).optional().default(20) },
    async ({ limit = 20 }) => {
      const boards = await db
        .collection('whiteboards')
        .find({ userId, deletedAt: null })
        .sort({ updatedAt: -1 })
        .limit(limit)
        .toArray();

      const summary = boards.map((b) => ({
        id: b._id,
        title: b.title || 'Untitled Whiteboard',
        isEncrypted: Boolean(b.isEncrypted),
        updatedAt: b.updatedAt
      }));
      return { content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }] };
    }
  );

  server.tool(
    'get_whiteboard',
    'Inspect an Excalidraw whiteboard JSON scene',
    { whiteboardId: z.string().min(1) },
    async ({ whiteboardId }) => {
      const wb = await db.collection('whiteboards').findOne({ _id: whiteboardId, userId });
      if (!wb) return { content: [{ type: 'text', text: 'Whiteboard not found.' }], isError: true };
      if (wb.isEncrypted) return { content: [{ type: 'text', text: 'Whiteboard is password-encrypted.' }] };
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ id: wb._id, title: wb.title, scene: JSON.parse(wb.sceneJson || '{}') }, null, 2)
          }
        ]
      };
    }
  );

  server.tool(
    'create_whiteboard',
    'Create an Excalidraw whiteboard from a JSON array of Excalidraw elements so it syncs to the desktop app',
    {
      title: z.string().min(1).max(300),
      elementsJson: z.string().describe('JSON string of an array of Excalidraw elements')
    },
    async ({ title, elementsJson }) => {
      let elements;
      try {
        elements = JSON.parse(elementsJson);
        if (!Array.isArray(elements)) throw new Error('elementsJson must be a JSON array');
      } catch (err) {
        return { content: [{ type: 'text', text: `Invalid elementsJson: ${err.message}` }], isError: true };
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const syncSeq = await nextSyncSeq(db, userId);

      const doc = {
        _id: id,
        userId,
        title,
        sceneJson: JSON.stringify({ elements, appState: { viewBackgroundColor: '#ffffff' }, files: {} }),
        isPinned: false,
        isFavorite: false,
        isEncrypted: false,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
        revision: 1,
        syncSeq
      };
      await db.collection('whiteboards').insertOne(doc);
      return {
        content: [
          {
            type: 'text',
            text: `Created Excalidraw whiteboard "${title}" (id: ${id}, ${elements.length} elements). Sync Now in the desktop app to view it.`
          }
        ]
      };
    }
  );

  return server;
}

mcpRoutes.all('/', async (req, res, next) => {
  try {
    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed. Use POST for stateless Streamable HTTP MCP.' });
    }

    const user = await resolveMcpUser(req);
    if (!user) {
      const base = getPublicBaseUrl(req);
      res.setHeader('WWW-Authenticate', `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"`);
      return res.status(401).json({
        error: 'Unauthorized. Authenticate via OAuth 2.1 or pass a valid Bearer token.'
      });
    }

    const db = await getDb();
    const server = buildMcpServer(db, user.id);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined
    });

    res.on('close', () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });

    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    return next(err);
  }
});
