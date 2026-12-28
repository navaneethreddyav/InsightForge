import { isIP } from 'node:net';
import { DiscoveryUnavailable, type DiscoveryCandidate, type tavilyExtract } from './discovery.js';
import type { ReportEvidenceSource } from '../services/report/types.js';
import type { storefrontOffer } from './storefront-price.js';

const productPath = /\/(?:products?|item|p)\//i;
const storePath = /\/(?:[^/]*store-locator|[^/]*brand-store|locations?)(?:[/-]|$)|\/[^/]+-store-in-[^/]+/i;
const cataloguePath = /\/(?:collections?|catalogue|catalog|shop)\/|^\/pages\/(?:our-story|about-us)\/?$/i;
const menuPath = /\/(?:menus?|food-menu)(?:[/.\-]|$)/i;
const foodTerms = /\b(?:bowls?|salads?|meals?)\b/i;
const aggregators = /(?:^|\.)(?:tradeindia|indiamart|zomato|swiggy|magicpin|restaurant-guru|tripadvisor|justdial|youtube|instagram|facebook)\.[a-z.]+$/i;
const price = /(?:₹|\bINR\b|\bRs\.?)[ \t]*(\d[\d,]*(?:\.\d{1,2})?)/i;
const productTerms = /\b(?:vegan|footwear|shoes?|sandals?|flats?|sliders?|sneakers?)\b/i;
const queryNoise = new Set('about analyse analyze affordable busines compare current evidence find gaps interest know leed lead look make market need one people plan report research see them they want what where which with would'.split(' '));
const marketWords = (text: string) => [...new Set((text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])
  .map(word => word.replace(/(?<=[a-z]{4})s$/, '')))];

export function focusedMarketQuery(query: string, geography: string) {
  const place = new Set(marketWords(geography));
  return marketWords(query).filter(word => !queryNoise.has(word) && !place.has(word)).slice(0, 6).join(' ');
}

function publisherUrl(input: string) {
  try {
    const url = new URL(input);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !url.hostname.includes('.') ||
        isIP(url.hostname) || aggregators.test(url.hostname) || /\.(?:local|internal|localhost|test|invalid|example)$/i.test(url.hostname)) return null;
    url.hash = '';
    return url;
  } catch { return null; }
}

function words(text: string, limit: number) {
  return text.trim().split(/\s+/).slice(0, limit).join(' ');
}

function matchesVeganFootwear(title: string) {
  return /\bvegan\b/i.test(title) && productTerms.test(title.replace(/\bvegan\b/gi, ''));
}

export function cataloguePublishers(candidates: DiscoveryCandidate[]) {
  return [...new Set(candidates.flatMap(candidate => {
    const url = publisherUrl(candidate.url);
    return url && (url.pathname === '/' || cataloguePath.test(url.pathname)) && matchesVeganFootwear(candidate.title)
      ? [url.hostname.replace(/^www\./, '')] : [];
  }))].slice(0, 3);
}

export function productPublishers(candidates: DiscoveryCandidate[]) {
  return [...new Set(candidates.flatMap(candidate => {
    const url = publisherUrl(candidate.url);
    return url && productPath.test(url.pathname) ? [url.hostname.replace(/^www\./, '')] : [];
  }))].slice(0, 3);
}

