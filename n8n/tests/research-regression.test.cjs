const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const [workflow] = JSON.parse(readFileSync(path.join(__dirname, '../workflows/insightforge-pipeline.json'), 'utf8'));
const nodes = new Map(workflow.nodes.map(node => [node.name, node]));
const sectors = ["office", "student", "senior", "fitness", "hospital", "school", "factory", "retail", "commuter", "tourism"];
const questions = sectors.map(sector => ({
  question: `What is the ${sector} meal subscription demand?`,
  answer: 'Confidential owner input',
}));
const job = { businessName: 'Fixture', industry: 'meal subscriptions', location: 'Hyderabad', customQuestions: questions };
const wrap = values => values.map(json => ({ json }));

function run(name, values, upstream = {}, linked = {}) {
  const code = nodes.get(name).parameters.jsCode;
  const input = wrap(values);
  const execute = new Function('$input', '$items', '$json', '$', code);
  return execute(
    { all: () => input, first: () => input[0] },
    node => wrap(upstream[node] ?? []),
    values[0],
    node => ({ itemMatching: index => ({ json: linked[node][index] }) }),
  ).map(item => item.json);
}

test('every question receives search budget while owner context stays out of the query', () => {
  const [plan] = run('Resolve Planner Result', [{ ok: false }], {
    'Build Planner Prompt': [{ job, config: {}, fallbackQueries: ['meal subscription adoption'] }],
  });
  assert.deepEqual(plan.searchRequests.flatMap(item => item.questionIds), questions.map((_, index) => `Q${index + 1}`));
  assert.equal(plan.searchRequests.length, 11);
  assert.ok(plan.searchRequests.every(item => !item.query.includes('Confidential')));
});

test('identical questions share a query but retain distinct identities', () => {
  const [plan] = run('Resolve Planner Result', [{ ok: true, data: { queries: [] } }], {
    'Build Planner Prompt': [{ job: { ...job, customQuestions: [questions[0], questions[0]] }, fallbackQueries: [] }],
  });
  assert.deepEqual(plan.searchRequests.map(item => item.questionIds), [['Q1', 'Q2']]);
});

test('search provenance survives discovery; bad encodings and challenge pages cannot poison the batch', () => {
  const query = 'meal subscription Hyderabad';
  const request = { query, questionIds: ['Q1'] };
  const providers = [
    { ...request, searchProvider: 'ddg', data: '<form id="challenge-form"></form>' },
    { ...request, searchProvider: 'ddg', data: '<a class="result__a" href="?uddg=%E0">Meal subscription</a>'
      + '<a class="result__a" href="https://example.test/report#section">Meal subscription</a>' },
    { ...request, searchProvider: 'wikipedia', data: JSON.stringify({ query: { search: [{ title: 'Hyderabad Cricket' }] } }) },
    { ...request, searchProvider: 'googlenews', data: '<rss><item><title>Meal subscription</title></item></rss>' },
  ];
  const [result] = run('Parse DDG Results & Merge Targets', providers, {
    'Resolve Planner Result': [{ job, searchRequests: [request] }],
  });
  assert.deepEqual(result.health, { ddg: 1, wikipedia: 1, googlenews: 1 });
  assert.equal(result.newsLinks, 1);
  assert.equal(result.wikipediaRejectedForRelevance, 1);
  assert.deepEqual(result.fetchTargets.map(item => [item.url, item.questionIds]), [['https://example.test/report', ['Q1']]]);
});

test('an HTTP 429 preserves the attempted question search without treating its body as results', () => {
  const request = { query: 'meal subscription Hyderabad', questionIds: ['Q1'] };
  const [result] = run('Tag Wikipedia Result', [{
    statusCode: 429, body: '{"query":{"search":[{"title":"Meal subscription"}]}}',
  }], {}, { 'Build DDG Query Items': [request] });
  assert.deepEqual(result, { ...request, searchProvider: 'wikipedia', statusCode: 429, data: undefined, error: true });
  for (const provider of ['Wikipedia Search', 'Google News Search', 'DDG Search']) {
    assert.equal(nodes.get(provider).onError, 'continueRegularOutput');
    assert.equal(nodes.get(provider).parameters.options.response.response.neverError, true);
  }
});

