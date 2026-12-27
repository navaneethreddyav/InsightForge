export class CoreApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function coreRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body) headers.set('Content-Type', 'application/json');
  const response = await fetch('/api/v1' + path, { ...options, headers, credentials: 'same-origin' });
  if (!response.ok) {
    const details = await response.json().catch(() => null) as { title?: string; fieldErrors?: { path: string; message: string }[] } | null;
    const field = details?.fieldErrors?.[0];
    throw new CoreApiError(response.status, field ? `${field.path}: ${field.message}` : (details?.title ?? 'The workspace could not process this request.'));
  }
  return response.status === 204 ? undefined as T : await response.json() as T;
}
