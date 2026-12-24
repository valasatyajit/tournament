import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  validateRegistrationInput,
  validateAppsScriptUrl,
  createMemoryRegistrationStore,
} from './lib/registrations.js';
import {
  hashPassword,
  verifyPassword,
  verifyEnvPasscode,
  createSessionManager,
} from './lib/auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '16kb' }));

const memoryStore = createMemoryRegistrationStore();
const sessionManager = createSessionManager(process.env.SESSION_SECRET);
let claimedAdminPasswordHash = null;

function getEnvPasscode() {
  return String(process.env.ADMIN_PASSCODE ?? '').trim();
}

function getAuthMode() {
  if (getEnvPasscode()) return 'env';
  if (claimedAdminPasswordHash) return 'claimed';
  return 'unclaimed';
}

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function requireAdmin(req, res, next) {
  const token = extractBearerToken(req);
  const verified = sessionManager.verifyToken(token);
  if (!verified.valid) {
    return res.status(401).json({ error: 'Admin authentication required.' });
  }
  req.adminSession = verified.payload;
  next();
}

async function callAppsScript(action, payload = {}) {
  const rawUrl = String(process.env.GOOGLE_APPS_SCRIPT_URL ?? '').trim();
  if (!rawUrl) {
    return { configured: false };
  }

  const checked = validateAppsScriptUrl(rawUrl);
  if (!checked.valid) {
    throw new Error('GOOGLE_APPS_SCRIPT_URL must be a valid https://script.google.com URL.');
  }

  const secret = String(process.env.GOOGLE_APPS_SCRIPT_SECRET ?? '').trim();
  const response = await fetch(checked.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action,
      ...(secret ? { secret } : {}),
      ...payload,
    }),
    redirect: 'follow',
    signal: AbortSignal.timeout(15000),
  });

  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Invalid JSON response from Google Apps Script Web App.');
  }

  if (!response.ok) {
    throw new Error(data?.error || `Google Apps Script request failed (${response.status}).`);
  }

  return { configured: true, data };
}

app.post('/api/register', async (req, res) => {
  const validation = validateRegistrationInput(req.body);
  if (!validation.valid) {
    return res.status(400).json({ error: validation.error });
  }

  try {
    const remote = await callAppsScript('register', validation.data);
    if (remote.configured) {
      if (!remote.data?.ok) {
        const status = remote.data?.duplicate ? 409 : 400;
        return res.status(status).json({
          error: remote.data?.error || 'Could not complete registration.',
          duplicate: Boolean(remote.data?.duplicate),
        });
      }
      return res.status(201).json({
        mode: 'google-sheets',
        registration: remote.data.registration,
      });
    }

    const localResult = memoryStore.register(validation.data);
    if (!localResult.ok) {
      return res.status(localResult.status).json({
        error: localResult.error,
        duplicate: Boolean(localResult.duplicate),
      });
    }

    return res.status(201).json({
      mode: 'preview',
      registration: localResult.registration,
    });
  } catch (err) {
    console.error('Registration error:', err);
    return res.status(502).json({
      error: 'Unable to reach registration service. Please try again.',
    });
  }
});

app.get('/api/admin/auth-status', (_req, res) => {
  const mode = getAuthMode();
  res.json({
    configured: mode !== 'unclaimed',
    mode,
  });
});

app.post('/api/admin/setup', (req, res) => {
  if (getEnvPasscode()) {
    return res.status(409).json({
      error: 'Admin passcode is already configured via environment secrets.',
    });
  }
  if (claimedAdminPasswordHash) {
    return res.status(409).json({
      error: 'Admin password has already been claimed. Please sign in.',
    });
  }

  const password = String(req.body?.password ?? '');
  if (password.length < 8 || password.length > 128) {
    return res.status(400).json({
      error: 'Password must be between 8 and 128 characters.',
    });
  }

  claimedAdminPasswordHash = hashPassword(password);
  const token = sessionManager.issueToken();
  return res.status(201).json({ token, mode: 'claimed' });
});

app.post('/api/admin/login', (req, res) => {
  const password = String(req.body?.password ?? '');
  const envPasscode = getEnvPasscode();

  if (envPasscode) {
    if (!verifyEnvPasscode(password, envPasscode)) {
      return res.status(401).json({ error: 'Invalid admin password.' });
    }
    return res.json({ token: sessionManager.issueToken(), mode: 'env' });
  }

  if (!claimedAdminPasswordHash) {
    return res.status(409).json({
      error: 'Admin password has not been set up yet.',
    });
  }

  if (!verifyPassword(password, claimedAdminPasswordHash)) {
    return res.status(401).json({ error: 'Invalid admin password.' });
  }

  return res.json({ token: sessionManager.issueToken(), mode: 'claimed' });
});

app.post('/api/admin/logout', requireAdmin, (req, res) => {
  const token = extractBearerToken(req);
  sessionManager.revokeToken(token);
  res.json({ ok: true });
});

app.get('/api/admin/registrations', requireAdmin, async (_req, res) => {
  try {
    const remote = await callAppsScript('list');
    if (remote.configured) {
      if (!remote.data?.ok) {
        return res.status(502).json({
          error: remote.data?.error || 'Failed to load registrations from Google Sheet.',
        });
      }
      const rows = Array.isArray(remote.data.registrations)
        ? remote.data.registrations.map((row) => ({
            fullName: String(row.fullName ?? ''),
            mobileNumber: String(row.mobileNumber ?? ''),
          }))
        : [];
      return res.json({ mode: 'google-sheets', registrations: rows });
    }

    const rows = memoryStore.listForAdmin().map((row) => ({
      fullName: row.fullName,
      mobileNumber: row.mobileNumber,
    }));
    return res.json({ mode: 'preview', registrations: rows });
  } catch (err) {
    console.error('Admin list error:', err);
    return res.status(502).json({
      error: 'Unable to fetch registrations from Google Sheet.',
    });
  }
});

app.get('/api/admin/apps-script', requireAdmin, (_req, res) => {
  const scriptPath = path.join(__dirname, 'google-apps-script', 'Code.gs');
  try {
    const code = fs.readFileSync(scriptPath, 'utf8');
    res.json({ code });
  } catch {
    res.status(404).json({ error: 'Apps Script template not found.' });
  }
});

app.get('/hero.webp', (_req, res) => {
  res.sendFile(path.join(__dirname, 'hero.webp'));
});

app.get('/admin', (_req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

app.use((_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on http://0.0.0.0:${PORT}`);
});
