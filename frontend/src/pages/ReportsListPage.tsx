import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, listReports } from '../api/client';
import type { Job, JobStatus } from '../types';

const PAGE_SIZE = 10;

const STATUS_BADGE: Record<JobStatus, string> = {
  queued: 'bg-slate-200 text-slate-800',
  researching: 'bg-indigo-100 text-indigo-800',
  synthesizing: 'bg-indigo-100 text-indigo-800',
  writing_report: 'bg-indigo-100 text-indigo-800',
  generating_pdf: 'bg-indigo-100 text-indigo-800',
  sending_email: 'bg-indigo-100 text-indigo-800',
  complete: 'bg-green-100 text-green-800',
  failed: 'bg-red-100 text-red-800',
};

function formatTimestamp(iso: string): string {
  return new Date(iso).toLocaleString();
}

export default function ReportsListPage() {
  const [items, setItems] = useState<Job[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    listReports({ limit: PAGE_SIZE, offset })
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setTotal(res.total);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : 'Could not reach the server.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [offset]);

  const from = total === 0 ? 0 : offset + 1;
  const to = Math.min(offset + PAGE_SIZE, total);

  return (
    <div>
      <h1 className="text-2xl font-semibold text-slate-900">Past Reports</h1>

      {error && (
        <div role="alert" className="mt-4 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-red-800">
          {error}
        </div>
      )}

      {loading && <p className="mt-4 text-slate-600">Loading…</p>}

      {!loading && !error && items.length === 0 && (
        <p className="mt-4 text-slate-600">
          No reports yet. <Link to="/" className="text-indigo-600 underline">Create one</Link>.
        </p>
      )}

      {!loading && items.length > 0 && (
        <>
          <div className="mt-4 overflow-x-auto rounded-md border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium text-slate-700">
                    Business
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium text-slate-700">
                    Industry
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium text-slate-700">
                    Location
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium text-slate-700">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium text-slate-700">
                    Created
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium text-slate-700">
                    Finished
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {items.map((job) => (
                  <tr key={job.id}>
                    <td className="px-4 py-2">
                      <Link
                        to={`/reports/${job.id}`}
                        className="font-medium text-indigo-600 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-indigo-500"
                      >
                        {job.businessName}
                      </Link>
                    </td>
                    <td className="px-4 py-2 text-slate-700">{job.industry}</td>
                    <td className="px-4 py-2 text-slate-700">{job.location}</td>
                    <td className="px-4 py-2">
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_BADGE[job.status]}`}
                      >
                        {job.status}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-slate-600">{formatTimestamp(job.createdAt)}</td>
                    <td className="px-4 py-2 text-slate-600">
                      {job.status === 'complete' || job.status === 'failed'
                        ? formatTimestamp(job.updatedAt)
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
            <span>
              Showing {from}&ndash;{to} of {total}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                className="rounded-md border border-slate-300 px-3 py-1.5 font-medium outline-none hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={offset + PAGE_SIZE >= total}
                onClick={() => setOffset(offset + PAGE_SIZE)}
                className="rounded-md border border-slate-300 px-3 py-1.5 font-medium outline-none hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