test('extracts page content with its original source and rejects empty, blocked or redirected responses', () => {
  const passage = 'The referenced business survey contains findings on subscription demand in urban markets.';
  const targets = Array.from({length: 4}, (_, index) => ({
    url: `https://example.test/survey/${index}`, sourceType: 'discovered', questionIds: ['Q1'], queries: ['meal subscription'],
  }));
  const [good, empty, blocked, redirect] = run('Extract Result', [
    { data: `<title>Survey</title><nav>ignore navigation</nav><main><p>${passage}</p></main>` },
    { data: '<html></html>' },
    { data: `<title>Access denied</title><main>${passage}</main>` },
    { statusCode: 302, data: passage },
  ], {}, { 'Allow Fetch?': targets });
  assert.equal(good.text, passage);
  assert.equal(good.sourceUrl, targets[0].url);
  assert.deepEqual(good.questionIds, ['Q1']);
  assert.deepEqual([empty, blocked, redirect].map(item => item.ok), [false, false, false]);
});

test('deduplicated page text preserves the union of question and query provenance', () => {
  const text = 'A real passage about public demand.';
  const [result] = run('Aggregate Evidence', [
    { ok: true, text, sourceUrl: 'https://example.test/a', questionIds: ['Q1'], queries: ['first'] },
    { ok: true, text, sourceUrl: 'https://example.test/b', questionIds: ['Q2'], queries: ['second'] },
    { discoveryOnly: true },
  ], { 'Parse DDG Results & Merge Targets': [{ job }] });
  assert.equal(result.evidenceSources.length, 1);
  assert.deepEqual(result.evidenceSources[0].questionIds, ['Q1', 'Q2']);
  assert.deepEqual(result.evidenceSources[0].queries, ['first', 'second']);
  assert.equal(result.rejectedSources.length, 0);
});

test('link or ID alone cannot substantiate a generated finding', () => {
  const evidenceSources = [{ sourceId: 'S1', sourceUrl: 'https://example.test/report',
    text: 'The study interviewed 150 business owners in 2025.' }];
  const [result] = run('Resolve Synthesizer Result', [{ ok: true, data: { findings: [
    { sourceId: 'S1', passage: 'The study interviewed 150 business owners in 2025.' },
    { sourceId: 'S1', passage: 'The study proved that demand increased by 70%.' },
    { sourceId: 'S2', passage: 'The study interviewed 150 business owners in 2025.' },
  ] } }], { 'Build Synthesizer Prompt': [{ evidenceSources, synthesisSourceIds: ['S1'] }] });
  assert.deepEqual(result.synthResult.data.findings.map(item => item.sourceId), ['S1']);
});

test('out-of-order, duplicate, cross-question and fabricated answers retain all ten dispositions', () => {
  const text = 'Meal subscription demand reached 150 participating businesses.';
  const questionPlans = questions.map((question, index) => ({
    questionId: `Q${index + 1}`, question: question.question, sourceIds: index < 3 ? ['S1'] : [],
    query: `meal subscription ${index + 1}`, providerCount: 3,
  }));
  const context = { questionPlans, evidenceSources: [{ sourceId: 'S1', text }] };
  const [result] = run('Resolve QA Result', [{ ok: true, data: { answers: [
    { questionId: 'Q4', sourceId: 'S1', passage: text },
    { questionId: 'Q2', sourceId: 'S1', passage: text },
    { questionId: 'Q1', sourceId: 'S1', passage: text },
    { questionId: 'Q1', sourceId: 'S1', passage: text },
    { questionId: 'Q3', sourceId: 'S1', passage: 'An invented claim about 30 percent growth.' },
  ] } }], { 'Build Question Answers Prompt': [context] });
  assert.equal(result.customQuestionAnswers.length, 10);
  assert.deepEqual(result.customQuestionAnswers.map(item => item.question), questions.map(item => item.question));
  assert.deepEqual(result.customQuestionAnswers.filter(item => item.basis === 'FACT').map(item => item.questionId), ['Q2']);
  assert.match(result.customQuestionAnswers[9].answer, /meal subscription 10.*No usable page text/);
  const [failure] = run('Resolve QA Result', [{ ok: false }], { 'Build Question Answers Prompt': [context] });
  assert.equal(failure.customQuestionAnswers.filter(item => item.basis === 'INSUFFICIENT_EVIDENCE').length, 10);
});

test('every graph edge resolves and the two question branches reach the same resolver', () => {
  for (const [name, connections] of Object.entries(workflow.connections)) {
    assert.ok(nodes.has(name));
    for (const edge of connections.main.flat()) assert.ok(nodes.has(edge.node), edge.node);
  }
  assert.equal(workflow.connections['Deterministic Empty QA Result'].main[0][0].node, 'Resolve QA Result');
  assert.equal(workflow.connections['Resolve QA Result'].main[0][0].node, 'Assemble Report JSON');
});
