import { z } from 'zod';

export const uuidSchema = z.string().min(1).max(128);

export const noteCreateSchema = z.object({
  title: z.string().max(500).optional().default(''),
  contentJson: z.string().max(5_000_000).optional(),
  contentText: z.string().max(2_000_000).optional().default(''),
  folderId: uuidSchema.nullable().optional().default(null),
  isPinned: z.boolean().optional().default(false),
  isFavorite: z.boolean().optional().default(false)
});

export const noteUpdateSchema = z.object({
  id: uuidSchema,
  title: z.string().max(500).optional(),
  contentJson: z.string().max(5_000_000).optional(),
  contentText: z.string().max(2_000_000).optional(),
  folderId: uuidSchema.nullable().optional(),
  isPinned: z.boolean().optional(),
  isFavorite: z.boolean().optional(),
  isArchived: z.boolean().optional()
});

export const noteListFilterSchema = z.object({
  collection: z
    .enum(['all', 'recent', 'favorites', 'pinned', 'archived', 'trash', 'folder', 'tag'])
    .default('all'),
  folderId: uuidSchema.nullable().optional(),
  tagId: uuidSchema.nullable().optional(),
  search: z.string().max(300).optional().default(''),
  sortBy: z.enum(['updated_at', 'created_at', 'title']).optional().default('updated_at'),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc')
});

export const whiteboardCreateSchema = z.object({
  title: z.string().max(500).optional().default('Untitled Whiteboard'),
  sceneJson: z.string().max(25_000_000).optional(),
  isPinned: z.boolean().optional().default(false),
  isFavorite: z.boolean().optional().default(false)
});

export const whiteboardUpdateSchema = z.object({
  id: uuidSchema,
  title: z.string().max(500).optional(),
  sceneJson: z.string().max(25_000_000).optional(),
  isPinned: z.boolean().optional(),
  isFavorite: z.boolean().optional()
});

export const whiteboardListFilterSchema = z.object({
  search: z.string().max(300).optional().default(''),
  includeDeleted: z.boolean().optional().default(false)
});

export const folderCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  parentId: uuidSchema.nullable().optional().default(null)
});

export const folderRenameSchema = z.object({
  id: uuidSchema,
  name: z.string().trim().min(1).max(120)
});

export const folderMoveSchema = z.object({
  id: uuidSchema,
  parentId: uuidSchema.nullable()
});

export const tagCreateSchema = z.object({
  name: z.string().trim().min(1).max(60),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().default('#007AFF')
});

export const noteTagsSetSchema = z.object({
  noteId: uuidSchema,
  tagIds: z.array(uuidSchema).max(50)
});

export const preferenceSetSchema = z.object({
  key: z.enum([
    'designLanguage',
    'appearance',
    'sidebarWidth',
    'notesListWidth',
    'sidebarCollapsed',
    'notesListCollapsed',
    'editorWidth',
    'fontSize',
    'autoBackupEnabled',
    'launchAtStartup',
    'minimizeToTray',
    'syncServerUrl',
    'autoSyncEnabled',
    'autoSyncIntervalMinutes'
  ]),
  value: z.unknown()
});

export const authCredentialsSchema = z.object({
  serverUrl: z.string().url(),
  email: z.string().email().max(200),
  password: z.string().min(8).max(128),
  displayName: z.string().trim().min(1).max(80).optional()
});

export const resolveConflictSchema = z.object({
  conflictNoteId: uuidSchema,
  resolution: z.enum(['keep_both', 'keep_conflict_as_primary', 'discard_conflict'])
});
