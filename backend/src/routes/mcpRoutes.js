import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { getDb } from '../config/database.js';
import { hashToken, verifyAccessToken } from '../utils/tokens.js';
import { markdownToTiptapJson } from '../utils/markdownToTiptap.js';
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
  return markdownToTiptapJson(text);
}

async function nextSyncSeq(db, userId) {
  const result = await db
    .collection('users')
    .findOneAndUpdate({ _id: userId }, { $inc: { syncCursor: 1 } }, { returnDocument: 'after' });
  return result?.syncCursor ?? Date.now();
}

const DIAGRAM_PALETTE = {
  blue: { bg: '#dbeafe', stroke: '#1d4ed8' },
  green: { bg: '#dcfce7', stroke: '#15803d' },
  amber: { bg: '#fef3c7', stroke: '#b45309' },
  purple: { bg: '#f3e8ff', stroke: '#7e22ce' },
  red: { bg: '#fee2e2', stroke: '#b91c1c' },
  cyan: { bg: '#cffafe', stroke: '#0e7490' },
  gray: { bg: '#f1f5f9', stroke: '#334155' }
};

function makeEl(overrides) {
  return {
    angle: 0,
    strokeColor: '#1e293b',
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: 2,
    strokeStyle: 'solid',
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: { type: 3 },
    seed: crypto.randomInt(1, 1000000),
    version: 1,
    versionNonce: crypto.randomInt(1, 1000000),
    isDeleted: false,
    boundElements: [],
    updated: Date.now(),
    link: null,
    locked: false,
    ...overrides
  };
}

