import { isIP } from 'node:net';
import { DiscoveryUnavailable, type DiscoveryCandidate, type tavilyExtract } from './discovery.js';
import type { ReportEvidenceSource } from '../services/report/types.js';

interface ServiceIntent { role: string; reach: string; matches(line: string): boolean; ask: string }
const specialities = [
  { test: /\b(?:software|web apps?|app development|SaaS|e-?commerce website)\b/i,
    role: 'Custom software development', reach: 'bespoke software development',
    service: /\b(?:software development|develop(?:s|ed)? (?:bespoke |custom )?software|(?:build|create|deliver) (?:bespoke |custom )?software|web and mobile applications)\b/i,
    ask: 'Send one workflow, user group, integrations and acceptance criteria. Ask for a scoped estimate, code ownership, security approach and post-launch support.' },
  { test: /\b(?:smartphones?|mobile phones?|handsets?)\b/i,
    role: 'Mobile device manufacturing or assembly', reach: 'mobile phone smartphone OEM ODM contract manufacturing assembly',
    service: /\b(?:smartphones?|mobile phones?|handsets?)\b.{0,90}\b(?:manufactur\w*|assembl\w*|OEM|ODM)\b|\b(?:manufactur\w*|assembl\w*|OEM|ODM)\b.{0,90}\b(?:smartphones?|mobile phones?|handsets?)\b/i,
    ask: 'Send the target specifications and pilot quantities. Ask about reference designs, minimum orders, inspection, warranty handling and tooling ownership.' },
  { test: /\b(?:hardware|electronics|prototype|prototyping|fabrication|tooling|machining|PCB)\b/i,
    role: 'Hardware prototyping or fabrication', reach: 'hardware prototyping fabrication',
    service: /\b(?:prototyping|prototype fabrication|PCB assembly|CNC machining|product engineering|3D printing services)\b/i,
    ask: 'Send drawings, tolerances, materials and quantities. Ask about prototype pricing, lead time, inspection and ownership of tooling.' },
  { test: /\b(?:staffing|manpower|recruitment|hire|hiring|temporary workers)\b/i,
    role: 'Staffing or recruitment', reach: 'recruitment temporary staffing agency',
    service: /\b(?:recruitment agency|staffing|contract recruitment|recruitment services|temporary workforce)\b/i,
    ask: 'Share the worksite, shifts, skill requirements and headcount. Ask for fees, employer responsibilities and replacement terms.' },
  { test: /\b(?:footwear|footware|sandals?|shoes?)\b/i,
    role: 'Footwear manufacturing or sourcing', reach: 'footwear manufacturer OEM private label',
    service: /\b(?:footwear manufactur|shoe manufactur|private label footwear|footwear sourcing|footwear OEM)/i,
    ask: 'Ask for samples, minimum quantity by size and colour, component and adhesive declarations, and the delivered cost.' },
  { test: /\b(?:food|meal plans?|protein bowls?|kitchen|restaurant|beverage)\b/i,
    role: 'Commercial kitchen or food production', reach: 'commercial kitchen food co-packer contract manufacturing',
    service: /\b(?:commercial kitchen|shared kitchen|co.pack(?:ing|er)|food contract manufacturing|contract food production)\b/i,
    ask: 'Share the menu, quantity, ingredients, allergens and delivery needs. Ask about facilities, trial runs, minimums and food-safety documentation.' },
];

const stop = /^(?:about|affordable|analyse|analyze|business|company|compare|contact|enquiries|find|for|how|india|know|launch|local|market|need|official|online|opportunity|our|price|prices|product|research|service|services|shop|startup|store|stores|that|the|their|this|verify|want|what|where|with)$/i;
const tokenize = (text: string) => text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];

