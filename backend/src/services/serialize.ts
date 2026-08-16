import type { JobEventRow, ReportJobRow } from '../db/jobs.js';

export function serializeJobSummary(row: ReportJobRow) {
  return {
    id: row.id,
    businessName: row.business_name,
    industry: row.industry,
    location: row.location,
    recipientEmail: row.recipient_email,
    websiteUrl: row.website_url,
    competitors: JSON.parse(row.competitors_json) as string[],
    targetMarketDescription: row.target_market_description,
    customQuestions: JSON.parse(row.custom_questions_json) as { question: string; answer: string }[],
    status: row.status,
    failedStage: row.failed_stage,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    emailSent: row.email_sent === 1,
    emailError: row.email_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function serializeEvent(row: JobEventRow) {
  return {
    type: row.event_type,
    fromStatus: row.from_status,
    toStatus: row.to_status,
    message: row.message,
    createdAt: row.created_at,
  };
}
