// Real SMTP delivery (Phase 4), via nodemailer. Config comes entirely from
// env vars (see backend/.env.example) -- no hardcoded secrets.
//
// Send failure must never fail the job: the PDF already exists by the time
// this is called, so every caller here returns a result object instead of
// throwing for ordinary send failures (auth error, connection refused,
// etc.) -- callers record { emailSent, emailError } on the job row and the
// job still reaches `complete`. This module only throws for a genuine
// programmer error (e.g. calling sendReportEmail with a missing PDF
// buffer), never for a transport-level failure.
//
// Root-caused a real "connect ENETUNREACH <ip>:465" failure (2026-08-21) via
// the vendored nodemailer source (backend/node_modules/nodemailer/lib/
// smtp-connection/index.js, shared/index.js): nodemailer resolves the SMTP
// host itself via its own DNS helper and caches the result in a
// process-lifetime module-level Map (5 min TTL) -- it does NOT hand the
// hostname to Node's net/tls layer, so Node's own Happy-Eyeballs dual-stack
// fallback never runs. Google's SMTP endpoints are served from a large
// Anycast pool and a single DNS query typically returns very few (often
// just one) address; if that specific address becomes transiently
// unreachable from this network, nodemailer has no other resolved address
// to fall back to and fails outright -- while an independent fresh lookup
// (curl, a new Node process) gets handed a different, reachable address
// from the same pool. Confirmed this is a resolution/connectivity issue,
// not a code bug in the request itself: the Mac and Node's own networking
// can both reach smtp.gmail.com:465 fine.
//
// Fixed by resolving the host ourselves via Node's own dns.lookup (the same
// OS resolver path curl/net.connect use, independent of nodemailer's
// internal cache), trying every returned address in turn -- each with a
// fresh transporter.verify() before ever attempting to send -- and only
// retrying across addresses for connection-class failures. An auth failure
// (bad credentials) is never retried across addresses, since that isn't a
// routing problem and retrying would just delay reporting the real cause.

import { promises as dns } from 'node:dns';
import nodemailer from 'nodemailer';
import { getSmtpConfig, type SmtpConfig } from '../../config/smtp.js';
import { escapeHtml } from '../report/renderHtml.js';

const MAX_ADDRESS_CANDIDATES = 4;

// nodemailer normalizes a failed login to this code -- never worth retrying
// against a different resolved address, since the credentials are the
// problem, not the route.
function isAuthError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as NodeJS.ErrnoException).code;
  if (code === 'EAUTH') return true;
  return /invalid login|username and password not accepted/i.test(err.message);
}

async function resolveCandidateAddresses(host: string): Promise<string[]> {
  try {
    const results = await dns.lookup(host, { all: true, verbatim: true });
    const addresses = results.map((r) => r.address);
    return addresses.length > 0 ? addresses.slice(0, MAX_ADDRESS_CANDIDATES) : [host];
  } catch {
    // DNS resolution itself failed -- fall back to letting nodemailer try
    // the hostname directly rather than giving up before even attempting.
    return [host];
  }
}

