import crypto from 'node:crypto';
import {
  ALLOWED_PAYMENT_STATUSES,
  INITIAL_PAYMENT_STATUS,
  buildSheetRegistrationPayload,
  generateRegistrationId,
  normalizeDuplicateKey,
  validateBase64ScreenshotPayload,
  validatePaymentConfigInput,
} from './registration-helpers.js';

const ALLOWED_PROXY_HOSTS = new Set([
  'script.google.com',
  'script.googleusercontent.com',
]);

export function validateAppsScriptUrl(rawUrl) {
  const value = String(rawUrl ?? '').trim();
  if (!value) {
    return { valid: false, configured: false, url: '' };
  }

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return {
      valid: false,
      configured: true,
      url: '',
      error: 'APPS_SCRIPT_URL is not a valid URL.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  const isWorkersDev = host.endsWith('.workers.dev');
  if (
    parsed.protocol !== 'https:' ||
    (!ALLOWED_PROXY_HOSTS.has(host) && !isWorkersDev)
  ) {
    return {
      valid: false,
      configured: true,
      url: '',
      error:
        'APPS_SCRIPT_URL must use https:// and target script.google.com, script.googleusercontent.com, or a *.workers.dev proxy.',
    };
  }

  return { valid: true, configured: true, url: parsed.toString() };
}

function constantTimeEqualsString(a, b) {
  const hashA = crypto.createHash('sha256').update(String(a ?? '')).digest();
  const hashB = crypto.createHash('sha256').update(String(b ?? '')).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function createAdminSessionManager({ envPasscode = '' } = {}) {
  let claimedPasscodeRecord = null;
  const sessions = new Map();
  const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

  function getConfiguredEnvPasscode() {
    return String(envPasscode ?? '').trim();
  }

  function getAuthStatus() {
    if (getConfiguredEnvPasscode()) {
      return { configured: true, source: 'env' };
    }
    if (claimedPasscodeRecord) {
      return { configured: true, source: 'claimed' };
    }
    return { configured: false, source: 'unconfigured' };
  }

  function issueToken() {
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, Date.now() + SESSION_TTL_MS);
    return token;
  }

  function bootstrap(passcode) {
    if (getConfiguredEnvPasscode() || claimedPasscodeRecord) {
      return {
        ok: false,
        status: 409,
        error: 'Admin passcode is already configured.',
      };
    }

    const raw = String(passcode ?? '');
    if (raw.length < 8 || raw.length > 128) {
      return {
        ok: false,
        status: 400,
        error: 'Admin passcode must be 8 to 128 characters.',
      };
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(raw, salt, 64).toString('hex');
    claimedPasscodeRecord = { salt, derived };

    return { ok: true, token: issueToken() };
  }

  function login(passcode) {
    const raw = String(passcode ?? '');
    if (!raw) {
      return { ok: false, status: 400, error: 'Enter the admin passcode.' };
    }

    const envSecret = getConfiguredEnvPasscode();
    if (envSecret) {
      if (!constantTimeEqualsString(raw, envSecret)) {
        return { ok: false, status: 401, error: 'Incorrect admin passcode.' };
      }
      return { ok: true, token: issueToken() };
    }

    if (!claimedPasscodeRecord) {
      return {
        ok: false,
        status: 409,
        error: 'Admin passcode is not set up yet. Complete first-run setup first.',
      };
    }

    const candidate = crypto.scryptSync(raw, claimedPasscodeRecord.salt, 64);
    const expected = Buffer.from(claimedPasscodeRecord.derived, 'hex');
    if (
      candidate.length !== expected.length ||
      !crypto.timingSafeEqual(candidate, expected)
    ) {
      return { ok: false, status: 401, error: 'Incorrect admin passcode.' };
    }

    return { ok: true, token: issueToken() };
  }

  function verifyToken(authHeader) {
    const header = String(authHeader ?? '');
    const match = header.match(/^Bearer\s+([a-f0-9]{64})$/i);
    if (!match) return null;
    const token = match[1];
    const expiresAt = sessions.get(token);
    if (!expiresAt || Date.now() > expiresAt) {
      sessions.delete(token);
      return null;
    }
    return token;
  }

  function logout(authHeader) {
    const token = verifyToken(authHeader);
    if (token) sessions.delete(token);
  }

  return {
    getAuthStatus,
    bootstrap,
    login,
    verifyToken,
    logout,
  };
}

export function createSheetsGateway({
  appsScriptUrl = '',
  appsScriptSecret = '',
  fetchImpl = fetch,
} = {}) {
  const inFlightTeams = new Set();
  const inFlightTransactions = new Set();

  function getValidatedUrl() {
    return validateAppsScriptUrl(appsScriptUrl);
  }

  async function callAppsScriptJson({ method = 'POST', action, body = null }) {
    const urlCheck = getValidatedUrl();
    if (!urlCheck.valid) {
      const msg = !urlCheck.configured
        ? 'Google Sheets API is not connected yet. Set APPS_SCRIPT_URL on the server after deploying google-apps-script/Code.gs.'
        : urlCheck.error;
      return {
        ok: false,
        status: 503,
        code: 'SHEETS_NOT_CONFIGURED',
        error: msg,
      };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);

    try {
      let response;
      if (method === 'GET') {
        const target = new URL(urlCheck.url);
        target.searchParams.set('action', action);
        response = await fetchImpl(target.toString(), {
          method: 'GET',
          redirect: 'follow',
          signal: controller.signal,
        });
      } else {
        const payload = {
          ...(body || {}),
          action,
          ...(appsScriptSecret ? { secret: appsScriptSecret } : {}),
        };
        response = await fetchImpl(urlCheck.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          redirect: 'follow',
          signal: controller.signal,
        });
      }

      const text = await response.text();
      console.log('[AppsScript]', {
        action,
        httpStatus: response.status,
        redirected: response.redirected,
        body: text.slice(0, 1500),
      });

      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        return {
          ok: false,
          status: 502,
          error: 'Google Apps Script returned a non-JSON response. Ensure deployment access is set to "Anyone".',
        };
      }

      const explicitlyFailed =
        parsed.ok === false ||
        parsed.success === false ||
        Boolean(parsed.error);

      if (!response.ok || explicitlyFailed) {
        const isDuplicate =
          parsed.code === 'DUPLICATE_TEAM' ||
          parsed.code === 'DUPLICATE_TRANSACTION';
        return {
          ok: false,
          status: isDuplicate ? 409 : response.status >= 400 ? response.status : 400,
          code: parsed.code || 'UPSTREAM_ERROR',
          error:
            parsed.error ||
            parsed.message ||
            'Google Sheets request failed.',
        };
      }

      return { ok: true, status: 200, data: parsed };
    } catch (err) {
      console.error('[AppsScript Error]', {
        action,
        error: err instanceof Error ? err.message : String(err),
      });
      return {
        ok: false,
        status: 502,
        error:
          err instanceof Error && err.name === 'AbortError'
            ? 'Google Sheets request timed out. Please try again.'
            : 'Unable to reach Google Sheets service. Check APPS_SCRIPT_URL and try again.',
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async function getPaymentConfig() {
    const urlCheck = getValidatedUrl();
    if (!urlCheck.valid) {
      return {
        ok: true,
        status: 200,
        configured: false,
        config: { upiId: '', qrImageUrl: '', updatedAt: '' },
      };
    }

    const res = await callAppsScriptJson({ method: 'GET', action: 'paymentConfig' });
    if (!res.ok) {
      return {
        ok: true,
        status: 200,
        configured: true,
        warning: res.error,
        config: { upiId: '', qrImageUrl: '', updatedAt: '' },
      };
    }

    return {
      ok: true,
      status: 200,
      configured: true,
      config: {
        upiId: String(res.data?.config?.upiId ?? '').trim(),
        qrImageUrl: String(res.data?.config?.qrImageUrl ?? '').trim(),
        updatedAt: String(res.data?.config?.updatedAt ?? '').trim(),
      },
    };
  }

  async function registerSquad(rawBody, { resolveScreenshotUrl = null } = {}) {
    const built = buildSheetRegistrationPayload({
      registrationId: generateRegistrationId(),
      submittedAt: new Date().toISOString(),
      squadInput: rawBody,
      transactionId: rawBody?.transactionId,
      screenshot: rawBody,
    });

    if (!built.ok) {
      return { ok: false, status: 400, error: built.error };
    }

    const teamKey = normalizeDuplicateKey(built.payload.teamName);
    const txKey = normalizeDuplicateKey(built.payload.transactionId);

    if (inFlightTeams.has(teamKey) || inFlightTransactions.has(txKey)) {
      return {
        ok: false,
        status: 409,
        code: 'DUPLICATE_IN_FLIGHT',
        error: 'A registration with this team or Transaction ID is already being submitted.',
      };
    }

    inFlightTeams.add(teamKey);
    inFlightTransactions.add(txKey);

    try {
      let screenshotUrl = String(rawBody?.screenshotUrl ?? '').trim();
      if (!screenshotUrl && typeof resolveScreenshotUrl === 'function') {
        screenshotUrl = await resolveScreenshotUrl({
          registrationId: built.payload.registrationId,
          screenshotBase64: built.payload.screenshotBase64,
          screenshotMimeType: built.payload.screenshotMimeType,
          screenshotFileName: built.payload.screenshotFileName,
        });
      }

      const appsScriptPayload = {
        registrationId: built.payload.registrationId,
        submittedAt: built.payload.submittedAt,
        teamName: built.payload.teamName,
        captainName: built.payload.captainName,
        mobile: built.payload.mobileNumber,
        mobile2: built.payload.mobileNumber2,
        player1: built.payload.player1Name,
        player2: built.payload.player2Name,
        player3: built.payload.player3Name,
        player4: built.payload.player4Name,
        substitute: '',
        transactionId: built.payload.transactionId,
        screenshotUrl,
        paymentStatus: INITIAL_PAYMENT_STATUS,
        mobileNumber: built.payload.mobileNumber,
        mobileNumber1: built.payload.mobileNumber,
        mobileNumber2: built.payload.mobileNumber2,
        player1Name: built.payload.player1Name,
        player2Name: built.payload.player2Name,
        player3Name: built.payload.player3Name,
        player4Name: built.payload.player4Name,
        substituteName: '',
        screenshotBase64: built.payload.screenshotBase64,
        screenshotMimeType: built.payload.screenshotMimeType,
        screenshotFileName: built.payload.screenshotFileName,
      };

      const upstream = await callAppsScriptJson({
        method: 'POST',
        action: 'register',
        body: appsScriptPayload,
      });

      if (!upstream.ok) {
        return upstream;
      }

      return {
        ok: true,
        status: 201,
        data: {
          registrationId:
            upstream.data.registrationId ||
            upstream.data.id ||
            built.payload.registrationId,
          submittedAt: upstream.data.submittedAt || built.payload.submittedAt,
          paymentStatus: upstream.data.paymentStatus || INITIAL_PAYMENT_STATUS,
          screenshotUrl: upstream.data.screenshotUrl || screenshotUrl || '',
        },
      };
    } finally {
      inFlightTeams.delete(teamKey);
      inFlightTransactions.delete(txKey);
    }
  }

  async function listRegistrations() {
    const res = await callAppsScriptJson({
      method: 'POST',
      action: 'listRegistrations',
      body: {},
    });
    if (!res.ok) return res;
    return {
      ok: true,
      status: 200,
      data: Array.isArray(res.data?.registrations) ? res.data.registrations : [],
    };
  }

  async function updateRegistrationStatus(registrationId, paymentStatus) {
    const cleanId = String(registrationId ?? '').trim();
    const cleanStatus = String(paymentStatus ?? '').trim();
    if (!/^[a-zA-Z0-9_-]{6,64}$/.test(cleanId)) {
      return { ok: false, status: 400, error: 'Invalid registration ID.' };
    }
    if (!ALLOWED_PAYMENT_STATUSES.includes(cleanStatus)) {
      return {
        ok: false,
        status: 400,
        error: `Status must be one of: ${ALLOWED_PAYMENT_STATUSES.join(', ')}.`,
      };
    }

    return callAppsScriptJson({
      method: 'POST',
      action: 'updateStatus',
      body: {
        registrationId: cleanId,
        paymentStatus: cleanStatus,
      },
    });
  }

  async function updatePaymentConfig(rawBody) {
    const check = validatePaymentConfigInput(rawBody);
    if (!check.valid) {
      return { ok: false, status: 400, error: check.error };
    }

    const body = { ...check.data };
    if (rawBody?.qrImageBase64) {
      const imgCheck = validateBase64ScreenshotPayload({
        screenshotBase64: rawBody.qrImageBase64,
        screenshotMimeType: rawBody.qrImageMimeType,
        screenshotFileName: rawBody.qrImageFileName || 'upi-qr.png',
      });
      if (!imgCheck.valid) {
        return { ok: false, status: 400, error: imgCheck.error };
      }
      body.qrImageBase64 = imgCheck.base64;
      body.qrImageMimeType = imgCheck.mimeType;
    }

    return callAppsScriptJson({
      method: 'POST',
      action: 'updatePaymentConfig',
      body,
    });
  }

  return {
    getPaymentConfig,
    registerSquad,
    listRegistrations,
    updateRegistrationStatus,
    updatePaymentConfig,
  };
}