export function providerSearchIntents(publicQueries: string[], geography: string): ServiceIntent[] {
  const approved = publicQueries.join(' ');
  const matched = specialities.filter(item => item.test.test(approved)).slice(0, 2);
  if (matched.length) return matched.map(item => ({ ...item, matches: line => item.service.test(line) }));
  const places = new Set(tokenize(geography));
  const terms = [...new Set(tokenize(approved).filter(term => !stop.test(term) && !places.has(term)))].slice(0, 5);
  if (!terms.length) return [];
  return [{ role: `Providers for ${terms.join(' ')}`, reach: terms.join(' '),
    matches: line => {
      const words = new Set(tokenize(line));
      return terms.filter(term => words.has(term)).length >= Math.min(2, terms.length) &&
        /\b(?:provides?|offer|offers|manufactur\w*|services?|suppl\w*|speciali[sz]\w*|deliver\w*|contract\w*)\b/i.test(line);
    }, ask: 'Describe the required output, location, quantities and timeline. Ask for relevant experience, a written estimate, scope, and lead time.' }];
}

const blockedSites = /(?:^|\.)(?:facebook|instagram|linkedin|google|reddit|yelp|clutch|goodfirms|yellowpages|trustpilot|indiamart|justdial|wikipedia|bark)\.[a-z.]+$/i;
const basicPath = /\/(?:blog|news|directory|reviews?|careers|jobs|login|register)(?:\/|$)|\.(?:pdf|docx?|zip|json)(?:$|\/)/i;
export function providerSite(input: string) {
  try {
    const url = new URL(input);
    if (url.protocol !== 'https:' || !url.hostname.includes('.') || isIP(url.hostname) || url.port || url.username || url.password ||
        /\.(?:localhost|local|internal|test|example|invalid|onion|arpa)$/i.test(url.hostname) || blockedSites.test(url.hostname) || basicPath.test(url.pathname)) return null;
    url.hash = '';
    url.search = '';
    return url;
  } catch { return null; }
}

const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const hostKey = (url: URL) => url.hostname.replace(/^www\./, '');
function companyName(title: string, host: string, lines: string[]) {
  const brand = normalize(host.split('.')[0]);
  return title.split(/\s[|–—:-]\s/).map(text => text.trim()).find(text => {
    const key = normalize(text);
    return key.length >= 3 && key.length <= 65 && (key.includes(brand) || brand.includes(key)) &&
      lines.some(line => normalize(line).includes(key));
  }) ?? host;
}

const businessEmail = /\b(?:hello|info|contact|enquiries|inquiries|sales|office|team|support|projects|studio|apps|business|hire|recruitment|bookings|orders)@[a-z0-9.-]+\.[a-z]{2,}\b/gi;
const enquiry = /\b(?:contact form|enquiry form|get in touch|contact us|start your project|request a quote|book a consultation|tell us about your project|discuss your project|send (?:us )?(?:a message|an enquiry)|full contact details)\b/i;

function excerpt(line: string, anchor: RegExp, limit: number) {
  const index = anchor.exec(line)?.index ?? 0;
  const before = line.slice(0, index).trim().split(/\s+/).filter(Boolean);
  const after = line.slice(index).trim().split(/\s+/);
  const start = before.slice(-3);
  return [...start, ...after.slice(0, limit - start.length)].join(' ');
}

