export const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;
export const ENTRY_FEE = 1000;

const ALLOWED_IMAGE_TYPES = new Map([
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

export function normalizePhone(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

export const PLAYER_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9 ._-]{1,39}$/;

export function formatPlayerName(name) {
  const collapsed = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  if (collapsed === collapsed.toLowerCase()) {
    return collapsed
      .split(' ')
      .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ''))
      .join(' ');
  }
  return collapsed;
}

export function validateSquadDetails(input) {
  if (!input || typeof input !== 'object') {
    return { valid: false, error: 'Please fill out the squad details.' };
  }

  const squadName = String(input.squadName ?? '').replace(/\s+/g, ' ').trim();
  const player1Name = formatPlayerName(input.player1Name);
  const player1Number = normalizePhone(input.player1Number);
  const player2Name = formatPlayerName(input.player2Name);
  const player2Number = normalizePhone(input.player2Number);
  const player3Name = formatPlayerName(input.player3Name);
  const player4Name = formatPlayerName(input.player4Name);

  if (squadName.length < 1 || squadName.length > 48) {
    return { valid: false, error: 'Squad name must be 1 to 48 characters.' };
  }

  const names = [
    ['Player 1 (leader)', player1Name],
    ['Player 2', player2Name],
    ['Player 3', player3Name],
    ['Player 4', player4Name],
  ];
  for (const [label, value] of names) {
    if (!PLAYER_NAME_PATTERN.test(value)) {
      return {
        valid: false,
        error: `${label} name must be 2 to 40 characters, start with a letter, and use letters, numbers, spaces, ., _, or -.`,
      };
    }
  }

  if (!/^[6-9][0-9]{9}$/.test(player1Number)) {
    return { valid: false, error: 'Enter a valid 10-digit IGL WhatsApp number.' };
  }
  if (!/^[6-9][0-9]{9}$/.test(player2Number)) {
    return { valid: false, error: 'Enter a valid 10-digit Player 2 WhatsApp number.' };
  }

  return {
    valid: true,
    data: {
      squadName,
      player1Name,
      player1Number,
      player2Name,
      player2Number,
      player3Name,
      player4Name,
    },
  };
}

export function validateScreenshotFile(file) {
  if (!file || typeof file !== 'object') {
    return { valid: false, error: 'Please upload your payment screenshot.' };
  }

  const mimeType = String(file.type ?? '').toLowerCase();
  if (!ALLOWED_IMAGE_TYPES.has(mimeType)) {
    return {
      valid: false,
      error: 'Payment screenshot must be a JPG, PNG, or WebP image.',
    };
  }

  const size = Number(file.size ?? 0);
  if (!Number.isFinite(size) || size <= 0) {
    return { valid: false, error: 'Selected image file is empty.' };
  }
  if (size > MAX_SCREENSHOT_BYTES) {
    return {
      valid: false,
      error: 'Payment screenshot must be 5 MB or smaller.',
    };
  }

  return {
    valid: true,
    ext: ALLOWED_IMAGE_TYPES.get(mimeType),
    mimeType,
  };
}

export function buildStoragePath(registrationId, fileName, mimeType) {
  const cleanId = String(registrationId ?? '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (cleanId.length < 6) {
    throw new Error('Invalid registration ID for storage path.');
  }

  const normalizedMime = String(mimeType ?? '').toLowerCase();
  let ext = ALLOWED_IMAGE_TYPES.get(normalizedMime);
  if (!ext && typeof fileName === 'string') {
    const match = fileName.toLowerCase().match(/\.(jpg|jpeg|png|webp)$/);
    if (match) {
      ext = match[1];
    }
  }
  if (!ext) {
    ext = 'jpg';
  }

  return `payment-screenshots/${cleanId}/screenshot.${ext}`;
}

