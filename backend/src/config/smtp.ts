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
