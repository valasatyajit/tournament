import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePhone,
  formatPlayerName,
  validateSquadDetails,
  validateScreenshotFile,
  buildStoragePath,
  buildStorageCanonicalUrl,
  buildRegistrationPayload,
  generateRegistrationId,
  getDownloadFilename,
  buildWhatsAppPaymentUrl,
  ORGANIZER_WHATSAPP_NUMBER,
  MAX_SCREENSHOT_BYTES,
  ENTRY_FEE,
} from './registration-helpers.js';

test('normalizes Indian mobile numbers cleanly', () => {
  assert.equal(normalizePhone('9876543210'), '9876543210');
  assert.equal(normalizePhone('+91 98765-43210'), '9876543210');
  assert.equal(normalizePhone('09876543210'), '9876543210');
});

test('formats and validates player names cleanly', () => {
  assert.equal(formatPlayerName('  aarav   patel  '), 'Aarav Patel');
  assert.equal(formatPlayerName('Soul_Mortal7'), 'Soul_Mortal7');
  assert.equal(formatPlayerName('   '), '');
});

test('validates squad details with 4 formatted player names, 2 numbers, and squad name (no substitute)', () => {
  const res = validateSquadDetails({
    squadName: 'Alpha Lions',
    player1Name: '  aarav patel ',
    player1Number: '9876543210',
    player2Name: 'Rohan_OP',
    player2Number: '9123456789',
    player3Name: 'Kabir',
    player4Name: 'Vikram',
  });
  assert.equal(res.valid, true);
  assert.equal(res.data.squadName, 'Alpha Lions');
  assert.equal(res.data.player1Name, 'Aarav Patel');
  assert.equal(res.data.player2Name, 'Rohan_OP');
  assert.equal('substituteName' in res.data, false);

  const invalidNumberName = validateSquadDetails({
    squadName: 'Alpha Lions',
    player1Name: '12345',
    player1Number: '9876543210',
    player2Name: 'Rohan',
    player2Number: '9123456789',
    player3Name: 'Kabir',
    player4Name: 'Vikram',
  });
  assert.equal(invalidNumberName.valid, false);

  const missingP4 = validateSquadDetails({
    squadName: 'Alpha Lions',
    player1Name: 'Aarav',
    player1Number: '9876543210',
    player2Name: 'Rohan',
    player2Number: '9123456789',
    player3Name: 'Kabir',
    player4Name: 'A',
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

test('builds direct Firestore registration payload without screenshot or substitute fields', () => {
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
    },
    createdAtValue: 'SERVER_TIMESTAMP',
  });

  assert.equal(result.ok, true);
  assert.equal(result.payload.registrationId, regId);
  assert.equal(result.payload.userName, 'Aarav');
  assert.equal(result.payload.mobileNumber, '9876543210');
  assert.equal('screenshotUrl' in result.payload, false);
  assert.equal('storagePath' in result.payload, false);
  assert.equal('substituteName' in result.payload, false);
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

test('builds WhatsApp payment URL with squad details, entry fee price, registration ID, and scanner URL', () => {
  const url = buildWhatsAppPaymentUrl(
    {
      squadName: 'Alpha Lions',
      player1Name: 'Aarav Patel',
      player1Number: '9876543210',
      player2Name: 'Rohan_OP',
      player2Number: '9123456789',
      player3Name: 'Kabir Joshi',
      player4Name: 'Dev Mehta',
    },
    { registrationId: 'reg_1700000000_wa1', origin: 'https://example.com' }
  );
  assert.ok(url.startsWith(`https://wa.me/${ORGANIZER_WHATSAPP_NUMBER}?text=`));
  const decoded = decodeURIComponent(url.split('?text=')[1]);
  assert.match(decoded, /Registration ID: reg_1700000000_wa1/);
  assert.match(decoded, /Squad Name: Alpha Lions/);
  assert.match(decoded, /Entry Fee \(Price\): ₹1,000/);
  assert.match(decoded, /Prize Pool: ₹30,000/);
  assert.match(decoded, /Aarav Patel \(IGL: 9876543210\)/);
  assert.match(decoded, /Dev Mehta/);
  assert.match(decoded, /https:\/\/example\.com\/assets\/aistudio\/Lion-eSports-UPI_c9756e6c\.png/);
});
