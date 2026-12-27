import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DiscoveryCandidate } from '../src/research/discovery.js';
import { providerSearchIntents, providerSite, verifyDiscoveredProviders } from '../src/research/provider-discovery.js';

const signal = new AbortController().signal;
const candidate = (url: string, title: string): DiscoveryCandidate => ({
  url, title, provider: 'tavily', questionIds: [], retrievedAt: '2026-12-27T09:00:00Z',
});

test('verifies software services and a Manchester service area even when the office is elsewhere', async () => {
  const intent = providerSearchIntents(['Custom software development for booking in Manchester, UK'], 'Manchester, UK')[0];
  const goodUrl = 'https://workshop.example.com/manchester';
  const noLocation = 'https://outsider.example.com/';
  const result = await verifyDiscoveredProviders([
    candidate(goodUrl, 'Bespoke software – Workshop'), candidate(noLocation, 'Software services – Outsider'),
    candidate('http://127.0.0.1/', 'Private'), candidate('https://www.linkedin.com/company/directory/', 'Directory'),
  ], 'Manchester UK', intent, async urls => {
    assert.deepEqual(urls, [goodUrl, noLocation]);
    return [
      { url: goodUrl, raw_content: 'Workshop provides bespoke software development.\nWe work with Manchester businesses from an office in Leeds.\nTell us about your project at hello@workshop.example.com.\nIndividual contact jane@workshop.example.com.' },
      { url: noLocation, raw_content: 'Outsider develops bespoke software for Bristol clients.\nManchester: questions?\nContact us using our project enquiry form.' },
      { url: 'https://elsewhere.example.com/', raw_content: 'Software development for Manchester businesses. Contact form and enquiries.' },
    ];
  }, signal);
  assert.equal(result.outcome, 'verified');
  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].contact?.organisation, 'Workshop');
  assert.equal(result.sources[0].contact?.location, 'Serves Manchester');
  assert.equal(result.sources[0].contact?.email, 'hello@workshop.example.com');
  assert.doesNotMatch(JSON.stringify(result), /jane@/);
});

test('uses public topic terms for an industry outside the speciality presets', async () => {
  const intent = providerSearchIntents(['commercial label printing Bristol'], 'Bristol, UK')[0];
  assert.match(intent.reach, /label printing/);
  const site = 'https://press.example.com/';
  const result = await verifyDiscoveredProviders([candidate(site, 'Bristol label printing – Press')], 'Bristol, UK', intent, async () => [
    { url: site, raw_content: 'Press offers commercial label printing services.\nWe serve Bristol businesses and local shops.\nRequest a quote for your next label order.' },
  ], signal);
  assert.equal(result.sources[0].contact?.organisation, 'Press');
  assert.equal(result.sources[0].contact?.channel, 'Publisher enquiry page');
});

test('ignores unsafe, directory, redirected and credential-bearing contact links', () => {
  for (const url of ['https://127.0.0.1', 'https://localhost', 'https://intranet.internal', 'https://person:pass@workshop.com/',
    'https://workshop.com:8443/', 'https://www.clutch.co.uk/directory', 'https://workshop.com/private.pdf']) assert.equal(providerSite(url), null);
  assert.equal(providerSite('https://workshop.com/contact?ref=search#top')?.href, 'https://workshop.com/contact');
});
