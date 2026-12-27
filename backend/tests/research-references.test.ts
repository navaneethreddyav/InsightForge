import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { researchInput } from '../src/core/contracts.js';

test('market research accepts bounded public excerpts as request-scoped inputs', () => {
  const reference = {
    title: 'Published competitor plan',
    sourceUrl: 'https://example.test/meal-plans',
    passage: 'The listed price is ₹3,500 for 20 lunches.',
  };
  const payload = { businessId: randomUUID(), objective: 'Compare local plans', scope: { geography: 'Hyderabad' } };
  assert.equal(researchInput.parse(payload).scope.references, undefined);
  assert.deepEqual(researchInput.parse({ ...payload, scope: { ...payload.scope, references: [reference] } }).scope.references, [reference]);
  for (const references of [
    Array.from({ length: 5 }, () => reference),
    [{ ...reference, sourceUrl: 'file:///tmp/price' }],
    [{ ...reference, sourceUrl: 'https://user:pass@example.test/plan' }],
    [{ ...reference, passage: 'too short' }],
  ]) {
    assert.equal(researchInput.safeParse({ ...payload, scope: { ...payload.scope, references } }).success, false);
  }
});
