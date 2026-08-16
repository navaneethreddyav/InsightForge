import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError, downloadPdf, getJob } from '../api/client';
import type { JobStatus, JobWithEvents } from '../types';

// Reasonable for a real ~30-90 minute pipeline run: frequent enough that the
// page doesn't feel stalled, far from hammering the server every second.
// (During ad hoc manual dev testing against the fast Phase 1 stub this is
// still fine -- the whole run finishes in a couple of poll cycles.)
const POLL_INTERVAL_MS = 8000;

const STAGE_ORDER: JobStatus[] = [
  'queued',
  'researching',
  'synthesizing',
  'writing_report',
  'generating_pdf',
  'sending_email',
  'complete',
];

const STAGE_LABELS: Record<JobStatus, string> = {
  queued: 'Queued',
  researching: 'Researching',
  synthesizing: 'Synthesizing findings',
  writing_report: 'Writing report',
  generating_pdf: 'Generating PDF',
  sending_email: 'Sending email',
  complete: 'Complete',
  failed: 'Failed',
};

function formatTimestamp(iso: string): string {
  return new Date(iso).toLocaleString();
}

export default function JobStatusPage() {
  const { jobId } = useParams<{ jobId: string }>();
  const [job, setJob] = useState<JobWithEvents | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;

    async function poll() {
      try {
        const data = await getJob(jobId!);
        if (cancelled) return;
        setJob(data);
        setLoadError(null);
        if (data.status === 'complete' || data.status === 'failed') {
          if (intervalRef.current) {
            clearInterval(intervalRef.current);
            intervalRef.current = null;
          }
        }
      } catch (err) {
        if (cancelled) return;
        setLoadError(err instanceof ApiError ? err.message : 'Could not reach the server.');
      }
    }

    poll();
    intervalRef.current = setInterval(poll, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [jobId]);

  async function handleDownload() {
    if (!jobId) return;
    setDownloadError(null);
    setDownloading(true);
    try {
      await downloadPdf(jobId);
    } catch (err) {
      setDownloadError(err instanceof ApiError ? err.message : 'Download failed. Please try again.');
    } finally {
      setDownloading(false);
    }
  }

  if (loadError && !job) {
    return (
      <div role="alert" className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-red-800">
        {loadError}
      </div>
    );
  }

  if (!job) {
    return <p className="text-slate-600">Loading job status…</p>;
  }

  const currentStageIndex = STAGE_ORDER.indexOf(job.status);

  return (
    <div>
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold text-slate-900">{job.businessName}</h1>
        <Link
          to="/reports"
          className="text-sm font-medium text-indigo-600 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          &larr; All reports
        </Link>
      </div>
      <p className="mt-1 text-slate-600">
        {job.industry} &middot; {job.location}
      </p>

      <div
        role="status"
        className="mt-6 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
      >
        Report generation runs a real research + AI pipeline and can take{' '}
        <strong>up to ~90 minutes</strong>. This page checks for updates automatically every few
        seconds &mdash; you can safely leave it open or come back later using this same link.
      </div>

      {job.status !== 'failed' && (
        <ol className="mt-6 space-y-2" aria-label="Report generation progress">
          {STAGE_ORDER.map((stage, i) => {
            const done = i < currentStageIndex || (i === currentStageIndex && stage === 'complete');
            const active = i === currentStageIndex && stage !== 'complete';
            return (
              <li key={stage} className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                    done
                      ? 'bg-green-600 text-white'
                      : active
                        ? 'animate-pulse bg-indigo-600 text-white'
                        : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  {done ? '✓' : i + 1}
                </span>
                <span className={active ? 'font-semibold text-slate-900' : 'text-slate-700'}>
                  {STAGE_LABELS[stage]}
                  {active && <span className="sr-only"> (current stage)</span>}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      {job.status === 'failed' && (
        <div
          role="alert"
          className="mt-6 space-y-2 rounded-md border border-red-300 bg-red-50 px-4 py-4 text-red-900"
        >
          <p className="text-lg font-semibold">Report generation failed</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="font-medium">Failed at stage</dt>
            <dd>{job.failedStage ?? 'Unknown'}</dd>
            <dt className="font-medium">Error code</dt>
            <dd>{job.errorCode ?? 'Unknown'}</dd>
            <dt className="font-medium">Details</dt>
            <dd>{job.errorMessage ?? 'No further details were recorded.'}</dd>
          </dl>
        </div>
      )}

      {job.status === 'complete' && (
        <div className="mt-6 rounded-md border border-green-300 bg-green-50 px-4 py-4">
          <p className="font-semibold text-green-900">Your report is ready.</p>
          <button
            type="button"
            onClick={handleDownload}
            disabled={downloading}
            className="mt-3 rounded-md bg-green-700 px-4 py-2 font-medium text-white outline-none hover:bg-green-800 focus-visible:ring-2 focus-visible:ring-green-700 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {downloading ? 'Downloading…' : 'Download PDF report'}
          </button>
          {downloadError && (
            <p role="alert" className="mt-2 text-sm text-red-700">
              {downloadError}
            </p>
          )}
        </div>
      )}

      <section className="mt-8">
        <h2 className="text-lg font-semibold text-slate-900">Activity log</h2>
        {job.events.length === 0 ? (
          <p className="mt-1 text-sm text-slate-500">No events recorded yet.</p>
        ) : (
          <ul className="mt-2 space-y-2 border-l border-slate-200 pl-4">
            {job.events.map((event, i) => (
              <li key={i} className="text-sm">
                <span className="text-slate-500">{formatTimestamp(event.createdAt)}</span>{' '}
                <span className="text-slate-800">
                  {event.message ??
                    (event.toStatus ? `Status changed to ${event.toStatus}` : event.type)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="mt-6 text-xs text-slate-400">Job ID: {job.id}</p>
    </div>
  );
}