function buildTransporter(config: SmtpConfig, address: string) {
  return nodemailer.createTransport({
    host: address,
    port: config.port,
    secure: config.secure,
    // address may be a bare IP (from our own resolution) rather than the
    // hostname -- servername keeps TLS SNI/certificate validation correct
    // regardless of which literal address we connect to.
    tls: { servername: config.host },
    auth: {
      user: config.user,
      pass: config.appPassword,
    },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
}

export interface SendReportEmailInput {
  recipientEmail: string;
  businessName: string;
  pdfBuffer: Buffer;
  jobId: string;
  retryAfterSendFailure?: boolean;
}

export interface SendReportEmailResult {
  sent: boolean;
  error: string | null;
  unconfirmed?: boolean;
  /** Present only against a test transport (e.g. smtp-server / MailDev) so tests can assert on it. */
  messageId?: string;
}

// Real bug found on the live verification run for the fix above
// (2026-08-21): resolveCandidateAddresses's OWN dns.lookup() also failed
// (getaddrinfo ENOTFOUND), at essentially the same moment nodemailer's
// independent resolver did too -- two separate resolution code paths
// failing together points to a genuinely transient DNS/network blip on
// this machine, not a bug in either resolver. A single resolution attempt
// has no address to retry against when it fails outright, so this outer
// loop retries the ENTIRE resolve-then-connect sequence a few times with a
// short delay -- transient blips like this typically clear within seconds.
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 3_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function sendReportEmail(input: SendReportEmailInput): Promise<SendReportEmailResult> {
  const config = getSmtpConfig();
  if (!config) {
    return {
      sent: false,
      error:
        'SMTP is not configured (SMTP_HOST/SMTP_USER/SMTP_APP_PASSWORD missing or still placeholder values in backend/.env). See backend/.env.example for setup instructions.',
    };
  }

  const reportTitle = `InsightForge Business Report — ${input.businessName}`;
  let lastError: string | null = null;

  attempts: for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (attempt > 1) {
      console.log(`[email] job ${input.jobId}: retrying full resolve+connect (attempt ${attempt}/${MAX_ATTEMPTS}) after ${RETRY_DELAY_MS}ms`);
      await sleep(RETRY_DELAY_MS);
    }

    const candidates = await resolveCandidateAddresses(config.host);
    console.log(`[email] job ${input.jobId}: resolved ${config.host} -> ${candidates.join(', ')} (attempt ${attempt}/${MAX_ATTEMPTS})`);

    for (const [i, address] of candidates.entries()) {
      const transporter = buildTransporter(config, address);
      try {
        await transporter.verify();
        console.log(`[email] job ${input.jobId}: verify() OK against ${address} (${i + 1}/${candidates.length})`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const code = err instanceof Error ? (err as NodeJS.ErrnoException).code : undefined;
        console.error(`[email] job ${input.jobId}: verify() FAILED against ${address}: ${code ?? ''} ${message}`.trim());
        transporter.close();
        lastError = message;
        if (isAuthError(err)) break attempts; // not a routing problem -- no amount of retrying helps
        continue; // connection-class failure against this address -- try the next resolved one
      }

      try {
        // Customer-facing copy only -- no job IDs, stage names, error codes, or
        // other internal/technical details belong in this email.
        const info = await transporter.sendMail({
          from: `"${config.fromName}" <${config.user}>`,
          to: input.recipientEmail,
          subject: 'Your InsightForge Business Report is Ready',
          text:
            `Hello,\n\n` +
            `Your business intelligence report for ${input.businessName} is ready. ` +
            `We researched publicly available information and put together findings and ` +
            `recommendations to help guide your next steps.\n\n` +
            `Report: ${reportTitle}\n` +
            `The full report is attached to this email as a PDF.\n\n` +
            `Thank you for using InsightForge.\n\n` +
            `— The InsightForge Team`,
          html:
            `<div style="font-family:Arial,sans-serif;color:#1a1a1a;max-width:520px;margin:0 auto;">` +
            `<p style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#1f4fd8;font-weight:700;margin:0 0 16px;">InsightForge</p>` +
            `<p>Hello,</p>` +
            `<p>Your business intelligence report for <strong>${escapeHtml(input.businessName)}</strong> is ready. ` +
            `We researched publicly available information and put together findings and recommendations ` +
            `to help guide your next steps.</p>` +
            `<p style="background:#f7f8fb;border-left:4px solid #1f4fd8;padding:10px 14px;border-radius:4px;">` +
            `${escapeHtml(reportTitle)}</p>` +
            `<p>The full report is attached to this email as a PDF.</p>` +
            `<p>Thank you for using InsightForge.</p>` +
            `<p style="color:#888;font-size:12px;margin-top:24px;">— The InsightForge Team</p>` +
            `</div>`,
          attachments: [
            {
              filename: `InsightForge-Report-${input.businessName.replace(/[^a-zA-Z0-9]+/g, '-')}.pdf`,
              content: input.pdfBuffer,
              contentType: 'application/pdf',
            },
          ],
        });
        console.log(`[email] job ${input.jobId}: sendMail() OK via ${address}, messageId=${info.messageId}`);
        return { sent: true, error: null, messageId: info.messageId };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const code = err instanceof Error ? (err as NodeJS.ErrnoException).code : undefined;
        console.error(`[email] job ${input.jobId}: sendMail() FAILED via ${address}: ${code ?? ''} ${input.retryAfterSendFailure === false ? '' : message}`.trim());
        lastError = message;
        if (input.retryAfterSendFailure === false) {
          const smtpCode = (err as { responseCode?: number } | null)?.responseCode;
          return { sent: false, error: 'SMTP delivery did not complete normally.', unconfirmed: !smtpCode && !isAuthError(err) };
        }
        if (isAuthError(err)) break attempts;
      } finally {
        transporter.close();
      }
    }
  }

  return { sent: false, error: lastError ?? 'Unknown SMTP failure' };
}