function publisherLines(raw: string) {
  return raw.split(/\n|\[\.\.\.\]/).map(line => line.replace(/^[#>*\s]+/, '').replaceAll(/\s+/g, ' ').trim()).filter(Boolean);
}

export async function collectMarketPassages(candidates: DiscoveryCandidate[], queries: string[], geography: string,
  extract: ReturnType<typeof tavilyExtract>, signal: AbortSignal) {
  const topics = new Set(queries.flatMap(query => focusedMarketQuery(query, geography).split(' ').filter(Boolean)));
  const places = marketWords(geography);
  const pages = new Map<string, string>();
  const hosts = new Set<string>();
  for (const candidate of candidates) {
    const url = publisherUrl(candidate.url);
    const host = url?.hostname.replace(/^www\./, '');
    if (!url || !host || hosts.has(host) || marketWords(candidate.title).every(word => !topics.has(word))) continue;
    pages.set(url.href, candidate.title);
    hosts.add(host);
    if (pages.size === 5) break;
  }
  if (!pages.size) return { sources: [], outcome: 'no_publisher_candidates' };
  try {
    const results = await extract([...pages.keys()], queries.join(' ').slice(0, 300), signal);
    const sources: Omit<ReportEvidenceSource, 'sourceId'>[] = [];
    for (const result of results) {
      const url = publisherUrl(result.url)?.href;
      const title = url && pages.get(url);
      if (!url || !title) continue;
      const titleWords = new Set(marketWords(title));
      const passage = publisherLines(result.raw_content.slice(0, 60_000)).find(line => {
        if (line.length < 55 || line.length > 450 || /^(?:\[|!|https?:)|captcha|cookies policy|access denied|sign in to continue/i.test(line)) return false;
        const terms = new Set(marketWords(line));
        const matching = [...terms].filter(word => topics.has(word));
        return matching.length > 0 && (matching.length >= 2 || titleWords.has(matching[0])) &&
          (!places.length || places.some(word => terms.has(word) || titleWords.has(word)));
      });
      if (!passage) continue;
      sources.push({ sourceUrl: url, title: `Verified publisher page · ${title}`.slice(0, 240), passage, fetchedAt: new Date().toISOString() });
      pages.delete(url);
      if (sources.length === 3) break;
    }
    return { sources, outcome: sources.length ? 'verified' : 'no_matching_publisher_text' };
  } catch (error) {
    if (!(error instanceof DiscoveryUnavailable)) throw error;
    return { sources: [], outcome: error.reason };
  }
}

function listingPassage(lines: string[], title: string, sourceUrl: string, veganRequested: boolean) {
  const product = title.split(/ [-–—|] /)[0];
  const slug = new URL(sourceUrl).pathname.split('/').at(-1) ?? '';
  const productWords = [...new Set(slug.toLowerCase().match(/[a-z]{4,}/g) ?? [])];
  const index = lines.findIndex(line => {
    if (line.length < 18 || line.length > 150 || (veganRequested && !/\bvegan\b/i.test(line))) return false;
    const tokens = new Set(line.toLowerCase().match(/[a-z]{4,}/g) ?? []);
    return line.toLowerCase().includes(product.toLowerCase()) ||
      (productWords.length >= 3 && productWords.filter(word => tokens.has(word)).length >= Math.max(3, productWords.length - 1));
  });
  if (index < 0) return;
  const nearby = lines.slice(index + 1, index + 9);
  const startingPrice = nearby.slice(0, 3).find(line => /^(?:starts? |starting )?from\s*₹\s*\d/i.test(line))?.match(price)?.[1];
  if (startingPrice) return words(lines[index], 14) + ` · Advertised from ₹${startingPrice}`;
  const advertised = nearby.find(line => /\b(?:sale|current|offer) price\b/i.test(line) && price.test(line));
  const amount = advertised?.match(price)?.[1] ?? nearby.map(line => line.match(/^₹\s*(\d[\d,]*(?:\.\d{1,2})?)\s*MRP\s*₹/i)?.[1]).find(Boolean);
  return words(lines[index], 14) + (amount ? ` · Advertised price ₹${amount}` : ' · Listed product');
}

function menuPassage(lines: string[], city: string) {
  const local = lines.find(line => line.length <= 200 && locationMention(line, city) &&
    /\b(?:delivery|deliver|address|located|location|visit|outlet|branch|menu)\b/i.test(line));
  if (!local) return;
  for (const [index, line] of lines.entries()) {
    const dish = /^([\p{L}][\p{L}\p{N} &'’(),-]{5,75}\b)(?:\s*₹\s*([\d,]+(?:\.\d{1,2})?))?$/u.exec(line);
    if (!dish || !/\bbowl\b/i.test(dish[1])) continue;
    const amount = dish[2] ?? lines.slice(index + 1, index + 4)
      .find(next => /^₹\s*[\d,]+(?:\.\d{1,2})?$/.test(next))?.match(price)?.[1];
    if (amount && Number(amount.replaceAll(',', '')) > 0) {
      return `${dish[1]} · Advertised menu price ₹${amount} · Publisher location text: “${words(local, 10)}”`;
    }
  }
}

function locationMention(line: string, city: string) {
  return !!city && new RegExp('(?:^|[^\\p{L}\\p{N}])' + city.replace(/[.*+?^$\{\}()|[\]\\]/g, '\\$&') + '(?:$|[^\\p{L}\\p{N}])', 'iu').test(line);
}

async function collectPublisherEvidence(
  candidates: DiscoveryCandidate[], queries: string[], geography: string,
  extract: ReturnType<typeof tavilyExtract>, signal: AbortSignal, verifyPrice?: typeof storefrontOffer,
) {
  const selected = new Map<string, { title: string; kind: 'product' | 'store' | 'catalogue' | 'menu' }>();
  const storeHosts = new Set<string>();
  const productHosts = new Set<string>();
  const veganRequested = /\bvegan\b/i.test(queries.join(' '));
  const foodRequested = /\bbowls?\b/i.test(queries.join(' ')) && /\b(?:restaurant|food|healthy|protein|salad|meal|menu)\b/i.test(queries.join(' '));
  const menuHosts = new Set<string>();
  let products = 0;
  const city = geography.split(',')[0].trim().toLowerCase();
  const priority = (candidate: DiscoveryCandidate) => productPath.test(candidate.url) ? 5 : storePath.test(candidate.url)
    ? (candidate.url.toLowerCase().includes(city) ? 4 : 3) : foodRequested && menuPath.test(candidate.url) ? 3 : cataloguePath.test(candidate.url) ? 2 : 0;
  const ordered = [...candidates].sort((a, b) => priority(b) - priority(a));
  for (const candidate of ordered) {
    const url = publisherUrl(candidate.url);
    if (!url || selected.has(url.href)) continue;
    const product = productPath.test(url.pathname);
    const store = storePath.test(url.pathname) || url.hostname.startsWith('stores.');
    const menu = foodRequested && menuPath.test(url.pathname);
    const catalogue = veganRequested && matchesVeganFootwear(candidate.title) && (url.pathname === '/' || cataloguePath.test(url.pathname));
    if (!product && !store && !catalogue && !menu) continue;
    if (store && storeHosts.has(url.hostname)) continue;
    const host = url.hostname.replace(/^www\./, '');
    if (product && (products >= 3 || productHosts.has(host) || /\.(?:oembed|json)$/i.test(url.pathname))) continue;
    if (product && /\b(?:vegan|footwear|shoes?|sandals?)\b/i.test(queries.join(' ')) && !productTerms.test(candidate.title)) continue;
    if (foodRequested && product && !foodTerms.test(candidate.title)) continue;
    if (veganRequested && menu) continue;
    if (menu && menuHosts.has(host)) continue;
    selected.set(url.href, { title: candidate.title, kind: product ? 'product' : store ? 'store' : menu ? 'menu' : 'catalogue' });
    if (menu) menuHosts.add(host);
    if (store) storeHosts.add(url.hostname);
    if (product) {
      products++;
      productHosts.add(host);
    }
    if (selected.size === 5) break;
  }
  if (!selected.size) return { sources: [], outcome: 'no_publisher_candidates' };
  const fetchedAt = new Date().toISOString();
  const prices = verifyPrice ? await Promise.all([...selected].filter(([, item]) => item.kind === 'product')
    .map(([url]) => verifyPrice(url, veganRequested, signal))) : [];
  const priced: Omit<ReportEvidenceSource, 'sourceId'>[] = prices.flatMap(offer => offer ? [{
    sourceUrl: offer.url, title: `Verified publisher page · ${offer.title} · ${offer.brand}`,
    passage: `${offer.title} · Online advertised price ${offer.from ? 'from ' : ''}₹${offer.amount.toLocaleString('en-IN')}`,
    fetchedAt, market: { kind: 'product', brand: offer.brand, product: offer.title, amount: offer.amount, from: offer.from },
  }] : []);
  const seen = new Set(priced.map(source => source.sourceUrl));
  const pending = [...selected.keys()].filter(url => !seen.has(url.split(/[?#]/, 1)[0]));
  if (!pending.length) return { sources: priced, outcome: priced.length ? 'verified' : 'no_matching_publisher_text' };
  try {
    const focus = foodRequested ? `${geography} restaurant delivery area menu food bowls item advertised price starts from INR` : queries.join(' ');
    const results = await extract(pending, focus.slice(0, 300), signal);
    const sources: Omit<ReportEvidenceSource, 'sourceId'>[] = results.flatMap(({ url, raw_content }) => {
      const sourceUrl = publisherUrl(url)?.href;
      const source = sourceUrl && selected.get(sourceUrl);
      if (!sourceUrl || !source || seen.has(sourceUrl)) return [];
      const lines = publisherLines(raw_content);
      const address = source.kind === 'store' && city.length >= 3 ? lines.find(line =>
        line.length >= 25 && line.length <= 240 && line.toLowerCase().includes(city) &&
        /\b\d{5,6}\b/.test(line) && !/@|\b(?:phone|email|whatsapp)\b/i.test(line)) : undefined;
      const catalogueLine = source.kind === 'catalogue' && /add to cart|regular price|shop all|\bMRP\b|₹/i.test(raw_content)
        ? lines.find(line => line.length >= 25 && line.length <= 150 && matchesVeganFootwear(line)) : undefined;
      const catalogueTag = source.kind === 'catalogue' && cataloguePath.test(new URL(sourceUrl).pathname) && price.test(raw_content)
        ? lines.map(line => line.match(/\bvegan,\s*PETA-approved\b/i)?.[0]).find(Boolean) : undefined;
      const localFood = foodRequested && source.kind === 'product' ? lines.find(line => locationMention(line, city) &&
        /\b(?:delivery|deliver|address|located|location)\b/i.test(line)) : undefined;
      const listing = source.kind === 'product' ? listingPassage(lines, source.title, sourceUrl, veganRequested) : undefined;
      const passage = source.kind === 'menu' ? menuPassage(lines, city)
        : listing && foodRequested ? (localFood ? `${listing} · Publisher service area: “${words(localFood, 15)}”` : undefined)
        : source.kind === 'product' ? listing
        : address ? words(address, 20) : catalogueLine ? words(catalogueLine, 20)
        : catalogueTag ? `Publisher catalogue label: ${catalogueTag}` : undefined;
      if (!passage || passage.length < 25) return [];
      seen.add(sourceUrl);
      const website = new URL(sourceUrl).hostname.replace(/^www\./, '');
      return [{ sourceUrl, title: `Verified publisher page · ${source.kind === 'store' ? website + ' store locator' : source.title}`, passage, fetchedAt,
        ...(address ? { market: { kind: 'store' as const, city: geography.split(',')[0].trim() } } : {}) }];
    });
    return { sources: [...priced, ...sources], outcome: priced.length || sources.length ? 'verified' : 'no_matching_publisher_text' };
  } catch (error) {
    if (!(error instanceof DiscoveryUnavailable)) throw error;
    return { sources: priced, outcome: priced.length ? 'verified' : error.reason };
  }
}

export { collectPublisherEvidence };
