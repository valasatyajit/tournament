import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePhone,
  normalizeDuplicateKey,
  formatPlayerName,
  validateSquadDetails,
  validateTransactionId,
  validateScreenshotFile,
  validateBase64ScreenshotPayload,
  buildSheetRegistrationPayload,
  validatePaymentConfigInput,
  generateRegistrationId,
  getDownloadFilename,
  buildWhatsAppPaymentUrl,
  ORGANIZER_WHATSAPP_NUMBER,
  MAX_SCREENSHOT_BYTES,
  ENTRY_FEE,
  INITIAL_PAYMENT_STATUS,
} from './registration-helpers.js';
import {
  validateAppsScriptUrl,
  createAdminSessionManager,
  createSheetsGateway,
} from './sheets-proxy.js';
import {
  API_CONFIG,
  fetchPublicPaymentConfig,
  submitSquadRegistration,
} from './sheets-api.js';
import worker from '../cloudflare-worker/worker.js';

const SAMPLE_SCREENSHOT_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('normalizes Indian mobile numbers and duplicate keys cleanly', () => {
  assert.equal(normalizePhone('9876543210'), '9876543210');
  assert.equal(normalizePhone('+91 98765-43210'), '9876543210');
  assert.equal(normalizePhone('09876543210'), '9876543210');
  assert.equal(normalizeDuplicateKey('  Alpha   Lions  '), 'alpha lions');
});

test('formats and validates squad details with Team Name, 4 Players, and 2 Mobile Numbers (no substitute or separate captain)', () => {
  const validSquad = validateSquadDetails({
    teamName: '  Alpha   Lions ',
    mobileNumber: '+91 9876543210',
    mobileNumber2: '9123456789',
    player1Name: 'aarav patel',
    player2Name: 'Rohan_OP',
    player3Name: 'kabir joshi',
    player4Name: 'Vikram',
  });
  assert.equal(validSquad.valid, true);
  assert.equal(validSquad.data.teamName, 'Alpha Lions');
  assert.equal(validSquad.data.captainName, 'Aarav Patel');
  assert.equal(validSquad.data.mobileNumber, '9876543210');
  assert.equal(validSquad.data.mobileNumber2, '9123456789');
  assert.equal(validSquad.data.player1Name, 'Aarav Patel');
  assert.equal(validSquad.data.player2Name, 'Rohan_OP');
  assert.equal(validSquad.data.player3Name, 'Kabir Joshi');
  assert.equal(validSquad.data.player4Name, 'Vikram');
  assert.equal('substituteName' in validSquad.data, false);

  const missingMobile2 = validateSquadDetails({
    teamName: 'Apex Squad',
    mobileNumber: '9123456789',
    mobileNumber2: '12345',
    player1Name: 'Aarav',
    player2Name: 'Rohan',
    player3Name: 'Kabir',
    player4Name: 'Vikram',
  });
  assert.equal(missingMobile2.valid, false);

  const symbolAndNumberSquad = validateSquadDetails({
    teamName: '★99_LIONS|OP★',
    mobileNumber: '9876543210',
    mobileNumber2: '9123456789',
    player1Name: '4AM_Jonny',
    player2Name: '★OP|Rohan★',
    player3Name: '么God#99',
    player4Name: '[IND]777',
  });
  assert.equal(symbolAndNumberSquad.valid, true);
  assert.equal(symbolAndNumberSquad.data.teamName, '★99_LIONS|OP★');
  assert.equal(symbolAndNumberSquad.data.player1Name, '4AM_Jonny');
  assert.equal(symbolAndNumberSquad.data.player2Name, '★OP|Rohan★');
  assert.equal(symbolAndNumberSquad.data.player3Name, '么God#99');
  assert.equal(symbolAndNumberSquad.data.player4Name, '[IND]777');
});

test('validates Transaction ID and screenshot uploads', () => {
  assert.equal(validateTransactionId('UTR412987654321').valid, true);
  assert.equal(validateTransactionId('123').valid, false);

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

  const b64 = validateBase64ScreenshotPayload({
    screenshotBase64: SAMPLE_SCREENSHOT_BASE64,
    screenshotMimeType: 'image/png',
    screenshotFileName: 'receipt.png',
  });
  assert.equal(b64.valid, true);
  assert.equal(b64.mimeType, 'image/png');
});

