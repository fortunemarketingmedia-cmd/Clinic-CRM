import assert from 'node:assert/strict';
import test from 'node:test';
import { clientProfileSchema, emptyClientProfile, newClientProfileSchema } from '../shared/client-profile.js';
import { profileMedicalFields } from '../services/client-profile.service.js';

const profile = { ...emptyClientProfile, fullName: 'Test Patient', mobile: '9876501234' };

test('intake requires a declaration and signature while an existing profile can be updated without replacing its signature', () => {
  assert.equal(newClientProfileSchema.safeParse(profile).success, false);
  assert.equal(clientProfileSchema.safeParse(profile).success, true);
  assert.equal(clientProfileSchema.safeParse({ ...profile, signature: 'data:image/png;base64,YQ==' }).success, false);
});

test('unanswered medical fields do not invent negative answers and inapplicable questions are excluded', () => {
  const saved = profileMedicalFields({ ...profile, sex: 'MALE', pregnancy: 'No', menstrualHistory: 'Regular' });
  assert.equal(saved.allergyToDrugs, '');
  assert.equal(saved.pregnancyStatus, undefined);
  assert.equal(saved.menstrualHistory, undefined);
  const explicit = profileMedicalFields({ ...profile, sex: 'FEMALE', drugAllergy: 'No', pregnancy: 'No' });
  assert.equal(explicit.allergyToDrugs, 'No');
  assert.equal(explicit.pregnancyStatus, 'No');
});
