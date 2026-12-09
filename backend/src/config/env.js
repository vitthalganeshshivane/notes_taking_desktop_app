import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017'),
  MONGODB_DATABASE: z.string().min(1).default('notes_sync'),
  JWT_ACCESS_SECRET: z.string().min(16).default('dev-access-secret-change-in-production-32chars'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev-refresh-secret-change-in-production-32chars'),
  CORS_ORIGINS: z.string().default('*'),
  APPLICATION_URL: z.string().default('http://localhost:4000'),
  VEYRON_GATEWAY_URL: z.string().default('https://veyron-gateway.duckdns.org/api/v1/emails/send'),
  VEYRON_API_KEY: z.string().default(''),
  SMTP_HOST: z.string().default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_USER: z.string().default(''),
  SMTP_PASS: z.string().default(''),
  ENCRYPTION_RECOVERY_SECRET: z.string().min(16).default('dev-recovery-secret-change-in-production-32chars')
});

export const env = envSchema.parse(process.env);
