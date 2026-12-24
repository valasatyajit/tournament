import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeEmail,
  normalizeMobile,
  formatRegistrationNumber,
  validateRegistrationInput,
  findDuplicateRegistration,
  validateAppsScriptUrl,
  createMemoryRegistrationStore,
} from './registrations.js';
import {
  hashPassword,
  verifyPassword,
  verifyEnvPasscode,
  createSessionManager,
} from './auth.js';

test('normalizes emails and mobile numbers consistently', () => {
  assert.equal(normalizeEmail('  User@Example.COM '), 'user@example.com');
  assert.equal(normalizeMobile('+91 98765-43210'), '9876543210');
  assert.equal(normalizeMobile('09876543210'), '9876543210');
});

test('formats sequential registration numbers', () => {
  assert.equal(formatRegistrationNumber(1), 'LEC-2027-0001');
  assert.equal(formatRegistrationNumber(42), 'LEC-2027-0042');
});

test('validates registration fields and rejects invalid inputs', () => {
  const ok = validateRegistrationInput({
    fullName: 'Aarav Sharma',
    email: 'aarav@example.com',
    mobileNumber: '9876543210',
  });
  assert.equal(ok.valid, true);
  assert.deepEqual(ok.data, {
    fullName: 'Aarav Sharma',
    email: 'aarav@example.com',
    mobileNumber: '9876543210',
  });

  assert.equal(
    validateRegistrationInput({ fullName: 'A', email: 'aarav@example.com', mobileNumber: '9876543210' }).valid,
    false
  );
  assert.equal(
    validateRegistrationInput({ fullName: 'Aarav', email: 'bad-email', mobileNumber: '9876543210' }).valid,
    false
  );
  assert.equal(
    validateRegistrationInput({ fullName: 'Aarav', email: 'aarav@example.com', mobileNumber: '1234567890' }).valid,
    false
  );
});

test('memory store prevents duplicate email or mobile registrations and lists only admin view fields', () => {
  const store = createMemoryRegistrationStore();
  const first = store.register({
    fullName: 'Rohan Verma',
    email: 'Rohan@Example.com',
    mobileNumber: '9876543210',
  });
  assert.equal(first.ok, true);
  assert.equal(first.registration.registrationNumber, 'LEC-2027-0001');

  const dupEmail = store.register({
    fullName: 'Other Name',
    email: 'rohan@example.com',
    mobileNumber: '9123456789',
  });
  assert.equal(dupEmail.ok, false);
  assert.equal(dupEmail.status, 409);

  const dupMobile = store.register({
    fullName: 'Other Name',
    email: 'other@example.com',
    mobileNumber: '+91 9876543210',
  });
  assert.equal(dupMobile.ok, false);
  assert.equal(dupMobile.status, 409);

  const adminList = store.listForAdmin();
  assert.equal(adminList.length, 1);
  assert.equal(adminList[0].fullName, 'Rohan Verma');
  assert.equal(adminList[0].mobileNumber, '9876543210');
  assert.equal('email' in adminList[0], false);
  assert.equal('password' in adminList[0], false);
});

test('findDuplicateRegistration matches case-insensitive email or normalized mobile', () => {
  const existing = [{ email: 'test@example.com', mobileNumber: '9876543210' }];
  assert.ok(findDuplicateRegistration(existing, { email: 'TEST@example.com', mobileNumber: '9111111111' }));
  assert.ok(findDuplicateRegistration(existing, { email: 'new@example.com', mobileNumber: '09876543210' }));
  assert.equal(findDuplicateRegistration(existing, { email: 'new@example.com', mobileNumber: '9111111111' }), null);
});

test('validates Google Apps Script URLs against SSRF', () => {
  assert.equal(
    validateAppsScriptUrl('https://script.google.com/macros/s/abc123/exec').valid,
    true
  );
  assert.equal(validateAppsScriptUrl('http://script.google.com/macros/s/abc/exec').valid, false);
  assert.equal(validateAppsScriptUrl('http://127.0.0.1:3000/exec').valid, false);
  assert.equal(validateAppsScriptUrl('https://evil.example.com/exec').valid, false);
});

test('password hashing, passcode check, and session tokens work securely', () => {
  const hash = hashPassword('StrongPass123');
  assert.equal(verifyPassword('StrongPass123', hash), true);
  assert.equal(verifyPassword('WrongPass123', hash), false);

  assert.equal(verifyEnvPasscode('secret-123', 'secret-123'), true);
  assert.equal(verifyEnvPasscode('wrong', 'secret-123'), false);

  const sessions = createSessionManager('a-very-long-test-secret-key');
  const token = sessions.issueToken(60_000);
  assert.equal(sessions.verifyToken(token).valid, true);
  assert.equal(sessions.verifyToken(token + 'x').valid, false);

  sessions.revokeToken(token);
  assert.equal(sessions.verifyToken(token).valid, false);
});