test('builds complete Google Sheets registration payload starting as Pending Verification', () => {
  const regId = generateRegistrationId(1700000000000, 'AB12');
  const res = buildSheetRegistrationPayload({
    registrationId: regId,
    submittedAt: '2027-01-01T10:00:00.000Z',
    squadInput: {
      teamName: 'Alpha Lions',
      mobileNumber: '9876543210',
      mobileNumber2: '9123456789',
      player1Name: 'Aarav Patel',
      player2Name: 'Rohan_OP',
      player3Name: 'Kabir Joshi',
      player4Name: 'Dev Mehta',
    },
    transactionId: 'UTR9988776655',
    screenshot: {
      screenshotBase64: SAMPLE_SCREENSHOT_BASE64,
      screenshotMimeType: 'image/png',
      screenshotFileName: 'receipt.png',
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.payload.entryFee, ENTRY_FEE);
  assert.equal(res.payload.paymentStatus, INITIAL_PAYMENT_STATUS);
  assert.equal(res.payload.mobileNumber2, '9123456789');
  assert.equal(res.payload.transactionId, 'UTR9988776655');
});

test('validates Apps Script URL SSRF allowlist and admin payment settings', () => {
  assert.equal(
    validateAppsScriptUrl('https://script.google.com/macros/s/AKfycbTest/exec').valid,
    true
  );
  assert.equal(
    validateAppsScriptUrl('https://lion-proxy.example.workers.dev/').valid,
    true
  );
  assert.equal(
    validateAppsScriptUrl('http://169.254.169.254/latest/meta-data').valid,
    false
  );
  assert.equal(validateAppsScriptUrl('').configured, false);

  assert.equal(
    validatePaymentConfigInput({
      upiId: 'lionesports@okaxis',
      qrImageUrl: 'https://drive.google.com/thumbnail?id=123',
    }).valid,
    true
  );
  assert.equal(
    validatePaymentConfigInput({ upiId: 'invalid-upi', qrImageUrl: '' }).valid,
    false
  );
});

test('admin session manager supports first-run bootstrap and scrypt login', () => {
  const mgr = createAdminSessionManager({ envPasscode: '' });
  assert.equal(mgr.getAuthStatus().configured, false);

  assert.equal(mgr.bootstrap('short').ok, false);
  const boot = mgr.bootstrap('LionAdmin2027!');
  assert.equal(boot.ok, true);
  assert.ok(mgr.verifyToken(`Bearer ${boot.token}`));
  assert.equal(mgr.bootstrap('AnotherPass123').ok, false);

  assert.equal(mgr.login('wrongpass').ok, false);
  const loginOk = mgr.login('LionAdmin2027!');
  assert.equal(loginOk.ok, true);
  assert.ok(mgr.verifyToken(`Bearer ${loginOk.token}`));
});

test('sheets gateway forwards registration, enforces duplicate protection, and relays admin updates', async () => {
  const storedRows = [];
  const mockFetch = async (_url, init) => {
    if (!init || init.method === 'GET') {
      return new Response(
        JSON.stringify({ ok: true, config: { upiId: 'lion@upi', qrImageUrl: '' } }),
        { status: 200 }
      );
    }
    const body = JSON.parse(init.body);
    if (body.action === 'register') {
      assert.match(body.mobile, /^[6-9][0-9]{9}$/);
      assert.equal(body.mobileNumber, body.mobile);
      assert.match(body.mobile2, /^[6-9][0-9]{9}$/);
      assert.equal(typeof body.player1, 'string');
      assert.equal(typeof body.player2, 'string');
      assert.equal(typeof body.player3, 'string');
      assert.equal(typeof body.player4, 'string');
      assert.equal(typeof body.substitute, 'string');
      assert.equal(typeof body.screenshotUrl, 'string');
      if (body.teamName === 'Trigger SuccessFalse') {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Simulated custom Code.gs error',
          }),
          { status: 200 }
        );
      }
      const dup = storedRows.find(
        (r) =>
          normalizeDuplicateKey(r.teamName) === normalizeDuplicateKey(body.teamName)
      );
      if (dup) {
        return new Response(
          JSON.stringify({
            ok: false,
            code: 'DUPLICATE_TEAM',
            error: 'This team name is already registered for the tournament.',
          }),
          { status: 200 }
        );
      }
      storedRows.push(body);
      return new Response(
        JSON.stringify({
          success: true,
          registrationId: body.registrationId,
          submittedAt: body.submittedAt,
          paymentStatus: 'Pending Verification',
          screenshotUrl: 'https://drive.google.com/thumbnail?id=mock123&sz=w1600',
        }),
        { status: 200 }
      );
    }
    if (body.action === 'updateStatus') {
      const row = storedRows.find((r) => r.registrationId === body.registrationId);
      if (!row) {
        return new Response(JSON.stringify({ ok: false, error: 'Not found' }), {
          status: 200,
        });
      }
      row.paymentStatus = body.paymentStatus;
      return new Response(
        JSON.stringify({
          ok: true,
          registrationId: row.registrationId,
          paymentStatus: row.paymentStatus,
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ ok: true, registrations: storedRows }), {
      status: 200,
    });
  };

  const gw = createSheetsGateway({
    appsScriptUrl: 'https://script.google.com/macros/s/AKfycbMock/exec',
    appsScriptSecret: 'test-secret',
    fetchImpl: mockFetch,
  });

  const cfg = await gw.getPaymentConfig();
  assert.equal(cfg.config.upiId, 'lion@upi');

  const basePayload = {
    teamName: 'Alpha Lions',
    mobileNumber: '9876543210',
    mobileNumber2: '9123456789',
    player1Name: 'Aarav Patel',
    player2Name: 'Rohan_OP',
    player3Name: 'Kabir Joshi',
    player4Name: 'Dev Mehta',
    transactionId: 'UTR11223344',
    screenshotBase64: SAMPLE_SCREENSHOT_BASE64,
    screenshotMimeType: 'image/png',
    screenshotFileName: 'pay.png',
  };

  const first = await gw.registerSquad(basePayload);
  assert.equal(first.ok, true);
  assert.equal(first.data.paymentStatus, 'Pending Verification');
  assert.match(first.data.registrationId, /^LION-/);

  const dup = await gw.registerSquad({
    ...basePayload,
    teamName: 'alpha lions',
    transactionId: 'UTR99999999',
  });
  assert.equal(dup.ok, false);
  assert.equal(dup.status, 409);

  const confirm = await gw.updateRegistrationStatus(
    first.data.registrationId,
    'Confirmed'
  );
  assert.equal(confirm.ok, true);
  assert.equal(storedRows[0].paymentStatus, 'Confirmed');
});

