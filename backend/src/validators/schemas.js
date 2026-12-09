import { z } from 'zod';

export const signupSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(8).max(128),
  displayName: z.string().trim().min(1).max(80).optional().default('')
});

export const loginSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(1).max(128)
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(10)
});

export const syncPushSchema = z.object({
  items: z
    .array(
      z.object({
        queueId: z.number().int().optional(),
        entityType: z.enum(['note', 'folder', 'tag', 'whiteboard']),
        entityId: z.string().min(1).max(128),
        operation: z.enum(['upsert', 'delete']),
        idempotencyKey: z.string().min(1).max(128),
        payload: z.record(z.string(), z.unknown())
      })
    )
    .max(100)
});

export const createBackupSchema = z.object({
  noteCount: z.number().int().min(0),
  snapshotJson: z.string().min(2).max(15_000_000)
});
