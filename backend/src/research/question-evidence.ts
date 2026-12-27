import { DiscoveryUnavailable, type DiscoveryCandidate, type tavilyExtract } from './discovery.js';
import { providerSite } from './provider-discovery.js';
import type { ReportEvidenceSource } from '../services/report/types.js';

const generic = new Set('about and are can does examples for from have how list much options product products quoted that the their these this use what when where which who with'.split(' '));
const words = (value: string) => value.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [];
const agentExamples = /\bai agents?\b/i;
const exampleUse = /\b(?:such as|customer support|researching|drafting|bookings?|procurement|order management|lead qualification|content creation)\b/i;

export async function collectQuestionEvidence(candidates: readonly DiscoveryCandidate[], question: string, questionId: string,
  query: string, extract: ReturnType<typeof tavilyExtract>, signal: AbortSignal) {
  const pages = new Map<string, string>();
  const hosts = new Set<string>();
  const priority = (candidate: DiscoveryCandidate) => /\b(?:agent marketplace|prebuilt.*agents)\b/i.test(candidate.title) ? 2
    : /documentation/i.test(candidate.title) && !/release notes|what.s new/i.test(candidate.title) ? 1 : 0;
  const ranked = [...candidates].sort((a, b) => priority(b) - priority(a));
  for (const candidate of ranked) {
    const url = providerSite(candidate.url);
    if (!url || /\/(?:solution-provider-directory|reviews?|roundup|comparisons?)(?:\/|$)/i.test(url.pathname) ||
        /\b(?:top \d+|best .* compared|tools compared)\b/i.test(candidate.title) || hosts.has(url.hostname)) continue;
    // Retain the requested query string for documentation systems that use it to select a page.
    const original = new URL(candidate.url);
    original.hash = '';
    pages.set(original.href, candidate.title);
    hosts.add(url.hostname);
    if (pages.size === 5) break;
  }
  if (!pages.size) return { sources: [], outcome: 'no_publisher_candidates' };
  const relevant = [...new Set(words(question).filter(word => !generic.has(word)))];
  const examples = agentExamples.test(question);
  try {
    const extracted = await extract([...pages.keys()], query, signal);
    const sources: Omit<ReportEvidenceSource, 'sourceId'>[] = [];
    for (const page of extracted) {
      const title = pages.get(page.url);
      if (!title) continue;
      const lines = page.raw_content.slice(0, 50_000).split(/\n|\[\.\.\.\]/).map(line => line.replace(/^[#>*\s]+/, '').trim());
      const matching = lines.filter(text => {
        if (text.length < 35 || text.length > 450 || text.endsWith('?')) return false;
        if (examples) return /\b(?:agents?|agentic)\b/i.test(text) &&
          /\b(?:create|automate|assist|generate|handle|help|perform|built|answer|manage|tasks|workflows?|support)\b/i.test(text);
        const tokens = new Set(words(text));
        return relevant.length >= 2 && relevant.filter(word => tokens.has(word)).length >= Math.max(2, Math.ceil(relevant.length * .65));
      });
      const names = examples ? [...new Set(lines.filter(text => /^(?:[\p{L}\p{N}&-]+\s+){2,7}Agent$/iu.test(text) &&
        !/^(?:custom|your|create|configure|find|select|work)\b/i.test(text)))].slice(0, 3) : [];
      const line = examples ? matching.find(text => exampleUse.test(text)) : matching[0];
      const passage = names.length >= 2 ? `Listed examples: ${names.join(' · ')}` : line?.split(/\s+/).slice(0, 22).join(' ');
      if (!passage || passage.length < 25) continue;
      sources.push({ sourceUrl: page.url, title: 'Verified publisher page · ' + title,
        passage, fetchedAt: new Date().toISOString(), questionIds: [questionId] });
      pages.delete(page.url);
      if (sources.length === 3) break;
    }
    return { sources, outcome: sources.length ? 'verified' : 'no_matching_publisher_text' };
  } catch (error) {
    if (!(error instanceof DiscoveryUnavailable)) throw error;
    return { sources: [], outcome: error.reason };
  }
}