function layoutDiagramToExcalidraw({ title, layout = 'horizontal', nodes = [], edges = [] }) {
  const elements = [];
  const nodeMap = new Map();
  const inDegree = new Map();
  const adj = new Map();

  for (const n of nodes) {
    nodeMap.set(n.id, n);
    inDegree.set(n.id, 0);
    adj.set(n.id, []);
  }
  for (const e of edges) {
    if (adj.has(e.from) && inDegree.has(e.to)) {
      adj.get(e.from).push(e.to);
      inDegree.set(e.to, inDegree.get(e.to) + 1);
    }
  }

  // BFS topological rank assignment for clean, non-overlapping layers
  const rank = new Map();
  const queue = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) {
      rank.set(id, 0);
      queue.push(id);
    }
  }
  if (queue.length === 0 && nodes.length > 0) {
    rank.set(nodes[0].id, 0);
    queue.push(nodes[0].id);
  }

  while (queue.length > 0) {
    const cur = queue.shift();
    const curRank = rank.get(cur) || 0;
    for (const nxt of (adj.get(cur) || [])) {
      if (!rank.has(nxt) || rank.get(nxt) < curRank + 1) {
        if (curRank + 1 <= nodes.length) {
          rank.set(nxt, curRank + 1);
          queue.push(nxt);
        }
      }
    }
  }
  for (const n of nodes) {
    if (!rank.has(n.id)) rank.set(n.id, 0);
  }

  // Group nodes by rank
  const layers = new Map();
  for (const n of nodes) {
    const r = rank.get(n.id);
    if (!layers.has(r)) layers.set(r, []);
    layers.get(r).push(n);
  }

  const GAP_PRIMARY = 270;
  const GAP_SECONDARY = 135;
  const positioned = new Map();

  // Optional title header at top
  if (title) {
    elements.push(
      makeEl({
        id: `title-${crypto.randomUUID().slice(0, 8)}`,
        type: 'text',
        x: 60,
        y: 20,
        width: Math.max(240, title.length * 14),
        height: 32,
        text: title,
        originalText: title,
        fontSize: 24,
        fontFamily: 1,
        textAlign: 'left',
        verticalAlign: 'top',
        lineHeight: 1.25,
        strokeColor: '#0f172a',
        roundness: null
      })
    );
  }

  const sortedRanks = Array.from(layers.keys()).sort((a, b) => a - b);
  for (const r of sortedRanks) {
    const layerNodes = layers.get(r);
    layerNodes.forEach((n, idx) => {
      const label = String(n.sublabel ? `${n.label}\n${n.sublabel}` : n.label || n.id);
      const maxLineLen = Math.max(...label.split('\n').map((l) => l.length));
      const w = Math.max(168, Math.min(280, maxLineLen * 9.5 + 42));
      const h = n.shape === 'diamond' ? 104 : n.sublabel ? 84 : 68;

      const x = layout === 'vertical' ? 80 + idx * GAP_PRIMARY : 80 + r * GAP_PRIMARY;
      const y = layout === 'vertical' ? 90 + r * GAP_SECONDARY : 90 + idx * GAP_SECONDARY;

      const palette = DIAGRAM_PALETTE[n.color] || DIAGRAM_PALETTE.blue;
      const boxId = `node-${n.id}`;
      const textId = `text-${n.id}`;
      const shapeType = n.shape === 'ellipse' || n.shape === 'diamond' ? n.shape : 'rectangle';

      const boxEl = makeEl({
        id: boxId,
        type: shapeType,
        x,
        y,
        width: w,
        height: h,
        backgroundColor: palette.bg,
        strokeColor: palette.stroke,
        boundElements: [{ type: 'text', id: textId }]
      });

      const textEl = makeEl({
        id: textId,
        type: 'text',
        x: x + 12,
        y: y + h / 2 - (n.sublabel ? 18 : 10),
        width: w - 24,
        height: n.sublabel ? 36 : 20,
        text: label,
        originalText: label,
        fontSize: 15,
        fontFamily: 1,
        textAlign: 'center',
        verticalAlign: 'middle',
        containerId: boxId,
        lineHeight: 1.25,
        strokeColor: palette.stroke,
        roundness: null
      });

      positioned.set(n.id, { x, y, w, h, boxEl });
      elements.push(boxEl, textEl);
    });
  }

  // Route bound arrows cleanly between nodes
  for (const e of edges) {
    const src = positioned.get(e.from);
    const dst = positioned.get(e.to);
    if (!src || !dst) continue;

    const arrowId = `edge-${crypto.randomUUID().slice(0, 8)}`;
    const startX = layout === 'vertical' ? src.x + src.w / 2 : src.x + src.w;
    const startY = layout === 'vertical' ? src.y + src.h : src.y + src.h / 2;
    const endX = layout === 'vertical' ? dst.x + dst.w / 2 : dst.x;
    const endY = layout === 'vertical' ? dst.y : dst.y + dst.h / 2;
    const dx = endX - startX;
    const dy = endY - startY;

    const arrowBounds = [{ type: 'arrow', id: arrowId }];
    src.boxEl.boundElements.push(...arrowBounds);
    dst.boxEl.boundElements.push(...arrowBounds);

    const arrowEl = makeEl({
      id: arrowId,
      type: 'arrow',
      x: startX,
      y: startY,
      width: Math.max(1, Math.abs(dx)),
      height: Math.max(1, Math.abs(dy)),
      points: [
        [0, 0],
        [dx, dy]
      ],
      strokeStyle: e.style === 'dashed' ? 'dashed' : 'solid',
      strokeColor: '#475569',
      endArrowhead: 'arrow',
      startArrowhead: null,
      startBinding: { elementId: src.boxEl.id, focus: 0, gap: 6 },
      endBinding: { elementId: dst.boxEl.id, focus: 0, gap: 6 },
      boundElements: []
    });

    if (e.label) {
      const lblId = `elbl-${crypto.randomUUID().slice(0, 8)}`;
      arrowEl.boundElements.push({ type: 'text', id: lblId });
      elements.push(arrowEl);
      elements.push(
        makeEl({
          id: lblId,
          type: 'text',
          x: startX + dx / 2 - 40,
          y: startY + dy / 2 - 12,
          width: 80,
          height: 20,
          text: String(e.label),
          originalText: String(e.label),
          fontSize: 13,
          fontFamily: 1,
          textAlign: 'center',
          verticalAlign: 'middle',
          containerId: arrowId,
          lineHeight: 1.2,
          strokeColor: '#334155',
          roundness: null
        })
      );
    } else {
      elements.push(arrowEl);
    }
  }

  return elements;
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
        folderId: n.folderId || null,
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
              {
                id: note._id,
                title: note.title,
                folderId: note.folderId || null,
                content: note.contentText,
                updatedAt: note.updatedAt
              },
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
      content: z.string().max(200000),
      folderId: z.string().nullable().optional()
    },
    async ({ title, content, folderId }) => {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const syncSeq = await nextSyncSeq(db, userId);

      const doc = {
        _id: id,
        userId,
        title,
        contentJson: textToTiptapJson(content),
        contentText: content,
        folderId: folderId || null,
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
    'Update an existing unencrypted note title, content, or folder',
    {
      noteId: z.string().min(1),
      title: z.string().optional(),
      content: z.string().optional(),
      folderId: z.string().nullable().optional()
    },
    async ({ noteId, title, content, folderId }) => {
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
        folderId: folderId !== undefined ? folderId : (existing.folderId ?? null),
        updatedAt: now,
        revision: (existing.revision || 1) + 1,
        syncSeq
      };
      await db.collection('notes').replaceOne({ _id: noteId, userId }, updated);
      return { content: [{ type: 'text', text: `Updated note "${updated.title}".` }] };
    }
  );

  server.tool(
    'list_folders',
    'List all folders in the user workspace so notes can be organized into folders',
    {},
    async () => {
      const folders = await db
        .collection('folders')
        .find({ userId, deletedAt: null })
        .sort({ sortOrder: 1, name: 1 })
        .toArray();
      const summary = folders.map((f) => ({
        id: f._id,
        name: f.name,
        parentId: f.parentId || null,
        updatedAt: f.updatedAt
      }));
      return { content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }] };
    }
  );

  server.tool(
    'create_folder',
    'Create a new folder in the user workspace',
    {
      name: z.string().min(1).max(200),
      parentId: z.string().nullable().optional()
    },
    async ({ name, parentId }) => {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const syncSeq = await nextSyncSeq(db, userId);
      const doc = {
        _id: id,
        userId,
        name: name.trim(),
        parentId: parentId || null,
        sortOrder: 0,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
        revision: 1,
        syncSeq
      };
      await db.collection('folders').insertOne(doc);
      return {
        content: [{ type: 'text', text: `Created folder "${doc.name}" (id: ${id}).` }]
      };
    }
  );

  server.tool(
    'move_note',
    'Move a note into a folder (or pass folderId: null to move it to All Notes root)',
    {
      noteId: z.string().min(1),
      folderId: z.string().nullable()
    },
    async ({ noteId, folderId }) => {
      const existing = await db.collection('notes').findOne({ _id: noteId, userId });
      if (!existing) {
        return { content: [{ type: 'text', text: 'Note not found.' }], isError: true };
      }
      if (folderId) {
        const folder = await db.collection('folders').findOne({ _id: folderId, userId, deletedAt: null });
        if (!folder) {
          return { content: [{ type: 'text', text: 'Target folder not found.' }], isError: true };
        }
      }
      const now = new Date().toISOString();
      const syncSeq = await nextSyncSeq(db, userId);
      await db.collection('notes').updateOne(
        { _id: noteId, userId },
        {
          $set: {
            folderId: folderId || null,
            updatedAt: now,
            revision: (existing.revision || 1) + 1,
            syncSeq
          }
        }
      );
      return {
        content: [{ type: 'text', text: `Moved note "${existing.title}" to ${folderId ? `folder ${folderId}` : 'root'}.` }]
      };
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

  server.tool(
    'create_structured_diagram',
    'Create a clean, non-overlapping Excalidraw architecture, flowchart, or system diagram from semantic nodes and edges with automatic layout and bound arrows',
    {
      title: z.string().min(1).max(300),
      layout: z.enum(['horizontal', 'vertical']).optional().default('horizontal'),
      nodes: z
        .array(
          z.object({
            id: z.string().min(1),
            label: z.string().min(1),
            sublabel: z.string().optional(),
            shape: z.enum(['rectangle', 'ellipse', 'diamond']).optional().default('rectangle'),
            color: z.enum(['blue', 'green', 'amber', 'purple', 'red', 'cyan', 'gray']).optional().default('blue')
          })
        )
        .min(1)
        .max(60),
      edges: z
        .array(
          z.object({
            from: z.string().min(1),
            to: z.string().min(1),
            label: z.string().optional(),
            style: z.enum(['solid', 'dashed']).optional().default('solid')
          })
        )
        .optional()
        .default([])
    },
    async ({ title, layout, nodes, edges }) => {
      const elements = layoutDiagramToExcalidraw({ title, layout, nodes, edges });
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
            text: `Created structured Excalidraw diagram "${title}" (id: ${id}, ${nodes.length} nodes, ${edges.length} edges). Click Sync Now in your Notes desktop app to view and edit it.`
          }
        ]
      };
    }
  );

  server.tool(
    'update_whiteboard',
    'Replace an existing unencrypted whiteboard with a new structured diagram or updated title',
    {
      whiteboardId: z.string().min(1),
      title: z.string().min(1).max(300).optional(),
      layout: z.enum(['horizontal', 'vertical']).optional().default('horizontal'),
      nodes: z
        .array(
          z.object({
            id: z.string().min(1),
            label: z.string().min(1),
            sublabel: z.string().optional(),
            shape: z.enum(['rectangle', 'ellipse', 'diamond']).optional().default('rectangle'),
            color: z.enum(['blue', 'green', 'amber', 'purple', 'red', 'cyan', 'gray']).optional().default('blue')
          })
        )
        .optional(),
      edges: z
        .array(
          z.object({
            from: z.string().min(1),
            to: z.string().min(1),
            label: z.string().optional(),
            style: z.enum(['solid', 'dashed']).optional().default('solid')
          })
        )
        .optional()
    },
    async ({ whiteboardId, title, layout, nodes, edges }) => {
      const existing = await db.collection('whiteboards').findOne({ _id: whiteboardId, userId });
      if (!existing) return { content: [{ type: 'text', text: 'Whiteboard not found.' }], isError: true };
      if (existing.isEncrypted) return { content: [{ type: 'text', text: 'Cannot modify encrypted whiteboard.' }], isError: true };

      const nextTitle = title || existing.title;
      const nextSceneJson = nodes
        ? JSON.stringify({
            elements: layoutDiagramToExcalidraw({ title: nextTitle, layout, nodes, edges: edges || [] }),
            appState: { viewBackgroundColor: '#ffffff' },
            files: {}
          })
        : existing.sceneJson;

      const now = new Date().toISOString();
      const syncSeq = await nextSyncSeq(db, userId);
      await db.collection('whiteboards').replaceOne(
        { _id: whiteboardId, userId },
        {
          ...existing,
          title: nextTitle,
          sceneJson: nextSceneJson,
          updatedAt: now,
          revision: (existing.revision || 1) + 1,
          syncSeq
        }
      );

      return {
        content: [{ type: 'text', text: `Updated whiteboard "${nextTitle}". Click Sync Now in the desktop app to view changes.` }]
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
