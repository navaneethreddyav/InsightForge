// Types mirroring backend/docs/api-contract.md exactly. Keep in sync with
// that file if the contract changes.

export type JobStatus =
  | 'queued'
  | 'researching'
  | 'synthesizing'
  | 'writing_report'
  | 'generating_pdf'
  | 'sending_email'
  | 'complete'
  | 'failed';

export interface Job {
  id: string;
  businessName: string;
  industry: string;
  location: string;
  recipientEmail: string;
  websiteUrl: string | null;
  competitors: string[];
  targetMarketDescription: string | null;
  status: JobStatus;
  failedStage: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  emailSent: boolean;
  emailError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface JobEvent {
  type: 'status_change' | 'stage_ping' | 'error';
  fromStatus: string | null;
  toStatus: string | null;
  message: string | null;
  createdAt: string;
}

export interface JobWithEvents extends Job {
  events: JobEvent[];
}

export interface CustomQuestionInput {
  question: string;
  answer: string;
}

export interface CreateReportInput {
  businessName: string;
  industry: string;
  location: string;
  recipientEmail: string;
  websiteUrl?: string;
  competitors?: string[];
  targetMarketDescription?: string;
  customQuestions?: CustomQuestionInput[];
}

export interface ValidationFailedResponse {
  error: 'validation_failed';
  fields: Record<string, string>;
}

export interface InvalidJsonResponse {
  error: 'invalid_json';
  message: string;
}

export interface NotFoundResponse {
  error: 'not_found';
  message: string;
}

export interface NotReadyResponse {
  error: 'not_ready';
  message: string;
  status: JobStatus;
}

export interface PdfMissingResponse {
  error: 'PDF_MISSING';
  message: string;
}

export interface ReportsListResponse {
  items: Job[];
  total: number;
  limit: number;
  offset: number;
}

export interface ResendEmailResponse {
  sent: boolean;
  error: string | null;
}
