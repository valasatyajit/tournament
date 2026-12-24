const ALLOWED_SCRIPT_HOSTS = new Set([
  'script.google.com',
  'script.googleusercontent.com',
]);

export function normalizeEmail(email) {
  return String(email ?? '').trim().toLowerCase();
}

export function normalizeMobile(mobile) {
  const digits = String(mobile ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

export function formatRegistrationNumber(sequenceNumber) {
  const num = Number(sequenceNumber);
  if (!Number.isInteger(num) || num < 1) {
    throw new Error('Sequence number must be a positive integer');
  }
  return `LEC-2027-${String(num).padStart(4, '0')}`;
}

export function validateRegistrationInput(input) {
  if (!input || typeof input !== 'object') {
    return { valid: false, error: 'Invalid registration payload.' };
  }

  const fullName = String(input.fullName ?? '').trim();
  const email = normalizeEmail(input.email);
  const mobileNumber = normalizeMobile(input.mobileNumber);

  if (fullName.length < 2 || fullName.length > 80) {
    return {
      valid: false,
      error: 'Please enter a valid full name (2 to 80 characters).',
    };
  }

  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!email || email.length > 120 || !emailPattern.test(email)) {
    return {
      valid: false,
      error: 'Please enter a valid email address.',
    };
  }

  if (!/^[6-9][0-9]{9}$/.test(mobileNumber)) {
    return {
      valid: false,
      error: 'Please enter a valid 10-digit mobile number starting with 6-9.',
    };
  }

  return {
    valid: true,
    data: {
      fullName,
      email,
      mobileNumber,
    },
  };
}

export function findDuplicateRegistration(existingRows, candidate) {
  const targetEmail = normalizeEmail(candidate.email);
  const targetMobile = normalizeMobile(candidate.mobileNumber);

  return existingRows.find((row) => {
    const rowEmail = normalizeEmail(row.email);
    const rowMobile = normalizeMobile(row.mobileNumber);
    return (
      (targetEmail && rowEmail === targetEmail) ||
      (targetMobile && rowMobile === targetMobile)
    );
  }) || null;
}

export function validateAppsScriptUrl(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) {
    return { valid: false, reason: 'empty' };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'invalid_url' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: 'insecure_protocol' };
  }

  if (!ALLOWED_SCRIPT_HOSTS.has(parsed.hostname)) {
    return { valid: false, reason: 'disallowed_host' };
  }

  return { valid: true, url: parsed.toString() };
}

export function createMemoryRegistrationStore(initialRows = []) {
  const rows = initialRows.map((row) => ({ ...row }));

  return {
    register(input, now = new Date()) {
      const validation = validateRegistrationInput(input);
      if (!validation.valid) {
        return { ok: false, status: 400, error: validation.error };
      }

      const duplicate = findDuplicateRegistration(rows, validation.data);
      if (duplicate) {
        return {
          ok: false,
          status: 409,
          duplicate: true,
          error: 'A registration with this email address or mobile number already exists.',
        };
      }

      const record = {
        registrationNumber: formatRegistrationNumber(rows.length + 1),
        fullName: validation.data.fullName,
        email: validation.data.email,
        mobileNumber: validation.data.mobileNumber,
        registeredAt: now.toISOString(),
      };

      rows.push(record);
      return { ok: true, status: 201, registration: { ...record } };
    },

    listForAdmin() {
      return rows.map((row) => ({
        registrationNumber: row.registrationNumber,
        fullName: row.fullName,
        mobileNumber: row.mobileNumber,
        registeredAt: row.registeredAt,
      }));
    },
  };
}
