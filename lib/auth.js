import crypto from 'crypto';

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest();
}

export function hashPassword(password) {
  const raw = String(password ?? '');
  if (raw.length < 8) {
    throw new Error('Password must be at least 8 characters long');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(raw, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string' || !storedHash.includes(':')) {
    return false;
  }
  const [salt, hexKey] = storedHash.split(':');
  if (!salt || !hexKey) {
    return false;
  }
  const keyBuffer = Buffer.from(hexKey, 'hex');
  const derivedBuffer = crypto.scryptSync(String(password ?? ''), salt, 64);
  if (keyBuffer.length !== derivedBuffer.length) {
    return false;
  }
  return crypto.timingSafeEqual(keyBuffer, derivedBuffer);
}

export function verifyEnvPasscode(submitted, expected) {
  if (!expected || typeof expected !== 'string') {
    return false;
  }
  return crypto.timingSafeEqual(sha256(submitted ?? ''), sha256(expected));
}

export function createSessionManager(secretInput) {
  const secret = secretInput && String(secretInput).length >= 16
    ? String(secretInput)
    : crypto.randomBytes(32).toString('hex');
  const revokedIds = new Set();

  function sign(payloadB64) {
    return crypto
      .createHmac('sha256', secret)
      .update(payloadB64)
      .digest('base64url');
  }

  return {
    issueToken(ttlMs = 8 * 60 * 60 * 1000) {
      const payload = {
        role: 'admin',
        jti: crypto.randomBytes(16).toString('hex'),
        exp: Date.now() + ttlMs,
      };
      const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
      const signature = sign(payloadB64);
      return `${payloadB64}.${signature}`;
    },

    verifyToken(token) {
      if (!token || typeof token !== 'string') {
        return { valid: false };
      }
      const parts = token.split('.');
      if (parts.length !== 2) {
        return { valid: false };
      }
      const [payloadB64, sig] = parts;
      const expectedSig = sign(payloadB64);

      const sigBuf = Buffer.from(sig);
      const expectedBuf = Buffer.from(expectedSig);
      if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
        return { valid: false };
      }

      let payload;
      try {
        payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
      } catch {
        return { valid: false };
      }

      if (!payload || payload.role !== 'admin' || !payload.jti || typeof payload.exp !== 'number') {
        return { valid: false };
      }

      if (Date.now() > payload.exp || revokedIds.has(payload.jti)) {
        return { valid: false };
      }

      return { valid: true, payload };
    },

    revokeToken(token) {
      const result = this.verifyToken(token);
      if (result.valid) {
        revokedIds.add(result.payload.jti);
      }
    },
  };
}
