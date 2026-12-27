export const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;
export const ENTRY_FEE = 1000;
export const ORGANIZER_WHATSAPP_NUMBER = '919213488440';
export const PRIZE_POOL = 30000;
export const INITIAL_PAYMENT_STATUS = 'Pending Verification';
export const ALLOWED_PAYMENT_STATUSES = [
  'Pending Verification',
  'Confirmed',
  'Rejected',
];

const ALLOWED_IMAGE_TYPES = new Map([
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

export const PLAYER_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9 ._-]{1,39}$/;
export const TRANSACTION_ID_PATTERN = /^[A-Za-z0-9._-]{6,64}$/;
export const UPI_ID_PATTERN = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z0-9]{2,64}$/;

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

export function normalizeDuplicateKey(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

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

  const teamName = String(input.teamName ?? input.squadName ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  const player1Name = formatPlayerName(input.player1Name ?? input.captainName);
  const mobileNumber = normalizePhone(input.mobileNumber ?? input.player1Number);
  const player2Name = formatPlayerName(input.player2Name);
  const mobileNumber2 = normalizePhone(
    input.mobileNumber2 ?? input.player2Number
  );
  const player3Name = formatPlayerName(input.player3Name);
  const player4Name = formatPlayerName(input.player4Name);

  if (teamName.length < 1 || teamName.length > 48) {
    return { valid: false, error: 'Team name must be 1 to 48 characters.' };
  }

  const requiredPlayers = [
    ['Player 1 (Captain)', player1Name],
    ['Player 2', player2Name],
    ['Player 3', player3Name],
    ['Player 4', player4Name],
  ];

  for (const [label, value] of requiredPlayers) {
    if (!PLAYER_NAME_PATTERN.test(value)) {
      return {
        valid: false,
        error: `${label} name must be 2 to 40 characters, start with a letter, and use letters, numbers, spaces, ., _, or -.`,
      };
    }
  }

  if (!/^[6-9][0-9]{9}$/.test(mobileNumber)) {
    return { valid: false, error: 'Enter a valid 10-digit Mobile Number 1.' };
  }

  if (!/^[6-9][0-9]{9}$/.test(mobileNumber2)) {
    return { valid: false, error: 'Enter a valid 10-digit Mobile Number 2.' };
  }

  return {
    valid: true,
    data: {
      teamName,
      captainName: player1Name,
      mobileNumber,
      mobileNumber2,
      player1Name,
      player2Name,
      player3Name,
      player4Name,
    },
  };
}

export function validateTransactionId(transactionId) {
  const cleanTx = String(transactionId ?? '').trim();
  if (!TRANSACTION_ID_PATTERN.test(cleanTx)) {
    return {
      valid: false,
      error:
        'Enter a valid Transaction ID / UTR (6 to 64 characters: letters, numbers, ., _, or -).',
    };
  }
  return { valid: true, value: cleanTx };
}

export function validateScreenshotFile(file) {
  if (!file || typeof file !== 'object') {
    return { valid: false, error: 'Please upload your payment screenshot.' };
  }

  const mimeType = String(file.type ?? file.mimeType ?? '').toLowerCase();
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

export function validateBase64ScreenshotPayload(payload) {
  if (!payload || typeof payload !== 'object') {
    return { valid: false, error: 'Please upload your payment screenshot.' };
  }

  const mimeType = String(payload.screenshotMimeType ?? '').toLowerCase().trim();
  if (!ALLOWED_IMAGE_TYPES.has(mimeType)) {
    return {
      valid: false,
      error: 'Payment screenshot must be a JPG, PNG, or WebP image.',
    };
  }

  const rawBase64 = String(payload.screenshotBase64 ?? '').trim();
  const base64Clean = rawBase64.replace(/^data:[^;]+;base64,/i, '');
  if (!base64Clean || !/^[A-Za-z0-9+/=]+$/.test(base64Clean)) {
    return { valid: false, error: 'Invalid screenshot image data.' };
  }

  const estimatedBytes = Math.floor((base64Clean.length * 3) / 4);
  if (estimatedBytes <= 0) {
    return { valid: false, error: 'Selected image file is empty.' };
  }
  if (estimatedBytes > MAX_SCREENSHOT_BYTES) {
    return { valid: false, error: 'Payment screenshot must be 5 MB or smaller.' };
  }

  const ext = ALLOWED_IMAGE_TYPES.get(mimeType);
  const safeName =
    String(payload.screenshotFileName ?? `screenshot.${ext}`)
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 80) || `screenshot.${ext}`;

  return {
    valid: true,
    mimeType,
    base64: base64Clean,
    fileName: safeName,
    estimatedBytes,
  };
}

export function generateRegistrationId(nowMs = Date.now(), randomSuffix = null) {
  const tsPart = Math.max(0, Math.floor(Number(nowMs) || Date.now()))
    .toString(36)
    .toUpperCase()
    .slice(-6);
  const suffix = (randomSuffix || Math.random().toString(36).slice(2, 6))
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  return `LION-${tsPart}-${suffix || '0000'}`;
}

export function buildSheetRegistrationPayload({
  registrationId = generateRegistrationId(),
  submittedAt = new Date().toISOString(),
  squadInput,
  transactionId,
  screenshot,
}) {
  const cleanId = String(registrationId ?? '').trim();
  if (!/^[a-zA-Z0-9_-]{6,64}$/.test(cleanId)) {
    return { ok: false, error: 'Invalid registration ID.' };
  }

  const squadCheck = validateSquadDetails(squadInput);
  if (!squadCheck.valid) {
    return { ok: false, error: squadCheck.error };
  }

  const txCheck = validateTransactionId(transactionId);
  if (!txCheck.valid) {
    return { ok: false, error: txCheck.error };
  }

  const shotCheck = validateBase64ScreenshotPayload(screenshot);
  if (!shotCheck.valid) {
    return { ok: false, error: shotCheck.error };
  }

  return {
    ok: true,
    payload: {
      registrationId: cleanId,
      submittedAt: String(submittedAt || new Date().toISOString()),
      ...squadCheck.data,
      entryFee: ENTRY_FEE,
      paymentStatus: INITIAL_PAYMENT_STATUS,
      transactionId: txCheck.value,
      screenshotBase64: shotCheck.base64,
      screenshotMimeType: shotCheck.mimeType,
      screenshotFileName: shotCheck.fileName,
    },
  };
}

export function validatePaymentConfigInput(input) {
  if (!input || typeof input !== 'object') {
    return { valid: false, error: 'Invalid payment configuration payload.' };
  }
  const upiId = String(input.upiId ?? '').trim();
  const qrImageUrl = String(input.qrImageUrl ?? '').trim();

  if (upiId && !UPI_ID_PATTERN.test(upiId)) {
    return {
      valid: false,
      error: 'Enter a valid UPI ID (e.g. lionesports@upi) or leave blank.',
    };
  }

  if (qrImageUrl) {
    let parsed;
    try {
      parsed = new URL(qrImageUrl);
    } catch {
      return { valid: false, error: 'QR image URL must be a valid https:// URL.' };
    }
    if (parsed.protocol !== 'https:') {
      return { valid: false, error: 'QR image URL must start with https://.' };
    }
  }

  return {
    valid: true,
    data: {
      upiId,
      qrImageUrl,
    },
  };
}

export function getDownloadFilename(registrationId, screenshotUrl, teamName) {
  const safeTeam =
    String(teamName ?? 'team')
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'team';
  const safeId = String(registrationId ?? 'reg').replace(/[^a-zA-Z0-9_-]/g, '');
  const extMatch = String(screenshotUrl ?? '')
    .toLowerCase()
    .match(/\.(jpg|jpeg|png|webp)(?:$|\?)/);
  const ext = extMatch ? extMatch[1] : 'png';
  return `${safeTeam}-${safeId}.${ext}`;
}

export function buildWhatsAppPaymentUrl(
  squad,
  { registrationId = '', transactionId = '' } = {}
) {
  const formattedFee = `₹${ENTRY_FEE.toLocaleString('en-IN')}`;
  const formattedPrize = `₹${PRIZE_POOL.toLocaleString('en-IN')}`;

  if (!squad || typeof squad !== 'object') {
    const fallbackLines = [
      '*Lion eSports — BGMI New Year Cup 2027*',
      `Entry Fee: ${formattedFee} | Prize Pool: ${formattedPrize}`,
      'Regarding BGMI Squad Tournament registration & payment.',
    ];
    return `https://wa.me/${ORGANIZER_WHATSAPP_NUMBER}?text=${encodeURIComponent(
      fallbackLines.join('\n')
    )}`;
  }

  const lines = [
    '*Lion eSports — BGMI New Year Cup 2027*',
    ...(registrationId ? [`Registration ID: ${registrationId}`] : []),
    `Team Name: ${squad.teamName}`,
    `Contacts: ${squad.mobileNumber}${squad.mobileNumber2 ? ` / ${squad.mobileNumber2}` : ''}`,
    `Entry Fee: ${formattedFee} | Prize Pool: ${formattedPrize}`,
    ...(transactionId ? [`Transaction ID: ${transactionId}`] : []),
    '',
    '*Squad Lineup:*',
    `1. ${squad.player1Name} (Captain)`,
    `2. ${squad.player2Name}`,
    `3. ${squad.player3Name}`,
    `4. ${squad.player4Name}`,
  ];

  return `https://wa.me/${ORGANIZER_WHATSAPP_NUMBER}?text=${encodeURIComponent(
    lines.join('\n')
  )}`;
}
