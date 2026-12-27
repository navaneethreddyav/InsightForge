import assert from 'node:assert/strict';
import { test } from 'node:test';
import { researchAnswer } from '../src/services/report/question-answers.js';
import type { ReportEvidenceSource } from '../src/services/report/types.js';

const base = (id: string) => ({ sourceId: id, sourceUrl: 'https://example.com/' + id, title: 'Verified publisher page',
  fetchedAt: '2026-12-27T08:00:00Z', passage: 'A public evidence passage supporting this report.' });
const contacts: ReportEvidenceSource[] = [
  { ...base('S1'), contact: { organisation: 'Staffing Firm', role: 'Temporary staffing', location: 'Hyderabad', channel: 'Employer enquiries', ask: 'Ask for shifts, fees and replacements.' } },
  { ...base('S2'), contact: { organisation: 'Footwear Factory', role: 'Footwear OEM and private label', location: 'India', channel: 'Contract manufacturing enquiry', ask: 'Ask for samples and minimum order size.' } },
  { ...base('S3'), contact: { organisation: 'Development Company', role: 'Custom software development', location: 'Hyderabad', channel: 'Technology enquiries', ask: 'Ask about estimates and code ownership.' } },
];
const prices: ReportEvidenceSource[] = [
  { ...base('S4'), market: { kind: 'product', brand: 'Alpha', product: 'Vegan Flats', amount: 1299, from: false } },
  { ...base('S5'), market: { kind: 'product', brand: 'Beta', product: 'Vegan Sandals', amount: 1799, from: false } },
];

test('matches manufacturing, software, and staffing contacts to the actual request', () => {
  const manufacturing = researchAnswer('Who can I contact for small-batch footwear manufacturing?', 'Q1', contacts)!;
  assert.match(manufacturing.answer, /Footwear Factory/);
  assert.doesNotMatch(manufacturing.answer, /Staffing Firm/);
  assert.deepEqual(manufacturing.evidence?.map(item => item.sourceId), ['S2']);
  assert.deepEqual(researchAnswer('Who can build an e-commerce website?', 'Q2', contacts)?.evidence?.map(item => item.sourceId), ['S3']);
  assert.deepEqual(researchAnswer('Who can I contact for temporary staffing?', 'Q3', contacts)?.evidence?.map(item => item.sourceId), ['S1']);
});

test('synthesizes quoted online prices and keeps demand as an explicit evidence gap', () => {
  const comparison = researchAnswer('How much do Alpha and Beta list their footwear for online?', 'Q1', prices)!;
  assert.match(comparison.answer, /Alpha.*₹1,299.*Beta.*₹1,799/);
  assert.equal(comparison.evidence?.length, 2);
  const demand = researchAnswer('Will Hyderabad customers buy these?', 'Q2', prices)!;
  assert.equal(demand.basis, 'INSUFFICIENT_EVIDENCE');
  assert.match(demand.nextStep!, /paid orders/);
});

test('a prototyping contact leaves an all-in cost question open and suggests like-for-like quotes', () => {
  const prototypeContact = { ...base('S6'), contact: { organisation: 'Prototype Workshop', role: 'Hardware prototyping',
    location: 'Hyderabad', channel: 'Workshop enquiries', ask: 'Share drawings and tolerances.' } };
  const answer = researchAnswer('What is the average all-in cost of a prototype in Hyderabad?', 'Q1', [prototypeContact]);
  assert.equal(answer?.basis, 'INSUFFICIENT_EVIDENCE');
  assert.match(answer?.nextStep ?? '', /dated quotes.*same specifications/);
  assert.equal(answer?.evidence, undefined);
});

test('answers agent examples with question-matched evidence and entry with clearly labelled guidance', () => {
  const source = { ...base('S1'), questionIds: ['Q2'], passage: 'The agent can generate campaign briefs and automate content workflows.' };
  const examples = researchAnswer('What AI agents are there?', 'Q2', [source, { ...source, sourceId: 'S2', questionIds: ['Q1'] }]);
  assert.deepEqual(examples?.evidence?.map(item => item.sourceId), ['S1']);
  const entry = researchAnswer('How can I get into this industry?', 'Q3', [], 'Creating AI agents');
  assert.equal(entry?.basis, 'SUGGESTED_ACTION');
  assert.match(entry?.answer ?? '', /human approval.*paid pilot/);
});
