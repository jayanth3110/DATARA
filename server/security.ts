import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { DataRow, Dataset } from '../src/types/datara';

export interface EncryptedEnvelope {
  encrypted: true;
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  ciphertext: string;
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

let cachedSecretKey: { secret: string; key: Buffer } | null = null;

export function getEncryptionKeyInfo(): { configured: boolean; key: Buffer | null } {
  const secret = (process.env.DATA_ENCRYPTION_KEY ?? '').trim();
  if (!secret || secret.length < 16) {
    cachedSecretKey = null;
    return { configured: false, key: null };
  }
  if (cachedSecretKey && cachedSecretKey.secret === secret) {
    return { configured: true, key: cachedSecretKey.key };
  }
  const key = crypto.scryptSync(secret, 'datara-at-rest-v1-salt', 32);
  cachedSecretKey = { secret, key };
  return { configured: true, key };
}

export function encryptStringAtRest(plaintext: string, key: Buffer): EncryptedEnvelope {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    encrypted: true,
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

export function decryptStringAtRest(envelope: EncryptedEnvelope, key: Buffer): string {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(envelope.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function isEncryptedEnvelope(value: unknown): value is EncryptedEnvelope {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    v.encrypted === true &&
    v.alg === 'aes-256-gcm' &&
    typeof v.iv === 'string' &&
    typeof v.tag === 'string' &&
    typeof v.ciphertext === 'string'
  );
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateSecureToken(bytes = 16): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function isValidTimezone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz.trim() || tz.length > 80) return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz.trim() });
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimezone(tz: unknown, fallback = 'Asia/Kolkata'): string {
  return isValidTimezone(tz) ? tz.trim() : fallback;
}

export function sanitizeRowObject(raw: unknown): DataRow {
  const clean: DataRow = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clean;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (UNSAFE_KEYS.has(k)) continue;
    if (v === null || v === undefined || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      clean[k] = v ?? null;
    } else {
      clean[k] = String(v);
    }
  }
  return clean;
}

export function sanitizeDatasetInput(raw: Dataset): Dataset {
  const safeColumns = (Array.isArray(raw.columns) ? raw.columns : [])
    .filter((c) => c && typeof c.name === 'string' && !UNSAFE_KEYS.has(c.name))
    .slice(0, 250);
  const safeOrigCols = (Array.isArray(raw.originalColumns) ? raw.originalColumns : safeColumns)
    .filter((c) => c && typeof c.name === 'string' && !UNSAFE_KEYS.has(c.name))
    .slice(0, 250);
  const safeRows = (Array.isArray(raw.rows) ? raw.rows : []).slice(0, 100000).map(sanitizeRowObject);
  const safeOrigRows = (Array.isArray(raw.originalRows) ? raw.originalRows : safeRows)
    .slice(0, 100000)
    .map(sanitizeRowObject);
  const safeCleanedCols = Array.isArray(raw.cleanedColumns)
    ? raw.cleanedColumns.filter((c) => c && typeof c.name === 'string' && !UNSAFE_KEYS.has(c.name)).slice(0, 250)
    : undefined;
  const safeCleanedRows = Array.isArray(raw.cleanedRows)
    ? raw.cleanedRows.slice(0, 100000).map(sanitizeRowObject)
    : undefined;

  return {
    ...raw,
    name: String(raw.name ?? 'Untitled Dataset').trim().slice(0, 140),
    originalFilename: String(raw.originalFilename ?? 'upload.csv').trim().slice(0, 200),
    columns: safeColumns,
    rows: safeRows,
    originalColumns: safeOrigCols,
    originalRows: safeOrigRows,
    cleanedColumns: safeCleanedCols,
    cleanedRows: safeCleanedRows,
    cleaningHistory: Array.isArray(raw.cleaningHistory) ? raw.cleaningHistory.slice(0, 200) : [],
  };
}

export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  next();
}

export function createRateLimiter(opts: {
  windowMs: number;
  max: number;
  message: string;
  keyGenerator?: (req: Request) => string;
}) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = opts.keyGenerator ? opts.keyGenerator(req) : req.ip || 'unknown';
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + opts.windowMs });
      if (buckets.size > 5000) {
        for (const [k, v] of buckets.entries()) {
          if (v.resetAt <= now) buckets.delete(k);
        }
      }
      next();
      return;
    }

    existing.count += 1;
    if (existing.count > opts.max) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({ error: opts.message });
      return;
    }
    next();
  };
}

export function sanitizePublicError(err: unknown): string {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : 'Internal server error.';
  // Strip any file system paths or key strings from client error output
  return msg
    .replace(/\/[^\s:]+\.(ts|js|json)/g, '[internal]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[redacted]')
    .slice(0, 320);
}
