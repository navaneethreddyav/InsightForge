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

import nodemailer from 'nodemailer';
import { getSmtpConfig } from '../../config/env.js';
import { escapeHtml } from '../report/renderHtml.js';

export interface SendReportEmailInput {
  recipientEmail: string;
  businessName: string;
  pdfBuffer: Buffer;
  jobId: string;
}

export interface SendReportEmailResult {
  sent: boolean;
  error: string | null;
  /** Present only against a test transport (e.g. smtp-server / MailDev) so tests can assert on it. */
  messageId?: string;
}

export async function sendReportEmail(input: SendReportEmailInput): Promise<SendReportEmailResult> {
  const config = getSmtpConfig();
  if (!config) {
    return {
      sent: false,
      error:
        'SMTP is not configured (SMTP_HOST/SMTP_USER/SMTP_APP_PASSWORD missing or still placeholder values in backend/.env). See backend/.env.example for setup instructions.',
    };
  }

  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: {
      user: config.user,
      pass: config.appPassword,
    },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });

  try {
    // Customer-facing copy only -- no job IDs, stage names, error codes, or
    // other internal/technical details belong in this email.
    const reportTitle = `InsightForge Business Report — ${input.businessName}`;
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
    return { sent: true, error: null, messageId: info.messageId };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { sent: false, error: message };
  } finally {
    transporter.close();
  }
}
