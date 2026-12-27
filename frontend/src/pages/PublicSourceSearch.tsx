import { useState } from 'react';
import { coreRequest } from '../api/core';

interface Candidate { title: string; url: string; provider: string }
interface SearchResult { candidates: Candidate[]; attempts: { outcome: string }[] }

export function PublicSourceSearch({ base, onSelect, canSelect, buttonClass, fieldClass }: {
  base: string;
  onSelect(candidate: Candidate): void;
  canSelect: boolean;
  buttonClass: string;
  fieldClass: string;
}) {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<SearchResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function search() {
    if (query.trim().length < 3 || busy) return;
    setBusy(true);
    setResult(null);
    setError('');
    try {
      setResult(await coreRequest<SearchResult>(base + '/public-search', {
        method: 'POST', body: JSON.stringify({ query: query.trim() }),
      }));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Public web search could not finish.');
    } finally { setBusy(false); }
  }

  return <details className="space-y-3 rounded-lg border border-slate-200 p-3 text-sm">
    <summary className="cursor-pointer font-medium">Find public sources</summary>
    <label className="block">Public search terms
      <input className={fieldClass} value={query} maxLength={300} onChange={event => setQuery(event.target.value)}
        placeholder="Affordable vegan footwear Hyderabad prices" onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); void search(); }
        }} />
    </label>
    <p className="text-slate-600">Search sends these terms to Tavily. Use public keywords.</p>
    <button type="button" className={buttonClass} disabled={busy || query.trim().length < 3} onClick={() => void search()}>
      {busy ? 'Searching…' : 'Search web'}
    </button>
    {error && <p role="alert" className="text-rose-800">{error}</p>}
    {result?.candidates.length === 0 && <p role="status">{result.attempts.some(attempt => attempt.outcome === 'rate_limited')
      ? 'Tavily has reached its search limit. Try again later.'
      : result.attempts.some(attempt => attempt.outcome !== 'empty')
        ? 'Tavily could not complete the search. Try again later.'
        : 'No usable HTTPS pages matched those terms.'}</p>}
    {!!result?.candidates.length && <>
      <p role="status">Found {result.candidates.length} public pages. Open a page to verify it, then add an excerpt as evidence.</p>
      <ul className="space-y-2">{result.candidates.map(candidate => <li key={candidate.url} className="flex flex-wrap items-center justify-between gap-2">
        <a className="min-w-0 break-all text-indigo-800 underline" href={candidate.url} target="_blank" rel="noopener noreferrer">
          {candidate.title || candidate.url}
        </a>
        <button type="button" className={buttonClass} disabled={!canSelect} onClick={() => onSelect(candidate)}>Use page</button>
      </li>)}</ul>
    </>}
  </details>;
}
