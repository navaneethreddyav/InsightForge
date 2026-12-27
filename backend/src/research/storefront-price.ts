import { z } from 'zod';

// Publisher reads are limited to the two storefronts reviewed for this market.
// Tavily must discover the product URL before this adapter reads it.
const storefronts = new Set(['www.monrow.in', 'www.birkenstock.in']);
const productPath = /^\/(?:collections\/[a-z0-9_-]+\/)?products\/[a-z0-9_-]+\/?$/i;
const inrOffer = z.object({
  priceCurrency: z.literal('INR'),
  price: z.union([z.number(), z.string().regex(/^\d+(?:\.\d{1,2})?$/)]).transform(Number).pipe(z.number().positive().max(1_000_000)),
  url: z.string().optional(),
});
const product = z.object({
  '@type': z.literal('Product'), name: z.string().trim().min(3).max(150),
  description: z.string().optional(), brand: z.union([z.string(), z.object({ name: z.string() })]).optional(),
  offers: z.unknown(),
});

export interface StorefrontOffer { title: string; brand: string; amount: number; from: boolean; url: string }

export async function readBoundedPublisherText(url: URL, signal: AbortSignal, limit: number, transport = fetch) {
  const response = await transport(url, { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(7000)]) });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    return '';
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let result = '';
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) return result + decoder.decode();
    bytes += chunk.value.byteLength;
    if (bytes > limit) { await reader.cancel(); return ''; }
    result += decoder.decode(chunk.value, { stream: true });
  }
}

function robotsAllowsProduct(robots: string, pathname: string) {
  if (!robots) return false;
  // Apply product exclusions from every group as a conservative publisher rule.
  return !robots.split('\n').some(line => {
    const rule = /^\s*Disallow:\s*([^#\s]+)/i.exec(line)?.[1];
    if (!rule) return false;
    const pattern = rule.split('*').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    return new RegExp('^' + pattern.replace(/\\\$$/, '$')).test(pathname);
  });
}

export async function storefrontOffer(candidate: string, veganRequested: boolean, signal: AbortSignal, transport = fetch): Promise<StorefrontOffer | null> {
  try {
    const url = new URL(candidate);
    if (url.protocol !== 'https:' || !storefronts.has(url.hostname) || url.port || url.username || url.password || !productPath.test(url.pathname)) return null;
    url.hash = '';
    url.search = '';
    const robots = await readBoundedPublisherText(new URL('/robots.txt', url), signal, 96 * 1024, transport);
    if (!robotsAllowsProduct(robots, url.pathname)) return null;
    const html = await readBoundedPublisherText(url, signal, 1536 * 1024, transport);
    for (const match of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
      let parsed: unknown;
      try { parsed = JSON.parse(match[1]); } catch { continue; }
      const graph = z.object({ '@graph': z.array(z.unknown()) }).safeParse(parsed);
      const nodes = Array.isArray(parsed) ? parsed : graph.success ? graph.data['@graph'] : [parsed];
      for (const value of nodes) {
        const entry = product.safeParse(value);
        if (!entry.success) continue;
        const item = entry.data;
        if (veganRequested && !/\bvegan\b/i.test(item.name + ' ' + (item.description ?? '').replace(/<[^>]*>/g, ' '))) continue;
        const offers = (Array.isArray(item.offers) ? item.offers : [item.offers]).flatMap(raw => {
          const offer = inrOffer.safeParse(raw);
          if (!offer.success) return [];
          if (offer.data.url) {
            const offerUrl = new URL(offer.data.url, url);
            if (offerUrl.origin !== url.origin || offerUrl.pathname.split('/').filter(Boolean).at(-1) !== url.pathname.split('/').filter(Boolean).at(-1)) return [];
          }
          return [offer.data.price];
        });
        if (offers.length) return { title: item.name, brand: (typeof item.brand === 'string' ? item.brand : item.brand?.name) || url.hostname.replace(/^www\./, ''),
          amount: Math.min(...offers), from: new Set(offers).size > 1, url: url.href };
      }
    }
    return null;
  } catch {
    signal.throwIfAborted();
    return null;
  }
}