export function buildStorageCanonicalUrl(storageBucket, storagePath) {
  const bucket = String(storageBucket ?? '').trim();
  const path = String(storagePath ?? '').trim();
  if (!bucket || !path) {
    throw new Error('Storage bucket and path are required.');
  }
  return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media`;
}

export function buildRegistrationPayload({
  registrationId,
  squadInput,
  screenshotUrl = '',
  storagePath = '',
  createdAtValue,
}) {
  const cleanId = String(registrationId ?? '').trim();
  if (!/^[a-zA-Z0-9_-]{6,128}$/.test(cleanId)) {
    return { ok: false, error: 'Invalid registration ID.' };
  }

  const squadCheck = validateSquadDetails(squadInput);
  if (!squadCheck.valid) {
    return { ok: false, error: squadCheck.error };
  }

  const payload = {
    registrationId: cleanId,
    userName: squadCheck.data.player1Name,
    mobileNumber: squadCheck.data.player1Number,
    ...squadCheck.data,
    entryFee: ENTRY_FEE,
    status: 'submitted',
    createdAt: createdAtValue,
  };

  const url = String(screenshotUrl ?? '').trim();
  const path = String(storagePath ?? '').trim();
  if (url || path) {
    if (!/^https:\/\/firebasestorage\.googleapis\.com\/.+$/.test(url) || url.length > 2048) {
      return { ok: false, error: 'Invalid Firebase Storage screenshot URL.' };
    }
    if (
      path.length < 10 ||
      path.length > 300 ||
      !path.startsWith(`payment-screenshots/${cleanId}/`)
    ) {
      return { ok: false, error: 'Invalid Firebase Storage path.' };
    }
    payload.screenshotUrl = url;
    payload.storagePath = path;
  }

  return {
    ok: true,
    payload,
  };
}

export function generateRegistrationId(nowMs = Date.now(), randomSuffix = null) {
  const suffix =
    randomSuffix ||
    Math.random().toString(36).slice(2, 8);
  return `reg_${nowMs}_${suffix}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function getDownloadFilename(registrationId, storagePath, squadName) {
  const safeSquad = String(squadName ?? 'squad')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'squad';
  const safeId = String(registrationId ?? 'reg').replace(/[^a-zA-Z0-9_-]/g, '');
  const extMatch = String(storagePath ?? '').toLowerCase().match(/\.(jpg|jpeg|png|webp)$/);
  const ext = extMatch ? extMatch[1] : 'jpg';
  return `${safeSquad}-${safeId}.${ext}`;
}

export const ORGANIZER_WHATSAPP_NUMBER = '919213488440';
export const SCANNER_ASSET_PATH = '/assets/aistudio/Lion-eSports-UPI_c9756e6c.png';
export const PRIZE_POOL = 30000;

export function buildWhatsAppPaymentUrl(
  squad,
  { registrationId = '', origin = '' } = {}
) {
  const cleanOrigin = String(origin ?? '').replace(/\/+$/, '');
  const scannerUrl = cleanOrigin ? `${cleanOrigin}${SCANNER_ASSET_PATH}` : SCANNER_ASSET_PATH;
  const formattedFee = `₹${ENTRY_FEE.toLocaleString('en-IN')}`;
  const formattedPrize = `₹${PRIZE_POOL.toLocaleString('en-IN')}`;

  if (!squad || typeof squad !== 'object') {
    const fallbackLines = [
      '*Lion eSports — BGMI New Year Cup 2027*',
      `Entry Fee (Price): ${formattedFee} | Prize Pool: ${formattedPrize}`,
      `UPI Payment Scanner: ${scannerUrl}`,
      'Please share registration & payment confirmation details.',
    ];
    return `https://wa.me/${ORGANIZER_WHATSAPP_NUMBER}?text=${encodeURIComponent(fallbackLines.join('\n'))}`;
  }

  const lines = [
    '*Lion eSports — BGMI New Year Cup 2027*',
    ...(registrationId ? [`Registration ID: ${registrationId}`] : []),
    `Squad Name: ${squad.squadName}`,
    `Entry Fee (Price): ${formattedFee} | Prize Pool: ${formattedPrize}`,
    '',
    '*Squad Lineup:*',
    `1. ${squad.player1Name} (IGL: ${squad.player1Number})`,
    `2. ${squad.player2Name} (${squad.player2Number})`,
    `3. ${squad.player3Name}`,
    `4. ${squad.player4Name}`,
    '',
    `UPI Payment Scanner: ${scannerUrl}`,
    'Please share/confirm our squad payment for registration.',
  ];

  return `https://wa.me/${ORGANIZER_WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join('\n'))}`;
}