test('builds WhatsApp payment URL and safe download filename', () => {
  const url = buildWhatsAppPaymentUrl(
    {
      teamName: 'Alpha Lions',
      mobileNumber: '9876543210',
      mobileNumber2: '9123456789',
      player1Name: 'Aarav Patel',
      player2Name: 'Rohan_OP',
      player3Name: 'Kabir Joshi',
      player4Name: 'Dev Mehta',
    },
    { registrationId: 'LION-123-AB', transactionId: 'UTR555666' }
  );
  assert.equal(ORGANIZER_WHATSAPP_NUMBER, '918200009193');
  assert.ok(url.startsWith(`https://wa.me/${ORGANIZER_WHATSAPP_NUMBER}?text=`));
  const decoded = decodeURIComponent(url.split('?text=')[1]);
  assert.match(decoded, /Registration ID: LION-123-AB/);
  assert.match(decoded, /Team Name: Alpha Lions/);
  assert.match(decoded, /9876543210 \/ 9123456789/);
  assert.equal(
    getDownloadFilename('LION-123-AB', 'https://drive.google.com/file.webp', 'Alpha Lions!'),
    'Alpha-Lions-LION-123-AB.webp'
  );
});

test('sheets-api falls back cleanly on 404 static hosting and handles Cloudflare Worker proxy', async () => {
  const calls = [];
  const static404Fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', headers: init.headers || {}, body: init.body });
    if (String(url).startsWith('/api/')) {
      return new Response('Not Found', { status: 404 });
    }
    if (String(url).includes('action=paymentConfig')) {
      return new Response(JSON.stringify({ ok: true, config: { upiId: 'lion@ok', qrImageUrl: '' } }), { status: 200 });
    }
    const parsed = JSON.parse(init.body);
    assert.equal(parsed.action, 'register');
    assert.match(parsed.mobile, /^[6-9][0-9]{9}$/);
    assert.equal(parsed.mobile2, '9123456789');
    return new Response(
      JSON.stringify({
        success: true,
        registrationId: parsed.registrationId,
        paymentStatus: 'Pending Verification',
      }),
      { status: 200 }
    );
  };

  const cfg = await fetchPublicPaymentConfig(static404Fetch);
  assert.equal(cfg.config.upiId, 'lion@ok');

  const reg = await submitSquadRegistration(
    {
      teamName: 'Workers Squad',
      mobileNumber: '+91 9876543210',
      mobileNumber2: '9123456789',
      player1Name: 'Aarav Patel',
      player2Name: 'Rohan Shah',
      player3Name: 'Kabir Joshi',
      player4Name: 'Dev Mehta',
      transactionId: 'UTR123456789',
      screenshotBase64: SAMPLE_SCREENSHOT_BASE64,
      screenshotMimeType: 'image/png',
      screenshotFileName: 'pay.png',
    },
    static404Fetch
  );
  assert.equal(reg.ok, true);
  assert.equal(calls.at(-1).url, API_CONFIG.appsScriptUrl);
  assert.equal(calls.at(-1).headers['Content-Type'], 'text/plain;charset=utf-8');

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).includes('script.google.com')) {
      const body = JSON.parse(init.body);
      assert.equal(body.mobile, '9876543210');
      assert.equal(body.mobile2, '9123456789');
      return new Response(
        JSON.stringify({ success: true, registrationId: body.registrationId }),
        { status: 200 }
      );
    }
    return new Response('Not found', { status: 404 });
  };
  try {
    const workerRes = await worker.fetch(
      new Request('https://bgmi-tournament.example.workers.dev/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          teamName: 'Worker Test',
          mobileNumber: '9876543210',
          mobileNumber2: '9123456789',
          player1Name: 'Aarav',
          player2Name: 'Rohan',
          player3Name: 'Kabir',
          player4Name: 'Dev',
          transactionId: 'UTR111222333',
        }),
      }),
      { APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbMock/exec' }
    );
    assert.equal(workerRes.status, 201);
    const workerJson = await workerRes.json();
    assert.equal(workerJson.ok, true);
  } finally {
    globalThis.fetch = origFetch;
  }
});
