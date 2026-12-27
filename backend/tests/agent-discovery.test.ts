import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { roles, specialistPlan } from '../src/agents/registry.js';
import { generateStructured, isIndependentRoute, type ModelRoute } from '../src/agents/gateway.js';
import { localOllama } from '../src/agents/model-routes.js';
import { independentlyReview } from '../src/agents/review.js';
import { braveDiscovery, discover, tavilyDiscovery, type ProviderId } from '../src/research/discovery.js';

test('selects bounded research roles and escalates regulated research', () => {
  assert.equal(Object.keys(roles).length, 20);
  const plan = specialistPlan('Licensing, competitors, costs, prices, customer reviews and local growth scenarios',
    ['Which margin is expected?', 'Where should we expand?'], 'standard');
  assert.equal(plan.specialists.length, 7);
  assert.ok(plan.specialists.includes('A14'));
  assert.equal(plan.requiresHumanReview, true);
  assert.deepEqual(plan.questionIds, ['Q1', 'Q2']);
  assert.equal(specialistPlan('New service', [], 'deep').specialists.length, 3);
});

test('structured repair preserves reserved usage and review uses a separate approved route', async () => {
  let calls = 0;
  const author: ModelRoute = {
    id: 'author', provider: 'author-provider', capabilities: ['reasoning', 'review'], allowPrivateData: true,
    async generate() { throw new Error('The author cannot review its own report'); },
  };
  const reviewer: ModelRoute = {
    id: 'reviewer', provider: 'review-provider', capabilities: ['review'], allowPrivateData: true,
    async generate(call) {
      calls++;
      if (calls === 2) assert.equal(call.maxOutputTokens, 10);
      return { value: calls === 1 ? null : { accepted: true }, inputTokens: 5, outputTokens: 10 };
    },
  };
  const request = {
    capability: 'review' as const, containsPrivateData: true, authorRouteId: author.id,
    signal: new AbortController().signal, instruction: 'Review', data: {},
  };
  await assert.rejects(generateStructured([author], request, z.boolean(), { inputTokens: 20, outputTokens: 20 }), /approved/);
  const result = await generateStructured([author, reviewer], request, z.object({ accepted: z.boolean() }),
    { inputTokens: 20, outputTokens: 20 });
  assert.deepEqual(result, { value: { accepted: true }, routeId: 'reviewer', inputTokens: 10, outputTokens: 20 });
});

test('local review requires an explicitly separate model family', () => {
  const generate: ModelRoute['generate'] = async () => ({ value: {}, inputTokens: 1, outputTokens: 1 });
  const author: ModelRoute = {
    id: 'ollama:gemma3:4b', provider: 'ollama', localModelFamily: 'gemma',
    capabilities: ['reasoning'], allowPrivateData: true, generate,
  };
  const reviewer: ModelRoute = {
    ...author, id: 'ollama:qwen3:4b', localModelFamily: 'qwen', capabilities: ['review'],
  };
  assert.equal(isIndependentRoute(author, author), false);
  assert.equal(isIndependentRoute({ ...reviewer, localModelFamily: 'gemma' }, author), false);
  assert.equal(isIndependentRoute({ ...reviewer, localModelFamily: undefined }, author), false);
  assert.equal(isIndependentRoute(reviewer, author), true);
});

test('local reviewer assembles streamed output and requires a completed verdict', async () => {
  const chunks = [
    { done: false, response: '{"approved":' },
    { done: false, response: 'true,"issues":[]}' },
    { done: true, response: '', prompt_eval_count: 12, eval_count: 7 },
  ];
  const verify = (lines: object[]) => localOllama('qwen3:4b', async (_input, init) => {
    assert.equal(JSON.parse(String(init?.body)).stream, true);
    return new Response(lines.map(line => JSON.stringify(line)).join('\n'));
  }, true).generate({ instruction: 'Review the source.', data: {}, schema: {}, maxInputTokens: 40, maxOutputTokens: 20,
    signal: new AbortController().signal });

  assert.deepEqual(await verify(chunks), { value: { approved: true, issues: [] }, inputTokens: 12, outputTokens: 7 });
  await assert.rejects(verify(chunks.slice(0, 2)), /did not finish/);
});

test('a rate-limited discovery adapter falls back through policy and budget', async () => {
  const calls: string[] = [];
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(input.toString());
    calls.push(url.hostname);
    assert.equal(init?.redirect, 'error');
    if (url.hostname === 'api.search.brave.com') return new Response('', { status: 429 });
    return Response.json({ results: [
      { url: 'https://example.test/market#first', title: 'Market study' },
      { url: 'https://example.test/market#duplicate', title: 'Duplicate' },
    ] });
  };
  const adapters = [braveDiscovery('fixture', transport), tavilyDiscovery('fixture', transport)];
  const query = { text: 'Public market statistics', approvedForDiscovery: true, questionIds: ['Q1', 'Q2'] };
  const allowed = new Set<ProviderId>(['brave', 'tavily']);
  const signal = new AbortController().signal;
  await assert.rejects(discover({ ...query, approvedForDiscovery: false }, adapters, allowed, async () => true, signal));
  assert.equal(calls.length, 0);
  const result = await discover(query, adapters, allowed, async () => true, signal);
  assert.deepEqual(result.attempts, [{ provider: 'brave', outcome: 'rate_limited' }, { provider: 'tavily', outcome: 'ok' }]);
  assert.equal(result.candidates.length, 1);
  assert.deepEqual(result.candidates[0].questionIds, ['Q1', 'Q2']);
});

test('review rejects weak evidence and sends regulated content to a human', async () => {
  const passage = 'The publication covers a defined business survey and its limitations.';
  const sourceUrl = 'https://example.test/report';
  const fetchedAt = '2026-12-21T10:00:00.000Z';
  const document = {
    businessName: 'Fixture', industry: 'Test', location: 'Pune', generatedAt: fetchedAt,
    executiveSummary: 'There is a published survey.', insufficientEvidence: false,
    findings: [{ claim: passage, tag: 'FACT', sourceId: 'S1', sourceUrl }],
    evidenceSources: [{ sourceId: 'S1', sourceUrl, title: 'Survey', fetchedAt, passage }],
    evidenceSourceCount: 1, rejectedSourceCount: 0, droppedRecommendationsCount: 0,
    swot: { strengths: [], weaknesses: [], opportunities: [], threats: [] }, customQuestionAnswers: [], recommendations: [],
  };
  const controls = { authorRouteId: 'author', humanReviewRequired: true, signal: new AbortController().signal };
  assert.equal((await independentlyReview([], { ...document, evidenceSources: [] }, [], controls)).outcome, 'rejected');
  assert.equal((await independentlyReview([], document, [], controls)).outcome, 'human_review');
});
