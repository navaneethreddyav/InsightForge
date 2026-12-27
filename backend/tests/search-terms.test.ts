import assert from 'node:assert/strict';
import { test } from 'node:test';
import { suggestPublicSearch, suggestQuestionSearches } from '../../frontend/src/api/searchTerms.js';

const footwear = { objectives: 'Making affortable vegan footware', industry: 'Market research', location: 'Hyderabad, Telangana, India' };

test('question search looks for existing products and leaves entry advice to the report', () => {
  assert.deepEqual(suggestQuestionSearches(['What AI agents are there?', 'How can I get into this industry?'], 'Hyderabad', 'AI agents Hyderabad'), [
    { questionId: 'Q1', query: 'AI agent products official documentation prebuilt business workflow agents' },
  ]);
});

test('a generic competitor pricing brief derives staffing searches from the selected profile', () => {
  const profile = { objectives: 'Manpower business', industry: 'Service Industry', location: 'Hyderabad' };
  const suggested = suggestPublicSearch('To know about existing business plans and their pricings.', 'Hyderabad', profile);
  assert.equal(suggested.fromProfile, true);
  assert.match(suggested.primary, /staffing agencies Hyderabad.*services/);
  assert.match(suggested.secondary, /Hyderabad.*prices fees/);
  assert.equal(suggestPublicSearch('Compare hospital staffing with my idea', 'Hyderabad', profile).fromProfile, false);
});

test('a comparison to my idea uses the business topic and city for both menu searches', () => {
  const profile = { objectives: 'Making healthy food bowls with touch of ayurveda', industry: 'Food', location: 'Hyderabad' };
  const searches = suggestPublicSearch('To know about the existing businesses and weak point and my idea vs exising ideas.', 'Hyderabad', profile);
  assert.equal(searches.fromProfile, true);
  assert.match(searches.primary, /healthy food bowls Hyderabad.*menu prices/);
  assert.match(searches.secondary, /protein bowls.*Hyderabad.*menu/);
});

test('a vague objective uses the business topic for local and broader public searches', () => {
  const suggestion = suggestPublicSearch('To know about it.', 'Hyderabad', footwear);
  assert.deepEqual(suggestion, {
    fromProfile: true,
    primary: 'affordable vegan footwear Hyderabad stores and product listings',
    secondary: 'affordable vegan footwear India brands product catalogue online shop',
  });
});

test('a specific objective does not append the profile objective', () => {
  assert.deepEqual(suggestPublicSearch('Compare cork sandals', 'Hyderabad', footwear), {
    fromProfile: false, primary: 'Compare cork sandals Hyderabad', secondary: '',
  });
});

test('a typo in an opportunity brief still uses the software profile in the requested city', () => {
  const profile = { objectives: 'Appointment booking software', industry: 'Software', location: 'Manchester, UK' };
  assert.deepEqual(suggestPublicSearch('Toi seach for a opportunity in this field', 'Hyderabad', profile), {
    fromProfile: true, primary: 'Appointment booking software Hyderabad market and competitors', secondary: '',
  });
});
