import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type DiscoveryCandidate, tavilyExtract } from '../src/research/discovery.js';
import { cataloguePublishers, collectMarketPassages, collectPublisherEvidence, focusedMarketQuery } from '../src/research/publisher-evidence.js';
import { collectQuestionEvidence } from '../src/research/question-evidence.js';

const product = 'https://footwear.example.com/products/vegan-sandal';
const location = 'https://footwear.example.com/pages/store-locator';
const candidate = (url: string, title: string): DiscoveryCandidate => ({
  url, title, provider: 'tavily', questionIds: [], retrievedAt: '2026-12-26T10:00:00Z',
});

test('open-text market search verifies a publisher article without accepting search snippets', async () => {
  const query = 'To see the interest of people on affordable smartphones, Leeds to make one and the current market gaps India';
  const article = 'https://publisher.example.com/news/handset-market';
  const foreign = 'https://other.example.com/news/smartphone-market';
  const passage = 'The Indian smartphone market includes budget smartphones offered across several price segments in India.';
  assert.equal(focusedMarketQuery(query, 'India'), 'smartphone');
  const result = await collectMarketPassages([candidate(article, 'Smartphones in India'), candidate(foreign, 'Smartphones in Canada')],
    [query], 'India', async () => [
      { url: article, raw_content: passage },
      { url: foreign, raw_content: 'Affordable smartphones in Canada are offered across several different budget segments.' },
      { url: 'https://unrequested.example.com', raw_content: passage },
    ], new AbortController().signal);
  assert.deepEqual(result.sources.map(source => [source.sourceUrl, source.passage]), [[article, passage]]);
});

test('question evidence keeps example names and ignores unrequested pages', async () => {
  const page = 'https://agents.example.com/agents';
  const directory = 'https://directory.example.com/solution-provider-directory/example';
  const verified = await collectQuestionEvidence([candidate(page, 'Agent examples'), candidate(directory, 'Provider directory')],
    'What AI agents are there?', 'Q1', 'AI agent products official documentation', async urls => {
      assert.deepEqual(urls, [page]);
      return [{ url: page, raw_content: 'Customer Support AI Agent\nProduct Recommendation Agent\n' },
        { url: directory, raw_content: 'Unverified Customer Support Agent\nUnverified Data Analysis Agent' }];
    }, new AbortController().signal);
  assert.equal(verified.sources.length, 1);
  assert.deepEqual(verified.sources[0].questionIds, ['Q1']);
  assert.match(verified.sources[0].passage, /Customer Support AI Agent.*Product Recommendation Agent/);
});

test('verifies a directly published bowl menu and a starting price using local publisher text', async () => {
  const menu = 'https://kitchen.example.com/menu';
  const listing = 'https://bowls.example.com/product/weight-loss-meal-bowl';
  const outside = 'https://diner.example.com/menu';
  const directory = 'https://zomato.com/hyderabad/example/menu';
  const result = await collectPublisherEvidence([candidate(menu, 'Kitchen menu'), candidate(listing, 'Protein Bowl | Kitchen'),
    candidate(outside, 'Diner menu'), candidate(directory, 'Delivery listings')], ['healthy food bowls Hyderabad menu prices'], 'Hyderabad, India', async urls => {
    assert.deepEqual(urls, [listing, menu, outside]);
    return [
      { url: listing, raw_content: 'Deliver fresh meals in Hyderabad.\nRegister [...] Weight Loss Meal Bowl\nStarts from ₹4,499.00' },
      { url: menu, raw_content: 'Our Hyderabad branch menu\nCrispy Falafel Bowl\n₹329' },
      { url: outside, raw_content: 'Our Bengaluru branch menu\nCrispy Falafel Bowl\n₹199' },
    ];
  }, new AbortController().signal);
  assert.deepEqual(result.sources.map(source => source.sourceUrl), [listing, menu]);
  assert.match(result.sources[0].passage, /^Weight Loss Meal Bowl · Advertised from ₹4,499\.00/);
  assert.match(result.sources[1].passage, /Crispy Falafel Bowl · Advertised menu price ₹329/);
});

test('converts bounded publisher text into evidence and ignores snippets, redirects and unsafe destinations', async () => {
  const searches = ['vegan sandals Hyderabad'];
  const transport: typeof fetch = async (url, options) => {
    assert.equal(String(url), 'https://api.tavily.com/extract');
    assert.equal(options?.redirect, 'error');
    const input = JSON.parse(String(options?.body));
    assert.deepEqual(input.urls, [product, location]);
    assert.equal(input.extract_depth, 'basic');
    return Response.json({ results: [
      { url: product, raw_content: 'Vegan Leather Sandal\nAdd to cart\nSale price ₹999.00\nUnrelated copyrighted sales copy.' },
      { url: location, raw_content: 'Visit the market branch, Example Mall, Madhapur, Hyderabad 500081.' },
      { url: 'https://unrelated.example.com/products/shoes', raw_content: 'The unrelated page must not become an evidence source.' },
    ] });
  };
  const evidence = await collectPublisherEvidence([
    candidate('https://127.0.0.1/products/vegan', 'Vegan Sandal'),
    candidate('https://www.tradeindia.com/products/vegan-sandal.html', 'Vegan Sandal supplier listing'),
    candidate('https://footwear.example.com/blog/vegan', 'Search excerpt claiming high sales'),
    candidate(product, 'Vegan Leather Sandal – Publisher'),
    candidate(location, 'Publisher Store Locator'),
  ], searches, 'Hyderabad', tavilyExtract('fixture', transport), new AbortController().signal);
  assert.equal(evidence.outcome, 'verified');
  assert.deepEqual(evidence.sources.map(source => source.sourceUrl), [product, location]);
  assert.equal(evidence.sources[0].passage, 'Vegan Leather Sandal · Advertised price ₹999.00');
  assert.match(evidence.sources[1].passage, /Hyderabad 500081/);
  assert.ok(evidence.sources.every(source => !('raw_content' in source)));
});

test('does not accept an unconfirmed search title or a branch in a different city', async () => {
  const evidence = await collectPublisherEvidence([
    candidate(product, 'Vegan Leather Sandal – Publisher'), candidate(location, 'Publisher Store Locator'),
  ], ['vegan sandals'], 'Hyderabad', async () => [
    { url: product, raw_content: 'Access limited.' },
    { url: location, raw_content: 'Visit the branch, Central Market, Bengaluru 560001.' },
  ], new AbortController().signal);
  assert.deepEqual(evidence, { sources: [], outcome: 'no_matching_publisher_text' });
});

test('a publisher follow-up can verify a catalogue claim without treating the homepage title as evidence', async () => {
  const root = candidate('https://footwear.example.com/', 'Vegan Shoes — Example Footwear');
  const collection = candidate('https://footwear.example.com/collections/featured', 'Featured Vegan Shoes — Example Footwear');
  assert.deepEqual(cataloguePublishers([root, collection]), ['footwear.example.com']);
  const evidence = await collectPublisherEvidence([root, collection], ['vegan footwear'], 'Hyderabad', async urls => {
    assert.deepEqual(urls, [collection.url, root.url]);
    return [{ url: collection.url, raw_content: 'Featured items\nVegan, PETA-approved\n₹ 1,799' }];
  }, new AbortController().signal);
  assert.equal(evidence.outcome, 'verified');
  assert.equal(evidence.sources[0].passage, 'Publisher catalogue label: Vegan, PETA-approved');
  assert.equal(evidence.sources[0].sourceUrl, collection.url);
});
