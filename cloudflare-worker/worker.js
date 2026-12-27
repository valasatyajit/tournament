/**
 * Optional Cloudflare Worker CORS Proxy for Lion eSports BGMI Registration.
 *
 * Environment Secrets (set via `wrangler secret put` or Cloudflare Dashboard):
 * - APPS_SCRIPT_URL: Your deployed Google Apps Script Web App URL (https://script.google.com/macros/s/.../exec)
 * - APPS_SCRIPT_SECRET: Optional shared secret matching API_SECRET in Apps Script Properties
 * - ALLOWED_ORIGIN: Your website origin (e.g. https://yourdomain.com) or * during testing
 */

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

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const headers = corsHeaders(origin, env.ALLOWED_ORIGIN || '*');

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    if (!env.APPS_SCRIPT_URL || !isAllowedAppsScriptUrl(env.APPS_SCRIPT_URL)) {
      return new Response(
        JSON.stringify({ ok: false, error: 'APPS_SCRIPT_URL is not configured.' }),
        { status: 503, headers: { ...headers, 'Content-Type': 'application/json' } }
      );
    }

    const url = new URL(request.url);

    try {
      if (request.method === 'GET' && url.pathname.endsWith('/payment-config')) {
        const target = new URL(env.APPS_SCRIPT_URL);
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
        const payload = {
          ...incoming,
          action: 'register',
          ...(env.APPS_SCRIPT_SECRET ? { secret: env.APPS_SCRIPT_SECRET } : {}),
        };
        const upstream = await fetch(env.APPS_SCRIPT_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          redirect: 'follow',
        });
        const text = await upstream.text();
        return new Response(text, {
          status: upstream.status,
          headers: { ...headers, 'Content-Type': 'application/json' },
        });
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
