/**
 * Cloudflare Worker Proxy + Static Asset Router for Lion eSports BGMI Registration.
 *
 * Environment Variables / Secrets:
 * - APPS_SCRIPT_URL: Deployed Google Apps Script Web App URL (defaults to project Apps Script URL)
 * - APPS_SCRIPT_SECRET: Optional shared secret matching API_SECRET in Apps Script Properties
 * - ALLOWED_ORIGIN: Your website origin (e.g. https://yourdomain.com) or *
 */

const DEFAULT_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbxUxmT7S96NhVQQb2xPXlFw7mWXBPOfn5wok44MRRVWClJSUGo-pknQ3qiBI_nRsS2z4g/exec';

function corsHeaders(origin, allowedOrigin) {
  const allow = !allowedOrigin || allowedOrigin === '*'
    ? '*'
    : origin === allowedOrigin
      ? origin
      : allowedOrigin;

  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
  };
}

function isAllowedAppsScriptUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'script.google.com' ||
        parsed.hostname === 'script.googleusercontent.com')
    );
  } catch {
    return false;
  }
}

function normalizePhone(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const headers = corsHeaders(origin, env.ALLOWED_ORIGIN || '*');
    const url = new URL(request.url);
    const appsScriptUrl = String(env.APPS_SCRIPT_URL || DEFAULT_APPS_SCRIPT_URL).trim();

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    const isApiRoute =
      url.pathname.startsWith('/api/') ||
      url.pathname === '/payment-config' ||
      url.pathname === '/register';

    if (!isApiRoute && env.ASSETS) {
      if (url.pathname === '/organizer' || url.pathname === '/admin') {
        const orgUrl = new URL('/organizer.html', url.origin);
        return env.ASSETS.fetch(new Request(orgUrl.toString(), request));
      }
      return env.ASSETS.fetch(request);
    }

    if (!isAllowedAppsScriptUrl(appsScriptUrl)) {
      return new Response(
        JSON.stringify({ ok: false, error: 'APPS_SCRIPT_URL is not configured.' }),
        { status: 503, headers: { ...headers, 'Content-Type': 'application/json' } }
      );
    }

    try {
      if (request.method === 'GET' && url.pathname.endsWith('/payment-config')) {
        const target = new URL(appsScriptUrl);
        target.searchParams.set('action', 'paymentConfig');
        const upstream = await fetch(target.toString(), { redirect: 'follow' });
        const text = await upstream.text();
        return new Response(text, {
          status: upstream.status,
          headers: { ...headers, 'Content-Type': 'application/json' },
        });
      }

      if (request.method === 'POST' && url.pathname.endsWith('/register')) {
        const incoming = await request.json();
        const mobile1 = normalizePhone(incoming?.mobileNumber ?? incoming?.mobile);
        const mobile2 = normalizePhone(incoming?.mobileNumber2 ?? incoming?.mobile2);
        const p1 = String(incoming?.player1Name ?? incoming?.player1 ?? '').trim();
        const regId =
          String(incoming?.registrationId || '').trim() ||
          `LION-${Date.now().toString(36).toUpperCase().slice(-6)}-${Math.random()
            .toString(36)
            .slice(2, 6)
            .toUpperCase()}`;
        const submittedAt = String(incoming?.submittedAt || new Date().toISOString());

        const payload = {
          ...incoming,
          action: 'register',
          registrationId: regId,
          submittedAt,
          captainName: String(incoming?.captainName || p1).trim(),
          mobile: mobile1,
          mobile2,
          mobileNumber: mobile1,
          mobileNumber1: mobile1,
          mobileNumber2: mobile2,
          player1: p1,
          player2: String(incoming?.player2Name ?? incoming?.player2 ?? '').trim(),
          player3: String(incoming?.player3Name ?? incoming?.player3 ?? '').trim(),
          player4: String(incoming?.player4Name ?? incoming?.player4 ?? '').trim(),
          substitute: '',
          substituteName: '',
          paymentStatus: 'Pending Verification',
          ...(env.APPS_SCRIPT_SECRET ? { secret: env.APPS_SCRIPT_SECRET } : {}),
        };

        const upstream = await fetch(appsScriptUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          redirect: 'follow',
        });
        const text = await upstream.text();
        let parsed = {};
        try {
          parsed = JSON.parse(text);
        } catch {
          return new Response(
            JSON.stringify({
              ok: false,
              error: 'Google Apps Script returned a non-JSON response.',
            }),
            { status: 502, headers: { ...headers, 'Content-Type': 'application/json' } }
          );
        }
        const failed =
          !upstream.ok ||
          parsed.ok === false ||
          parsed.success === false ||
          Boolean(parsed.error);

        if (failed) {
          return new Response(
            JSON.stringify({
              ok: false,
              code: parsed.code || 'UPSTREAM_ERROR',
              error: parsed.error || parsed.message || 'Google Sheets request failed.',
            }),
            {
              status:
                parsed.code === 'DUPLICATE_TEAM' || parsed.code === 'DUPLICATE_TRANSACTION'
                  ? 409
                  : 400,
              headers: { ...headers, 'Content-Type': 'application/json' },
            }
          );
        }

        return new Response(
          JSON.stringify({
            ok: true,
            registrationId: parsed.registrationId || parsed.id || regId,
            submittedAt: parsed.submittedAt || submittedAt,
            paymentStatus: parsed.paymentStatus || 'Pending Verification',
            screenshotUrl: parsed.screenshotUrl || '',
          }),
          { status: 201, headers: { ...headers, 'Content-Type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({ ok: false, error: 'Not found.' }), {
        status: 404,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    } catch (err) {
      return new Response(
        JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Proxy error.' }),
        { status: 502, headers: { ...headers, 'Content-Type': 'application/json' } }
      );
    }
  },
};
