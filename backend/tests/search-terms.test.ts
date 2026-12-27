import assert from 'node:assert/strict';
import { test } from 'node:test';
import { suggestPublicSearch } from '../../frontend/src/api/searchTerms.js';

const footwear = { objectives: 'Making affortable vegan footware', industry: 'Market research', location: 'Hyderabad, Telangana, India' };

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
