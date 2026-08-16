// Typed API client for the InsightForge backend (docs/api-contract.md).
//
// All requests go to same-origin `/api/...` paths. In dev, Vite's server
// proxy (vite.config.ts) forwards these to http://localhost:3001 so the
// browser never makes a cross-origin request (see the CORS comment there).
// In a real prod deployment this would instead be served behind the same
// reverse proxy/origin as the backend.

import type {
  CreateReportInput,
  Job,
  JobWithEvents,
  ReportsListResponse,
} from '../types';

/** Thrown for any non-2xx response. Carries the parsed JSON error body (if
 * any) so callers can surface field-level validation errors instead of a
 * generic message. */
export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, body: unknown, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

/** Shape of the `{ error, fields }` body returned for 400 validation_failed
 * responses. Narrowed with a type guard rather than asserted, since the
 * body is untyped JSON from the network. */
export interface ValidationFailedBody {
  error: 'validation_failed';
  fields: Record<string, string>;
}

export function isValidationFailedBody(body: unknown): body is ValidationFailedBody {
  return (
    typeof body === 'object' &&
    body !== null &&
    (body as { error?: unknown }).error === 'validation_failed' &&
    typeof (body as { fields?: unknown }).fields === 'object'
  );
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      // Non-JSON error body (unexpected, but don't crash on it).
    }
    const message =
      (body && typeof body === 'object' && 'message' in body && typeof body.message === 'string'
        ? body.message
        : null) ?? `Request failed with status ${res.status}`;
    throw new ApiError(res.status, body, message);
  }

  // 204/empty-body responses aren't part of this contract, but guard anyway.
  const text = await res.text();
  return text ? (JSON.parse(text) as T) : (undefined as T);
}

export function createReport(input: CreateReportInput): Promise<Job> {
  return request<Job>('/api/reports', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function getJob(jobId: string): Promise<JobWithEvents> {
  return request<JobWithEvents>(`/api/reports/${encodeURIComponent(jobId)}`);
}

export interface ListReportsParams {
  limit?: number;
  offset?: number;
  status?: string;
}

export function listReports(params: ListReportsParams = {}): Promise<ReportsListResponse> {
  const search = new URLSearchParams();
  if (params.limit !== undefined) search.set('limit', String(params.limit));
  if (params.offset !== undefined) search.set('offset', String(params.offset));
  if (params.status !== undefined) search.set('status', params.status);
  const qs = search.toString();
  return request<ReportsListResponse>(`/api/reports${qs ? `?${qs}` : ''}`);
}

/** URL for downloading a completed job's PDF. Used both as an <a href> and
 * for a fetch-based download trigger. */
export function pdfDownloadUrl(jobId: string): string {
  return `/api/reports/${encodeURIComponent(jobId)}/pdf`;
}

/** Fetches the PDF and triggers a browser save via a temporary object URL.
 * Used instead of a bare <a href> so we can detect and surface a failure
 * (e.g. a race where status flips before the file is ready) rather than
 * silently navigating to a JSON error body. */
export async function downloadPdf(jobId: string): Promise<void> {
  const res = await fetch(pdfDownloadUrl(jobId));
  if (!res.ok) {
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      // ignore
    }
    const message =
      (body && typeof body === 'object' && 'message' in body && typeof body.message === 'string'
        ? body.message
        : null) ?? `Download failed with status ${res.status}`;
    throw new ApiError(res.status, body, message);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const match = /filename="([^"]+)"/.exec(disposition);
  const filename = match?.[1] ?? `insightforge-report-${jobId}.pdf`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
