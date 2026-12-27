/**
 * Single API Configuration Variable:
 * - Leave '' (empty string) to use the built-in Express /api/* proxy on the same origin.
 * - Or set to your Cloudflare Worker URL (e.g. 'https://lion-esports-proxy.yourname.workers.dev')
 *   when hosting the frontend on static hosting.
 */
export const API_CONFIG = {
  baseUrl: '',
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

async function requestJson(path, options = {}) {
  const response = await fetch(apiUrl(path), options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false) {
    throw new Error(data.error || `Request failed (${response.status}).`);
  }
  return data;
}

export async function fetchPublicPaymentConfig() {
  return requestJson('/api/payment-config');
}

export async function submitSquadRegistration(payload) {
  return requestJson('/api/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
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
