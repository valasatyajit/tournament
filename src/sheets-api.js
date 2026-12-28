import {
  INITIAL_PAYMENT_STATUS,
  generateRegistrationId,
  normalizePhone,
} from './registration-helpers.js';

/**
 * Single API Configuration Variable:
 * - Leave baseUrl '' (empty string) to use the built-in Express /api/* proxy (or Cloudflare Worker /api/* route) on the same origin.
 * - Or set baseUrl to your Cloudflare Worker URL (e.g. 'https://lion-esports-proxy.yourname.workers.dev')
 *   when hosting the frontend on separate static hosting.
 * - appsScriptUrl is used only as an automatic fallback if same-origin /api/* returns 404 on pure static hosting.
 */
export const API_CONFIG = {
  baseUrl: '',
  appsScriptUrl:
    'https://script.google.com/macros/s/AKfycbxUxmT7S96NhVQQb2xPXlFw7mWXBPOfn5wok44MRRVWClJSUGo-pknQ3qiBI_nRsS2z4g/exec',
};

function apiUrl(path) {
  const base = String(API_CONFIG.baseUrl ?? '').replace(/\/+$/, '');
  return `${base}${path}`;
}

export function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const commaIndex = result.indexOf(',');
      const base64 = commaIndex >= 0 ? result.slice(commaIndex + 1) : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });
}

export async function prepareScreenshotForUpload(file) {
  const mimeType = String(file?.type || 'image/png').toLowerCase();
  const fileName = String(file?.name || 'payment.png');
  const size = Number(file?.size || 0);

  if (
    size <= 800 * 1024 ||
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return {
      base64: await readFileAsBase64(file),
      mimeType,
      fileName,
    };
  }

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed.'));
        el.src = objectUrl;
      });
      const maxDim = 1400;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const width = Math.max(1, Math.round((img.width || 1) * scale));
      const height = Math.max(1, Math.round((img.height || 1) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D unavailable.');
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
      const commaIndex = dataUrl.indexOf(',');
      const compressedBase64 = commaIndex >= 0 ? dataUrl.slice(commaIndex + 1) : '';
      if (compressedBase64) {
        const baseName = fileName.replace(/\.[^.]+$/, '') || 'payment';
        return {
          base64: compressedBase64,
          mimeType: 'image/jpeg',
          fileName: `${baseName}.jpg`,
        };
      }
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    // Fall back cleanly to original bytes if browser canvas compression is unavailable.
  }

  return {
    base64: await readFileAsBase64(file),
    mimeType,
    fileName,
  };
}

async function requestJson(path, options = {}, fetchImpl = fetch) {
  const response = await fetchImpl(apiUrl(path), options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false || data.success === false) {
    const err = new Error(
      data.error || data.message || `Request failed (${response.status}).`
    );
    err.status = response.status;
    throw err;
  }
  return data;
}

function shouldFallbackOn404(err) {
  return (
    err &&
    err.status === 404 &&
    !String(API_CONFIG.baseUrl ?? '').trim() &&
    Boolean(String(API_CONFIG.appsScriptUrl ?? '').trim())
  );
}

export async function fetchPublicPaymentConfig(fetchImpl = fetch) {
  try {
    return await requestJson('/api/payment-config', {}, fetchImpl);
  } catch (err) {
    if (!shouldFallbackOn404(err)) throw err;
    const target = new URL(API_CONFIG.appsScriptUrl);
    target.searchParams.set('action', 'paymentConfig');
    const res = await fetchImpl(target.toString(), { redirect: 'follow' });
    const data = await res.json().catch(() => ({}));
    return {
      ok: true,
      configured: true,
      config: {
        upiId: String(data?.config?.upiId ?? '').trim(),
        qrImageUrl: String(data?.config?.qrImageUrl ?? '').trim(),
        updatedAt: String(data?.config?.updatedAt ?? '').trim(),
      },
    };
  }
}

export async function submitSquadRegistration(payload, fetchImpl = fetch) {
  try {
    return await requestJson(
      '/api/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      fetchImpl
    );
  } catch (err) {
    if (!shouldFallbackOn404(err)) throw err;

    const regId = generateRegistrationId();
    const submittedAt = new Date().toISOString();
    const primaryMobile = normalizePhone(payload?.mobileNumber ?? payload?.mobile);
    const secondaryMobile = normalizePhone(payload?.mobileNumber2 ?? payload?.mobile2);
    const p1 = String(payload?.player1Name ?? payload?.player1 ?? '').trim();

    const directPayload = {
      action: 'register',
      registrationId: regId,
      submittedAt,
      teamName: String(payload?.teamName ?? '').trim(),
      captainName: String(payload?.captainName || p1).trim(),
      mobile: primaryMobile,
      mobile2: secondaryMobile,
      player1: p1,
      player2: String(payload?.player2Name ?? payload?.player2 ?? '').trim(),
      player3: String(payload?.player3Name ?? payload?.player3 ?? '').trim(),
      player4: String(payload?.player4Name ?? payload?.player4 ?? '').trim(),
      substitute: '',
      transactionId: String(payload?.transactionId ?? '').trim(),
      screenshotUrl: String(payload?.screenshotUrl ?? '').trim(),
      paymentStatus: INITIAL_PAYMENT_STATUS,
      mobileNumber: primaryMobile,
      mobileNumber1: primaryMobile,
      mobileNumber2: secondaryMobile,
      player1Name: p1,
      player2Name: String(payload?.player2Name ?? payload?.player2 ?? '').trim(),
      player3Name: String(payload?.player3Name ?? payload?.player3 ?? '').trim(),
      player4Name: String(payload?.player4Name ?? payload?.player4 ?? '').trim(),
      substituteName: '',
      screenshotBase64: String(payload?.screenshotBase64 ?? ''),
      screenshotMimeType: String(payload?.screenshotMimeType ?? ''),
      screenshotFileName: String(payload?.screenshotFileName ?? ''),
    };

    // text/plain keeps direct Apps Script POST a CORS simple request (no preflight OPTIONS)
    const response = await fetchImpl(API_CONFIG.appsScriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(directPayload),
      redirect: 'follow',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false || data.success === false || data.error) {
      throw new Error(
        data.error || data.message || `Registration failed (${response.status}).`
      );
    }
    return {
      ok: true,
      registrationId: data.registrationId || data.id || regId,
      submittedAt: data.submittedAt || submittedAt,
      paymentStatus: data.paymentStatus || INITIAL_PAYMENT_STATUS,
      screenshotUrl: data.screenshotUrl || '',
    };
  }
}

export async function getAdminAuthStatus() {
  return requestJson('/api/admin/auth-status');
}

export async function bootstrapAdminPasscode(passcode) {
  return requestJson('/api/admin/bootstrap', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passcode }),
  });
}

export async function loginAdmin(passcode) {
  return requestJson('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passcode }),
  });
}

export async function logoutAdmin(token) {
  if (!token) return;
  await fetch(apiUrl('/api/admin/logout'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => {});
}

export async function fetchAdminRegistrations(token) {
  const res = await requestJson('/api/admin/registrations', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return res.registrations || [];
}

export async function updateAdminRegistrationStatus(
  token,
  registrationId,
  paymentStatus
) {
  return requestJson(`/api/admin/registrations/${encodeURIComponent(registrationId)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ paymentStatus }),
  });
}

export async function updateAdminPaymentConfig(token, config) {
  return requestJson('/api/admin/payment-config', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(config),
  });
}
