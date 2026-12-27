import assert from 'node:assert/strict';
import { test } from 'node:test';
import { businessInput, researchInput } from '../src/core/contracts.js';
import { buildBusinessPlaybook } from '../src/services/report/business-playbook.js';
import { renderReportHtml } from '../src/services/report/renderHtml.js';
import { PLAYBOOK_SECTIONS, validateReportCompleteness, validateReportJson, type ReportJson } from '../src/services/report/types.js';
import { collectBusinessResources } from '../src/research/business-resources.js';

test('writes a sourced sector playbook and launch roadmap without custom questions', () => {
  const profile = businessInput.parse({ name: 'Case', industry: 'Footwear', location: 'Hyderabad, India', stage: 'Idea', audience: 'Local shoppers', objectives: 'Affordable vegan footwear' });
  const brief = researchInput.parse({ businessId: '3e7d4050-4e1d-4924-ac30-a10ecdff53e5', objective: 'Enter the market', scope: { geography: 'Hyderabad' } });
  assert.deepEqual(brief.questions, []);
  const product = { sourceId: 'S1', title: 'Verified publisher page · Product', sourceUrl: 'https://publisher.example/products/flats',
    fetchedAt: '2026-12-21T09:00:00Z', passage: 'The publisher lists the footwear online.' };
  const resource = { sourceId: 'S2', title: 'Verified resource · FDDI Hyderabad campus', sourceUrl: 'https://fddiindia.com/campus-hyderabad',
    fetchedAt: product.fetchedAt, passage: 'The campus lists footwear design programmes and an enquiry page.',
    contact: { organisation: 'FDDI Hyderabad', role: 'Design and training', location: 'Hyderabad', channel: 'Publisher enquiry page',
      ask: 'Ask about prototyping support.' } };
  const result = buildBusinessPlaybook(profile, brief, [product, resource], []);
  assert.deepEqual(result.sections.map(section => section.id), PLAYBOOK_SECTIONS);
  assert.match(result.sections.find(section => section.id === 'sourcing')!.points[0], /outsole.*adhesive/);
  assert.deepEqual(result.sections.find(section => section.id === 'sourcing')!.sourceIds, ['S2']);
  const providerOnly = buildBusinessPlaybook(profile, brief, [resource], []).sections.find(section => section.id === 'coverage');
  assert.equal(providerOnly?.status, 'partial');
  assert.deepEqual(providerOnly?.sourceIds, ['S2']);
  assert.equal(result.sections.find(section => section.id === 'customers')!.status, 'insufficient');
  assert.match(result.roadmap[5].gate, /paying customer/);
  const report: ReportJson = {
    businessName: profile.name, industry: profile.industry, location: profile.location, generatedAt: product.fetchedAt,
    executiveSummary: product.passage, insufficientEvidence: false, findings: [{ claim: product.passage, tag: 'FACT', sourceUrl: product.sourceUrl, sourceId: 'S1' }],
    evidenceSources: [product, resource], evidenceSourceCount: 2, rejectedSourceCount: 0, droppedRecommendationsCount: 0,
    customQuestionAnswers: [], swot: { strengths: [], weaknesses: [], opportunities: [], threats: [] }, recommendations: [], businessPlaybook: result,
  };
  assert.equal(validateReportJson(report).ok, true);
  assert.deepEqual(validateReportCompleteness(report, []), {});
  assert.match(renderReportHtml(report), /Roadmap from idea to first sales[\s\S]*Stage 5/);
  assert.match(renderReportHtml(report), /Who to contact[\s\S]*FDDI Hyderabad[\s\S]*Ask about prototyping support/);
  result.sections.find(section => section.id === 'sourcing')!.sourceIds.push('S99');
  assert.ok(validateReportCompleteness(report, [])['businessPlaybook.sourcing']);
  result.roadmap.pop();
  assert.equal(validateReportJson(report).ok, false);
});

test('verifies only applicable resource pages and drops a mismatched response', async () => {
  const calls: string[] = [];
  const fetcher: typeof fetch = async url => {
    calls.push(String(url));
    return new Response(String(url).includes('fddiindia.com') ? '<h1>Footwear Design in Hyderabad</h1>' : '<h1>Unknown page</h1>');
  };
  const signal = new AbortController().signal;
  assert.deepEqual(await collectBusinessResources('Berlin', 'Footwear', signal, fetcher), []);
  assert.equal(calls.length, 0);
  const resources = await collectBusinessResources('Hyderabad', 'Footwear', signal, fetcher);
  assert.equal(calls.length, 10);
  assert.deepEqual(resources.map(source => source.title), ['Verified resource · FDDI Hyderabad campus']);
});
