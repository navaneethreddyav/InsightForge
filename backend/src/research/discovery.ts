import { z } from 'zod';

const candidate = z.object({ url: z.string(), title: z.string() });
const braveResponse = z.object({ web: z.object({ results: z.array(candidate) }).optional() });
const tavilyResponse = z.object({ results: z.array(candidate) });
const tavilyExtractResponse = z.object({ results: z.array(z.object({ url: z.string(), raw_content: z.string() })).max(5) });

export type ProviderId = 'brave' | 'tavily';
export interface PublicQuery {
  text: string;
  // Issued after the research policy approves this exact string for external search.
  approvedForDiscovery: boolean;
  questionIds: readonly string[];
  includeDomains?: readonly string[];
}
export interface DiscoveryCandidate {
  url: string;
  title: string;
  provider: ProviderId;
  questionIds: readonly string[];
  retrievedAt: string;
}

export class DiscoveryUnavailable extends Error {
  constructor(readonly reason: 'rate_limited' | 'unavailable' | 'denied' | 'invalid_response') {
    super(reason);
  }
}

export interface DiscoveryProvider {
  id: ProviderId;
  search(query: string, signal: AbortSignal, domains?: readonly string[]): Promise<{ url: string; title: string }[]>;
}

async function request(url: URL, options: RequestInit, transport: typeof fetch, signal: AbortSignal, timeout = 10_000) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(timeout)]);
  let response: Response;
  try {
    response = await transport(url, { ...options, redirect: 'error', signal: deadline });
  } catch {
    signal.throwIfAborted();
    throw new DiscoveryUnavailable('unavailable');
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new DiscoveryUnavailable(response.status === 429 ? 'rate_limited' : response.status >= 500 ? 'unavailable' : 'denied');
  }
  try {
    return await response.json() as unknown;
  } catch {
    signal.throwIfAborted();
    throw new DiscoveryUnavailable('invalid_response');
  }
}

export function braveDiscovery(key: string, transport = fetch): DiscoveryProvider {
  return {
    id: 'brave',
    async search(query, signal) {
      const url = new URL('https://api.search.brave.com/res/v1/web/search');
      url.search = new URLSearchParams({ q: query, count: '5' }).toString();
      const body = await request(url, { headers: { 'X-Subscription-Token': key, Accept: 'application/json' } }, transport, signal);
      const parse = braveResponse.safeParse(body);
      if (!parse.success) throw new DiscoveryUnavailable('invalid_response');
      return parse.data.web?.results ?? [];
    },
  };
}

export function tavilyDiscovery(key: string, transport = fetch, maxResults = 5): DiscoveryProvider {
  return {
    id: 'tavily',
    async search(query, signal, domains) {
      const body = await request(new URL('https://api.tavily.com/search'), {
        method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, search_depth: 'basic', max_results: maxResults, include_answer: false, include_raw_content: false, auto_parameters: false,
          ...(domains?.length ? { include_domains: domains } : {}) }),
      }, transport, signal);
      const parse = tavilyResponse.safeParse(body);
      if (!parse.success) throw new DiscoveryUnavailable('invalid_response');
      return parse.data.results;
    },
  };
}

export function tavilyExtract(key: string, transport = fetch) {
  return async (urls: string[], query: string, signal: AbortSignal) => {
    if (!urls.length || urls.length > 5) throw new Error('Extraction requires one to five publisher pages.');
    const body = await request(new URL('https://api.tavily.com/extract'), {
      method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls, query, chunks_per_source: 3, extract_depth: 'basic', format: 'text', timeout: 10, include_usage: true }),
    }, transport, signal, 15_000);
    const parsed = tavilyExtractResponse.safeParse(body);
    if (!parsed.success) throw new DiscoveryUnavailable('invalid_response');
    return parsed.data.results;
  };
}

export async function discover(
  query: PublicQuery,
  providers: readonly DiscoveryProvider[],
  approved: ReadonlySet<ProviderId>,
  reserve: (provider: ProviderId) => Promise<boolean>,
  signal: AbortSignal,
  resultLimit = 5,
) {
  const text = query.text.trim();
  if (!query.approvedForDiscovery || !text || text.length > 300) throw new Error('Search query was not approved.');
  const attempts: { provider: ProviderId; outcome: string }[] = [];
  for (const provider of providers) {
    signal.throwIfAborted();
    if (!approved.has(provider.id) || !await reserve(provider.id)) continue;
    try {
      const retrievedAt = new Date().toISOString();
      const seen = new Set<string>();
      const candidates: DiscoveryCandidate[] = [];
      for (const hit of (await provider.search(text, signal, query.includeDomains)).slice(0, resultLimit)) {
        let url: URL;
        try { url = new URL(hit.url); } catch { continue; }
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) continue;
        url.hash = '';
        if (seen.has(url.href)) continue;
        seen.add(url.href);
        candidates.push({ url: url.href, title: hit.title.slice(0, 240), provider: provider.id, retrievedAt, questionIds: query.questionIds });
      }
      attempts.push({ provider: provider.id, outcome: candidates.length ? 'ok' : 'empty' });
      if (candidates.length) return { candidates, attempts };
    } catch (error) {
      if (!(error instanceof DiscoveryUnavailable)) throw error;
      attempts.push({ provider: provider.id, outcome: error.reason });
    }
  }
  return { candidates: [], attempts };
}
