import { createHash } from 'node:crypto';
import { decryptStringAtRest, encryptStringAtRest, getEncryptionKeyInfo, isEncryptedEnvelope } from './security';

export const collections = ['users','workspaces','datasets','kpis','dashboards','anomalies',
  'recommendations','goals','scenarios','stories','reports','scheduledReports','notifications',
  'auditLogs','errorLogs'] as const;

export type Archive = { store: Record<string, any>; sessions: any[] };

export function validateStore(data: any) {
  if (!data || !Number.isFinite(data.usage?.aiRequestsCount)) throw Error('Invalid store: missing usage.');
  for (const name of collections) {
    if (!Array.isArray(data[name])) throw Error('Missing collection: ' + name);
    const ids = new Set<string>();
    for (const row of data[name]) {
      if (typeof row?.id !== 'string' || !row.id || ids.has(row.id)) throw Error('Invalid or duplicate ID in ' + name);
      ids.add(row.id);
    }
  }
  for (const u of data.users) {
    if (!u.email || !u.passwordHash || !u.passwordSalt) throw Error('Missing user credentials.');
  }
  for (const w of data.workspaces) {
    if (![w.members,w.invitations,w.activity].every(Array.isArray)) throw Error('Invalid workspace.');
  }
  for (const d of data.datasets) {
    if (![d.rows,d.originalRows,d.columns].every(Array.isArray)) throw Error('Invalid dataset.');
  }
}

export function validateArchive(a: Archive) {
  validateStore(a.store);
  if (!Array.isArray(a.sessions) || a.sessions.some(s => !s?.tokenHash || !s.userId || !Number.isFinite(s.createdAt)) ||
      new Set(a.sessions.map(s => s.tokenHash)).size !== a.sessions.length) throw Error('Invalid sessions.');
  return a;
}

function key() {
  const { key } = getEncryptionKeyInfo();
  if (!key) throw Error('Set DATA_ENCRYPTION_KEY before exporting or decrypting.');
  return key;
}

export function seal(a: Archive) {
  validateArchive(a);
  return encryptStringAtRest(JSON.stringify({ format: 'datara-full-v1', createdAt: new Date().toISOString(), ...a }), key());
}

export function decode(raw: string) {
  const value = JSON.parse(raw);
  return isEncryptedEnvelope(value) ? JSON.parse(decryptStringAtRest(value,key())) : value;
}

export function readArchive(raw: string, sessions?: string): Archive {
  const value = decode(raw);
  if (value?.format === 'datara-full-v1') return validateArchive({store:value.store, sessions:value.sessions});
  let store = value;
  if (value?.meta && value.checksumSha256) {
    const text = value.envelope ? decryptStringAtRest(value.envelope,key()) : JSON.stringify(value.data);
    if (createHash('sha256').update(text).digest('hex') !== value.checksumSha256) throw Error('Snapshot checksum mismatch.');
    store = JSON.parse(text);
  }
  if (!sessions) throw Error('Supply the matching sessions file or explicitly choose --without-sessions.');
  return validateArchive({store, sessions: decode(sessions)});
}