function verifyContact(candidate: DiscoveryCandidate, url: URL, raw: string, geography: string, intent: ServiceIntent): Omit<ReportEvidenceSource, 'sourceId'> | null {
  const city = geography.split(',')[0].trim().replace(/\s+(?:UK|U\.K\.|USA|United Kingdom|United States|India|Canada|Australia)$/i, '');
  if (city.length < 2) return null;
  const locality = new RegExp(`(?:^|[^\\p{L}\\p{N}])${city.replace(/[.*+?^\${}()|[\]\\]/g, '\\$&')}(?:$|[^\\p{L}\\p{N}])`, 'iu');
  const lines = raw.slice(0, 90_000).split('\n').map(line => line.replace(/^[#>*\s]+/, '').replaceAll(/\s+/g, ' ').trim()).filter(Boolean);
  const serviceLine = lines.find(line => intent.matches(line));
  // Location pages routinely advertise a city without having an office there.
  // Only claim coverage, and require a positive service-area statement.
  const locationLines = lines.filter(line => locality.test(line) && !line.includes('?') &&
    /\b(?:serv(?:e|es|ing)|work(?:s|ing)? (?:with|across)|for .*businesses|clients|based in|office in|located in|travel to|across)\b/i.test(line) &&
    !/\b(?:no longer|does not serve|do not serve|outside our service area)\b/i.test(line));
  const locationLine = locationLines.find(line => /\b(?:serv(?:e|es|ing)|work(?:s|ing)? (?:with|across)|travel to|across)\b/i.test(line)) ?? locationLines[0];
  if (!serviceLine || !locationLine) return null;
  const email = (raw.match(businessEmail) ?? []).find(value => value.split('@')[1].toLowerCase() === hostKey(url));
  const channelLine = lines.find(line => enquiry.test(line) && (line.length > 25 || /\b(?:form|start your project|request a quote|full contact details)\b/i.test(line)));
  if (!email && !channelLine) return null;
  const organisation = companyName(candidate.title, hostKey(url), lines);
  const topicWord = tokenize(intent.reach).find(word => serviceLine.toLowerCase().includes(word));
  const serviceAnchor = topicWord ? new RegExp(topicWord, 'iu') : /\b(?:services|company)\b/i;
  const serviceQuote = excerpt(serviceLine, serviceAnchor, 10);
  const placeQuote = excerpt(locationLine, locality, 9);
  const enquiryQuote = email ?? channelLine?.match(enquiry)?.[0];
  return {
    title: `Verified resource · ${organisation} services and enquiries`, sourceUrl: url.href, fetchedAt: new Date().toISOString(),
    passage: `${organisation} publisher excerpts for ${intent.role.toLowerCase()} and ${city} service coverage: “${serviceQuote}” / “${placeQuote}” / “${enquiryQuote}”.`,
    contact: { organisation, role: intent.role, location: `Serves ${city}`, channel: email ? 'Business email on publisher page' : 'Publisher enquiry page',
      ...(email && { email }), ask: intent.ask },
  };
}

export async function verifyDiscoveredProviders(candidates: DiscoveryCandidate[], geography: string, intent: ServiceIntent,
  extract: ReturnType<typeof tavilyExtract>, signal: AbortSignal) {
  const selected = new Map<string, { candidate: DiscoveryCandidate; url: URL }>();
  const hosts = new Set<string>();
  for (const candidate of candidates) {
    const url = providerSite(candidate.url);
    if (!url || hosts.has(hostKey(url))) continue;
    selected.set(url.href, { candidate, url });
    hosts.add(hostKey(url));
    if (selected.size === 5) break;
  }
  if (!selected.size) return { sources: [], outcome: 'no_candidate_sites' };
  try {
    const pages = await extract([...selected.keys()], `${geography} ${intent.reach} services company contact project enquiries email contact form office`.slice(0, 300), signal);
    const sources: Omit<ReportEvidenceSource, 'sourceId'>[] = [];
    const seen = new Set<string>();
    for (const page of pages) {
      const url = providerSite(page.url);
      const hit = url && selected.get(url.href);
      if (!hit || seen.has(hit.url.href)) continue;
      const source = verifyContact(hit.candidate, hit.url, page.raw_content, geography, intent);
      if (!source) continue;
      seen.add(hit.url.href);
      sources.push(source);
      if (sources.length === 3) break;
    }
    return { sources, outcome: sources.length ? 'verified' : 'no_verified_contact' };
  } catch (error) {
    if (!(error instanceof DiscoveryUnavailable)) throw error;
    return { sources: [], outcome: error.reason };
  }
}
