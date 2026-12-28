import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderReportHtml } from '../src/services/report/renderHtml.js';
import { validateReportCompleteness, validateReportJson, type ReportJson } from '../src/services/report/types.js';

const passage = 'The cited survey covers only the Hyderabad pilot market.';
const submitted = Array.from({ length: 10 }, (_, index) => ({ question: `Custom question ${index + 1}?` }));

function reportFixture(): ReportJson {
  const sourceUrl = 'https://example.test/market';
  return {
    businessName: 'Fixture', industry: 'Meals', location: 'Hyderabad', generatedAt: '2026-12-21T09:00:00.000Z',
    executiveSummary: 'Synthetic report fixture', insufficientEvidence: false,
    findings: [{ claim: passage, tag: 'FACT', sourceId: 'S1', sourceUrl }],
    evidenceSources: [{ sourceId: 'S1', sourceUrl, title: 'Public source', fetchedAt: '2026-12-21T09:00:00.000Z', passage }],
    evidenceSourceCount: 1, rejectedSourceCount: 0, droppedRecommendationsCount: 0,
    recommendations: [], swot: { strengths: [], weaknesses: [], threats: [], opportunities: [] },
    customQuestionAnswers: submitted.map(({ question }, index) => ({
      question, questionId: `Q${index + 1}`, answer: index === 0 ? passage : 'The targeted search found no usable evidence.',
      basis: index === 0 ? 'FACT' : 'INSUFFICIENT_EVIDENCE', sourceId: index === 0 ? 'S1' : undefined,
    })),
  };
}

test('validates ten dispositions and renders a traversable source list', () => {
  const report = reportFixture();
  assert.equal(validateReportJson(report).ok, true);
  assert.deepEqual(validateReportCompleteness(report, submitted), {});
  const html = renderReportHtml(report);
  assert.equal((html.match(/class="qa-item"/g) ?? []).length, 10);
  assert.match(html, /Q10\. Custom question 10\?/);
  assert.match(html, /href="#source-S1"/);
  assert.match(html, /id="source-S1"/);
  assert.match(html, /https:\/\/example\.test\/market/);
});

test('blocks a swapped or missing question even if the text of the other answers is valid', () => {
  const report = reportFixture();
  report.customQuestionAnswers.reverse();
  assert.ok(validateReportCompleteness(report, submitted)['customQuestionAnswers[0]']);
  report.customQuestionAnswers.pop();
  assert.ok(validateReportCompleteness(report, submitted).customQuestionAnswers);
});

test('rejects a factual claim or answer that points to a real URL but lacks matching text', () => {
  const report = reportFixture();
  report.findings[0].claim = 'The market will double within six months.';
  report.customQuestionAnswers[0].answer = 'The available data supports a 50% increase.';
  const errors = validateReportCompleteness(report, submitted);
  assert.ok(errors['findings[0]']);
  assert.ok(errors['customQuestionAnswers[0]']);
});

test('checks that a proposed action refers to a sourced finding', () => {
  const report = reportFixture();
  const recommendation = {
    observation: passage, evidence: 'Unknown evidence', interpretation: 'A pilot can check demand',
    action: 'Run a pilot', priority: 'Medium', expectedOutcome: 'Estimate interest', measurement: 'Track inquiries',
  };
  report.recommendations.push(recommendation);
  assert.ok(validateReportCompleteness(report, submitted)['recommendations[0]']);
  recommendation.evidence = `S1: ${passage}`;
  assert.deepEqual(validateReportCompleteness(report, submitted), {});
});

test('permits an explicit evidence-gap report and blocks a silently empty one', () => {
  const report = reportFixture();
  report.evidenceSources = [];
  report.evidenceSourceCount = 0;
  report.findings = [];
  report.customQuestionAnswers[0].basis = 'INSUFFICIENT_EVIDENCE';
  report.customQuestionAnswers[0].answer = 'No usable text was found by the targeted search.';
  delete report.customQuestionAnswers[0].sourceId;
  assert.ok(validateReportCompleteness(report, submitted).insufficientEvidence);
  report.insufficientEvidence = true;
  assert.ok(validateReportCompleteness(report, submitted).insufficientEvidence);
  report.evidenceGaps = [{ topic: 'Public evidence', nextStep: 'Find a dated market source.' }];
  report.businessPlaybook = { topic: 'Pilot', geography: 'Hyderabad', sections: [], roadmap: [
    { stage: 0, title: 'Define the idea', work: 'Write down the assumptions.', gate: 'Choose a buyer.' },
  ] };
  assert.deepEqual(validateReportCompleteness(report, submitted), {});
  assert.match(renderReportHtml(report), /No source passages were cited/);
});

test('pairs each advertised price with the same retailer’s local store evidence', () => {
  const report = reportFixture();
  const product = { sourceId: 'S1', sourceUrl: 'https://retailer.test/products/flats', title: 'Flats',
    fetchedAt: report.generatedAt, passage: 'Vegan Flats · Online advertised price ₹1,664',
    market: { kind: 'product' as const, brand: 'Retailer', product: 'Vegan Flats', amount: 1664, from: false } };
  const store = { sourceId: 'S2', sourceUrl: 'https://retailer.test/pages/store-locator', title: 'Hyderabad store',
    fetchedAt: report.generatedAt, passage: 'Find this retailer at Example Mall, Hyderabad 500081.', market: { kind: 'store' as const, city: 'Hyderabad' } };
  report.evidenceSources = [product, store];
  report.evidenceSourceCount = 2;
  report.findings = [product, store].map(source => ({ claim: source.passage, sourceId: source.sourceId, sourceUrl: source.sourceUrl, tag: 'FACT' }));
  report.customQuestionAnswers = [];
  report.competitorPrices = [{ brand: 'Retailer', product: 'Vegan Flats', amount: 1664, from: false, productSourceId: 'S1', storeSourceId: 'S2' }];
  assert.equal(validateReportJson(report).ok, true);
  assert.deepEqual(validateReportCompleteness(report, []), {});
  assert.match(renderReportHtml(report), /Competitor prices[\s\S]*₹1,664[\s\S]*href="#source-S2"/);
  report.competitorPrices[0].amount = 999;
  assert.ok(validateReportCompleteness(report, [])['competitorPrices[0]']);
  report.competitorPrices[0].amount = 1664;
  store.sourceUrl = 'https://unrelated.test/pages/store-locator';
  report.findings[1].sourceUrl = store.sourceUrl;
  assert.ok(validateReportCompleteness(report, [])['competitorPrices[0]']);
});
