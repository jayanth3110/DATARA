import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { BackupRecord } from '../src/types/datara';
import {
  decryptStringAtRest,
  encryptStringAtRest,
  getEncryptionKeyInfo,
  isEncryptedEnvelope,
  type EncryptedEnvelope,
} from './security';

interface BackupPayloadWrapper {
  meta: Omit<BackupRecord, 'sizeBytes' | 'checksumSha256'>;
  data: unknown;
}

const MAX_RETAINED_BACKUPS = 15;

export function getBackupsDir(dataDir: string): string {
  return path.resolve(dataDir, 'backups');
}

function resolveSafeBackupPath(backupsDir: string, filename: string): string {
  const safeName = path.basename(filename);
  const resolved = path.resolve(backupsDir, safeName);
  if (!resolved.startsWith(backupsDir + path.sep)) {
    throw new Error('Invalid backup file path.');
  }
  return resolved;
}

function countStoreEntities(storeData: Record<string, unknown>): BackupRecord['recordCounts'] {
  const arrLen = (k: string) => (Array.isArray(storeData[k]) ? (storeData[k] as unknown[]).length : 0);
  return {
    users: arrLen('users'),
    workspaces: arrLen('workspaces'),
    datasets: arrLen('datasets'),
    dashboards: arrLen('dashboards'),
    reports: arrLen('reports'),
  };
}

export function createBackupSnapshot(
  dataDir: string,
  storeData: Record<string, unknown>,
  reason = 'manual'
): BackupRecord {
  const backupsDir = getBackupsDir(dataDir);
  if (!fs.existsSync(backupsDir)) {
    fs.mkdirSync(backupsDir, { recursive: true });
  }

  const now = new Date();
  const id = `bak_${now.getTime()}_${crypto.randomBytes(4).toString('hex')}`;
  const { configured, key } = getEncryptionKeyInfo();
  const ext = configured ? 'enc.json' : 'json';
  const filename = `${id}.${ext}`;
  const filePath = resolveSafeBackupPath(backupsDir, filename);

  const counts = countStoreEntities(storeData);
  const serializedData = JSON.stringify(storeData);
  const checksumSha256 = crypto.createHash('sha256').update(serializedData, 'utf8').digest('hex');

  const wrapper: BackupPayloadWrapper = {
    meta: {
      id,
      filename,
      createdAt: now.toISOString(),
      reason,
      encrypted: configured,
      recordCounts: counts,
    },
    data: storeData,
  };

  let diskPayload: unknown = { ...wrapper, checksumSha256 };
  if (configured && key) {
    const envelope = encryptStringAtRest(serializedData, key);
    diskPayload = {
      meta: wrapper.meta,
      checksumSha256,
      envelope,
    };
  }

  const rawOut = JSON.stringify(diskPayload);
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, rawOut, 'utf8');
  fs.renameSync(tmpPath, filePath);

  const stat = fs.statSync(filePath);
  pruneOldBackups(backupsDir);

  return {
    ...wrapper.meta,
    sizeBytes: stat.size,
    checksumSha256,
  };
}

function pruneOldBackups(backupsDir: string): void {
  const records = listBackups(path.dirname(backupsDir));
  if (records.length <= MAX_RETAINED_BACKUPS) return;
  const toDelete = records.slice(MAX_RETAINED_BACKUPS);
  for (const old of toDelete) {
    try {
      const target = resolveSafeBackupPath(backupsDir, old.filename);
      if (fs.existsSync(target)) fs.unlinkSync(target);
    } catch {
      // ignore prune error
    }
  }
}

export function listBackups(dataDir: string): BackupRecord[] {
  const backupsDir = getBackupsDir(dataDir);
  if (!fs.existsSync(backupsDir)) return [];
  const files = fs.readdirSync(backupsDir).filter((f) => f.endsWith('.json'));
  const records: BackupRecord[] = [];
  for (const file of files) {
    try {
      const fullPath = resolveSafeBackupPath(backupsDir, file);
      const stat = fs.statSync(fullPath);
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as {
        meta?: Omit<BackupRecord, 'sizeBytes' | 'checksumSha256'>;
        checksumSha256?: string;
      };
      if (parsed?.meta?.id && parsed.checksumSha256) {
        records.push({
          ...parsed.meta,
          filename: file,
          sizeBytes: stat.size,
          checksumSha256: parsed.checksumSha256,
        });
      }
    } catch {
      // skip unreadable backup entry
    }
  }
  return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function verifyAndReadBackup(
  dataDir: string,
  backupIdOrFilename: string
): {
  record: BackupRecord;
  data: Record<string, unknown>;
  checksumVerified: boolean;
} {
  const backups = listBackups(dataDir);
  const match = backups.find((b) => b.id === backupIdOrFilename || b.filename === backupIdOrFilename);
  if (!match) {
    throw new Error('Backup snapshot not found.');
  }
  const backupsDir = getBackupsDir(dataDir);
  const filePath = resolveSafeBackupPath(backupsDir, match.filename);
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
    meta: Omit<BackupRecord, 'sizeBytes' | 'checksumSha256'>;
    checksumSha256: string;
    envelope?: EncryptedEnvelope;
    data?: Record<string, unknown>;
  };

  let storeJsonString = '';
  let parsedData: Record<string, unknown>;

  if (raw.envelope && isEncryptedEnvelope(raw.envelope)) {
    const { configured, key } = getEncryptionKeyInfo();
    if (!configured || !key) {
      throw new Error('DATA_ENCRYPTION_KEY is required to decrypt this encrypted backup snapshot.');
    }
    storeJsonString = decryptStringAtRest(raw.envelope, key);
    parsedData = JSON.parse(storeJsonString) as Record<string, unknown>;
  } else if (raw.data && typeof raw.data === 'object') {
    storeJsonString = JSON.stringify(raw.data);
    parsedData = raw.data;
  } else {
    throw new Error('Backup snapshot payload is invalid.');
  }

  const computedChecksum = crypto.createHash('sha256').update(storeJsonString, 'utf8').digest('hex');
  if (computedChecksum !== raw.checksumSha256) {
    throw new Error('Backup integrity check failed: SHA-256 checksum mismatch.');
  }

  if (!Array.isArray(parsedData.users) || !Array.isArray(parsedData.workspaces) || !Array.isArray(parsedData.datasets)) {
    throw new Error('Backup schema validation failed: missing core collections.');
  }

  return {
    record: match,
    data: parsedData,
    checksumVerified: true,
  };
}
