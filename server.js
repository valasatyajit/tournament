import express from 'express';
import fs from 'node:fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  createAdminSessionManager,
  createSheetsGateway,
} from './src/sheets-proxy.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const UPLOADS_DIR = path.join(__dirname, 'uploads');

const APPS_SCRIPT_URL =
  process.env.APPS_SCRIPT_URL ||
  'https://script.google.com/macros/s/AKfycbxUxmT7S96NhVQQb2xPXlFw7mWXBPOfn5wok44MRRVWClJSUGo-pknQ3qiBI_nRsS2z4g/exec';

const app = express();
app.set('trust proxy', true);
const PORT = Number(process.env.PORT) || 3000;

const adminSessions = createAdminSessionManager({
  envPasscode: process.env.ADMIN_PASSCODE || '',
});

const sheetsGateway = createSheetsGateway({
  appsScriptUrl: APPS_SCRIPT_URL,
  appsScriptSecret: process.env.APPS_SCRIPT_SECRET || '',
});

app.use(express.json({ limit: '8mb' }));

const SAFE_UPLOAD_EXT = new Map([
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

async function persistScreenshotFile(req, registrationId, base64, mimeType) {
  const ext = SAFE_UPLOAD_EXT.get(String(mimeType || '').toLowerCase());
  const cleanId = String(registrationId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!ext || cleanId.length < 6 || !base64) return '';

  await fs.mkdir(UPLOADS_DIR, { recursive: true });
  const fileName = `${cleanId}.${ext}`;
  const targetPath = path.join(UPLOADS_DIR, fileName);
  const buffer = Buffer.from(base64, 'base64');
  await fs.writeFile(targetPath, buffer);

  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim();
  const host = req.get('host');
  return host ? `${proto}://${host}/uploads/${fileName}` : `/uploads/${fileName}`;
}

function requireAdmin(req, res, next) {
  const token = adminSessions.verifyToken(req.headers.authorization);
  if (!token) {
    return res.status(401).json({
      ok: false,
      error: 'Admin session expired or unauthorized. Please sign in again.',
    });
  }
  req.adminToken = token;
  return next();
}

app.get('/api/payment-config', async (_req, res) => {
  const result = await sheetsGateway.getPaymentConfig();
  return res.status(result.status).json(result);
});

app.post('/api/register', async (req, res) => {
  const result = await sheetsGateway.registerSquad(req.body, {
    resolveScreenshotUrl: async ({ registrationId, screenshotBase64, screenshotMimeType }) => {
      if (req.body?.screenshotUrl) {
        return String(req.body.screenshotUrl).trim();
      }
      return persistScreenshotFile(req, registrationId, screenshotBase64, screenshotMimeType);
    },
  });

  if (!result.ok) {
    return res.status(result.status).json({
      ok: false,
      code: result.code || 'REGISTRATION_ERROR',
      error: result.error,
    });
  }
  return res.status(result.status).json({
    ok: true,
    ...result.data,
  });
});

app.get('/api/admin/auth-status', (_req, res) => {
  return res.json({ ok: true, ...adminSessions.getAuthStatus() });
});

app.post('/api/admin/bootstrap', (req, res) => {
  const result = adminSessions.bootstrap(req.body?.passcode);
  if (!result.ok) {
    return res.status(result.status).json({ ok: false, error: result.error });
  }
  return res.status(201).json({ ok: true, token: result.token });
});

app.post('/api/admin/login', (req, res) => {
  const result = adminSessions.login(req.body?.passcode);
  if (!result.ok) {
    return res.status(result.status).json({ ok: false, error: result.error });
  }
  return res.json({ ok: true, token: result.token });
});

app.post('/api/admin/logout', (req, res) => {
  adminSessions.logout(req.headers.authorization);
  return res.json({ ok: true });
});

app.get('/api/admin/registrations', requireAdmin, async (_req, res) => {
  const result = await sheetsGateway.listRegistrations();
  if (!result.ok) {
    return res.status(result.status).json({ ok: false, error: result.error });
  }
  return res.json({ ok: true, registrations: result.data });
});

app.patch(
  '/api/admin/registrations/:registrationId',
  requireAdmin,
  async (req, res) => {
    const result = await sheetsGateway.updateRegistrationStatus(
      req.params.registrationId,
      req.body?.paymentStatus
    );
    if (!result.ok) {
      return res.status(result.status).json({ ok: false, error: result.error });
    }
    return res.json({ ok: true, ...result.data });
  }
);

app.put('/api/admin/payment-config', requireAdmin, async (req, res) => {
  const result = await sheetsGateway.updatePaymentConfig(req.body);
  if (!result.ok) {
    return res.status(result.status).json({ ok: false, error: result.error });
  }
  return res.json({ ok: true, config: result.data?.config || {} });
});

app.get('/uploads/:filename', (req, res) => {
  const filename = String(req.params.filename || '');
  if (!/^[a-zA-Z0-9_-]+\.(jpg|png|webp)$/.test(filename)) {
    return res.status(404).end();
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.sendFile(path.join(UPLOADS_DIR, filename), (err) => {
    if (err && !res.headersSent) {
      res.status(404).end();
    }
  });
});

app.get('/hero.webp', (_req, res) => {
  res.sendFile(path.join(__dirname, 'hero.webp'));
});

app.use('/src', express.static(path.join(__dirname, 'src')));
app.use('/assets', express.static(path.join(__dirname, 'public', 'assets')));

app.get(['/organizer', '/admin'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'organizer.html'));
});

app.use((_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on http://0.0.0.0:${PORT}`);
});
