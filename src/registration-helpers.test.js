import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePhone,
  validateSquadDetails,
  validateScreenshotFile,
  buildStoragePath,
  buildStorageCanonicalUrl,
  buildRegistrationPayload,
  generateRegistrationId,
  getDownloadFilename,
  MAX_SCREENSHOT_BYTES,
  ENTRY_FEE,
} from './registration-helpers.js';

test('normalizes Indian mobile numbers cleanly', () => {
  assert.equal(normalizePhone('9876543210'), '9876543210');
  assert.equal(normalizePhone('+91 98765-43210'), '9876543210');
  assert.equal(normalizePhone('09876543210'), '9876543210');
});

test('validates squad details with 4 player names, 2 numbers, and squad name', () => {
  const res = validateSquadDetails({
    squadName: 'Alpha Lions',
    player1Name: 'Aarav',
    player1Number: '9876543210',
    player2Name: 'Rohan',
    player2Number: '9123456789',
    player3Name: 'Kabir',
    player4Name: 'Vikram',
    substituteName: '',
  });
  assert.equal(res.valid, true);
  assert.equal(res.data.squadName, 'Alpha Lions');
  assert.equal(res.data.player4Name, 'Vikram');

  const missingP4 = validateSquadDetails({
    squadName: 'Alpha Lions',
    player1Name: 'Aarav',
    player1Number: '9876543210',
    player2Name: 'Rohan',
    player2Number: '9123456789',
    player3Name: 'Kabir',
    player4Name: '   ',
  });
  assert.equal(missingP4.valid, false);
});

test('validates screenshot file type and max 5MB size', () => {
  assert.equal(
    validateScreenshotFile({ name: 'pay.png', type: 'image/png', size: 120_000 }).valid,
    true
  );
  assert.equal(
    validateScreenshotFile({ name: 'doc.pdf', type: 'application/pdf', size: 10_000 }).valid,
    false
  );
  assert.equal(
    validateScreenshotFile({ name: 'huge.jpg', type: 'image/jpeg', size: MAX_SCREENSHOT_BYTES + 1 }).valid,
    false
  );
  assert.equal(
    validateScreenshotFile({ name: 'empty.jpg', type: 'image/jpeg', size: 0 }).valid,
    false
  );
});

test('builds deterministic Firebase Storage path and canonical URL', () => {
  const storagePath = buildStoragePath('reg_1700000000_abc', 'receipt.PNG', 'image/png');
  assert.equal(storagePath, 'payment-screenshots/reg_1700000000_abc/screenshot.png');

  const url = buildStorageCanonicalUrl('main-inn-p4flp.firebasestorage.app', storagePath);
  assert.equal(
    url,
    'https://firebasestorage.googleapis.com/v0/b/main-inn-p4flp.firebasestorage.app/o/payment-screenshots%2Freg_1700000000_abc%2Fscreenshot.png?alt=media'
  );
});

test('builds unified Firestore registration payload with Storage fields and user metadata', () => {
  const regId = 'reg_1700000000_abc123';
  const storagePath = buildStoragePath(regId, 'pay.webp', 'image/webp');
  const screenshotUrl = buildStorageCanonicalUrl('main-inn-p4flp.firebasestorage.app', storagePath);

  const result = buildRegistrationPayload({
    registrationId: regId,
    squadInput: {
      squadName: 'Alpha Lions',
      player1Name: 'Aarav',
      player1Number: '9876543210',
      player2Name: 'Rohan',
      player2Number: '9123456789',
      player3Name: 'Kabir',
      player4Name: 'Vikram',
      substituteName: 'Dev',
    },
    screenshotUrl,
    storagePath,
    createdAtValue: 'SERVER_TIMESTAMP',
  });

  assert.equal(result.ok, true);
  assert.equal(result.payload.registrationId, regId);
  assert.equal(result.payload.userName, 'Aarav');
  assert.equal(result.payload.mobileNumber, '9876543210');
  assert.equal(result.payload.screenshotUrl, screenshotUrl);
  assert.equal(result.payload.storagePath, storagePath);
  assert.equal(result.payload.entryFee, ENTRY_FEE);
  assert.equal(result.payload.status, 'submitted');
});

test('builds direct Firestore registration payload without screenshot fields', () => {
  const regId = 'reg_1700000000_xyz789';
  const result = buildRegistrationPayload({
    registrationId: regId,
    squadInput: {
      squadName: 'Apex Lions',
      player1Name: 'Aarav',
      player1Number: '9876543210',
      player2Name: 'Rohan',
      player2Number: '9123456789',
      player3Name: 'Kabir',
      player4Name: 'Vikram',
      substituteName: '',
    },
    createdAtValue: 'SERVER_TIMESTAMP',
  });

  assert.equal(result.ok, true);
  assert.equal(result.payload.registrationId, regId);
  assert.equal(result.payload.userName, 'Aarav');
  assert.equal(result.payload.mobileNumber, '9876543210');
  assert.equal('screenshotUrl' in result.payload, false);
  assert.equal('storagePath' in result.payload, false);
  assert.equal(result.payload.entryFee, ENTRY_FEE);
  assert.equal(result.payload.status, 'submitted');
});

test('generates valid registration IDs and safe download filenames', () => {
  const id = generateRegistrationId(1700000000000, 'abc123');
  assert.equal(id, 'reg_1700000000000_abc123');
  assert.match(id, /^[a-zA-Z0-9_-]+$/);

  assert.equal(
    getDownloadFilename(id, 'payment-screenshots/reg_1700000000000_abc123/screenshot.webp', 'Alpha Lions!'),
    'Alpha-Lions-reg_1700000000000_abc123.webp'
  );
});
