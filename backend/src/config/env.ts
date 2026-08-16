import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// NOTE: this module reads process.env at import time. server.ts imports
// 'dotenv/config' as its very first import specifically so .env is loaded
// into process.env before this module is evaluated.

const __dirname = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(__dirname, '..', '..'); // backend/

export const PORT = Number(process.env.PORT ?? 3001);

export const DB_PATH = process.env.DB_PATH ?? join(backendRoot, 'data', 'insightforge.db');

export const REPORTS_DIR = process.env.REPORTS_DIR ?? join(backendRoot, 'storage', 'reports');

// Guards the internal n8n -> backend callback endpoint. Required, no
// fallback: an unset/guessable auth token on the callback route would let
// anything on the machine forge job-completion events, so we fail loudly at
// startup instead of silently accepting requests with a default secret.
function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === '') {
    throw new Error(
      `Missing required environment variable: ${name}. Copy backend/.env.example to backend/.env and set a real value.`,
    );
  }
  return value;
}

export const INTERNAL_CALLBACK_TOKEN = requireEnv('INTERNAL_CALLBACK_TOKEN');

// Phase 3: backend -> n8n webhook trigger. Required, no fallback -- same
// reasoning as INTERNAL_CALLBACK_TOKEN above (a missing/guessable webhook
// token would be a real security gap, not just a broken dev setup).
export const N8N_WEBHOOK_URL = requireEnv('N8N_WEBHOOK_URL');
export const N8N_WEBHOOK_TOKEN = requireEnv('N8N_WEBHOOK_TOKEN');

// Phase 4: SMTP delivery config. Deliberately NOT required at startup (unlike
// the two tokens above) -- per the architecture doc, SMTP failure must never
// fail a job (the PDF already exists by the time email is attempted), so an
// unconfigured/placeholder SMTP setup should degrade to "email not sent,
// recorded as an error" rather than refusing to boot the whole backend.
// getSmtpConfig() below returns null when any required value is missing or
// still a placeholder, and callers must treat that as "not configured".
export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  appPassword: string;
  fromName: string;
}

const PLACEHOLDER_MARKERS = ['changeme'];

function isPlaceholder(value: string | undefined): boolean {
  if (!value) return true;
  const lower = value.toLowerCase();
  return PLACEHOLDER_MARKERS.some((marker) => lower.includes(marker));
}

export function getSmtpConfig(): SmtpConfig | null {
  const host = process.env.SMTP_HOST;
  const portRaw = process.env.SMTP_PORT;
  const user = process.env.SMTP_USER;
  const appPassword = process.env.SMTP_APP_PASSWORD;
  const fromName = process.env.SMTP_FROM_NAME ?? 'InsightForge';

  if (!host || !portRaw || isPlaceholder(user) || isPlaceholder(appPassword)) {
    return null;
  }
  const port = Number(portRaw);
  if (!Number.isFinite(port) || port <= 0) {
    return null;
  }
  return {
    host,
    port,
    secure: process.env.SMTP_SECURE !== 'false',
    user: user as string,
    appPassword: appPassword as string,
    fromName,
  };
}
