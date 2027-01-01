import 'dotenv/config';
import { compileReports, scheduleConfig } from './server/reports';
import { AsyncLocalStorage } from 'node:async_hooks';
import { seal, validateStore, type Archive } from './server/archive';
import { connect, readState, writeState, transaction, Conflict } from './server/postgres';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import type {
  AIAnalystMessage,
  AnomalyRecord,
  AppNotification,
  AuditLogEntry,
  Dashboard,
  DashboardStory,
  Dataset,
  KPIDefinition,
  KPIGoal,
  PlatformOverviewResponse,
  PlatformUserDetailResponse,
  PlatformUserSummary,
  PlatformWorkspaceSummary,
  RecommendationRecord,
  SavedReport,
  ScheduledReportConfig,
  ServerErrorLog,
  UserAccount,
  WhatIfScenario,
  Workspace,
  WorkspaceRole,
} from './src/types/datara';
import {
  buildProvenance,
  calculateKPI,
  computeAggregation,
  computeComparison,
  computeCorrelationMatrix,
  computeForecast,
  detectAnomalies,
  evaluateDataQuality,
  evaluateGoalProgress,
  formatValue,
  generateDeterministicRecommendations,
  makeId,
  profileDataset,
} from './src/engine/analyticsEngine';
import { buildSeedData } from './src/engine/seedData';
import {
  createRateLimiter,
  decryptStringAtRest,
  encryptStringAtRest,
  generateSecureToken,
  getEncryptionKeyInfo,
  hashSessionToken,
  isEncryptedEnvelope,
  normalizeTimezone,
  sanitizeDatasetInput,
  sanitizePublicError,
  securityHeadersMiddleware,
} from './server/security';
import {
  createBackupSnapshot,
  listBackups,
  verifyAndReadBackup,
} from './server/backupManager';

interface StoredUser extends UserAccount {
  passwordHash: string;
  passwordSalt: string;
}

interface SessionRecord {
  tokenHash: string;
  userId: string;
  impersonatorUserId?: string;
  createdAt: number;
}

interface OTPRecord {
  email: string;
  code: string;
  expiresAt: number;
  attempts: number;
}

interface DataraStore {
  users: StoredUser[];
  workspaces: Workspace[];
  datasets: Dataset[];
  kpis: KPIDefinition[];
  dashboards: Dashboard[];
  anomalies: AnomalyRecord[];
  recommendations: RecommendationRecord[];
  goals: KPIGoal[];
  scenarios: WhatIfScenario[];
  stories: DashboardStory[];
  reports: SavedReport[];
  scheduledReports: ScheduledReportConfig[];
  notifications: AppNotification[];
  auditLogs: AuditLogEntry[];
  errorLogs: ServerErrorLog[];
  platformOwnerUserId?: string;
  usage: {
    aiRequestsCount: number;
  };
}

const DATA_DIR = path.resolve(process.env.DATARA_DATA_DIR || path.resolve(process.cwd(), 'data'));
const STORE_PATH = path.resolve(DATA_DIR, 'datara-store.json');
const SESSIONS_PATH = path.resolve(DATA_DIR, 'datara-sessions.json');
const SESSION_COOKIE_NAME = 'datara_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PORT = Number(process.env.PORT ?? 3000);
const DEMO_WORKSPACE_ID = 'ws_datara_exec';
const DEMO_USER_IDS = new Set(['usr_owner', 'usr_analyst', 'usr_viewer']);

const PLAN_LIMITS: Record<
  Workspace['plan'],
  { datasets: number; members: number; aiRequests: number; dashboards: number; storageMb: number }
> = {
  Free: { datasets: 3, members: 2, aiRequests: 50, dashboards: 2, storageMb: 25 },
  Pro: { datasets: 25, members: 15, aiRequests: 1000, dashboards: 20, storageMb: 500 },
  Business: { datasets: 250, members: 100, aiRequests: 10000, dashboards: 200, storageMb: 5000 },
};

const provider = process.env.DATABASE_PROVIDER || 'json';
if (!['json','postgres'].includes(provider)) throw Error('Invalid DATABASE_PROVIDER');
const pool = provider === 'postgres' ? connect() : undefined;
type Context = { store: DataraStore; sessions: Map<string, SessionRecord>; dirty: boolean };
const requestState = new AsyncLocalStorage<Context>();
const localSessions = new Map<string, SessionRecord>();
function currentSessions() { return requestState.getStore()?.sessions ?? localSessions; }
const otpStore = new Map<string, OTPRecord>();
const loginFailures = new Map<string, { count: number; lockUntil: number }>();

function loadSessions(): void {
  try {
    if (!fs.existsSync(SESSIONS_PATH)) return;
    const rawText = fs.readFileSync(SESSIONS_PATH, 'utf8');
    const parsedUnknown = JSON.parse(rawText) as unknown;
    let list: Array<SessionRecord & { token?: string }> = [];
    if (isEncryptedEnvelope(parsedUnknown)) {
      const { configured, key } = getEncryptionKeyInfo();
      if (!configured || !key) throw Error('Missing session decryption key');
      list = JSON.parse(decryptStringAtRest(parsedUnknown, key)) as Array<SessionRecord & { token?: string }>;
    } else if (Array.isArray(parsedUnknown)) {
      list = parsedUnknown as Array<SessionRecord & { token?: string }>;
    } else throw Error('Invalid session file');
    if (!Array.isArray(list) || list.some(s => !s?.userId || !(s.tokenHash || s.token) || !Number.isFinite(s.createdAt))) throw Error('Invalid sessions');
    const now = Date.now();
    let sawPlaintext = false;
    if (Array.isArray(parsedUnknown)) sawPlaintext = true;
    for (const s of list) {
      const tokenHash = s?.tokenHash || (s?.token ? hashSessionToken(s.token) : '');
      if (tokenHash && s?.userId && now - s.createdAt < SESSION_TTL_MS) {
        currentSessions().set(tokenHash, {
          tokenHash,
          userId: s.userId,
          impersonatorUserId: s.impersonatorUserId,
          createdAt: s.createdAt,
        });
      }
    }
    if (sawPlaintext && getEncryptionKeyInfo().configured) {
      saveSessions();
    }
  } catch {
    throw Error('Unreadable sessions. Check encryption key and restore a verified copy.');
  }

}

function saveSessions(): void {
  if (pool) { requestState.getStore()!.dirty = true; return; }
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const now = Date.now();
    const active = Array.from(currentSessions().values()).filter((s) => now - s.createdAt < SESSION_TTL_MS);
    const serialized = JSON.stringify(active);
    const { configured, key } = getEncryptionKeyInfo();
    const diskText = configured && key ? JSON.stringify(encryptStringAtRest(serialized, key)) : serialized;
    const tmpPath = `${SESSIONS_PATH}.${process.pid}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmpPath, diskText, 'utf8');
    fs.renameSync(tmpPath, SESSIONS_PATH);
  } catch (err) {
    throw err;
  }
}

function createSession(userId: string, impersonatorUserId?: string): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  currentSessions().set(tokenHash, { tokenHash, userId, impersonatorUserId, createdAt: Date.now() });
  saveSessions();
  return rawToken;
}

function revokeUserSessions(userId: string): void {
  let changed = false;
  for (const [k, s] of currentSessions().entries()) {
    if (s.userId === userId || s.impersonatorUserId === userId) {
      currentSessions().delete(k);
      changed = true;
    }
  }
  if (changed) saveSessions();
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase();
  if (proto === 'https') return true;
  const origin = String(req.headers.origin ?? '').toLowerCase();
  if (origin.startsWith('https://')) return true;
  const referer = String(req.headers.referer ?? '').toLowerCase();
  if (referer.startsWith('https://')) return true;
  return false;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const cookieAttrs = isHttpsRequest(req)
    ? 'HttpOnly; Secure; SameSite=None; Partitioned'
    : 'HttpOnly; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSec}; ${cookieAttrs}`
  );
}

function clearSessionCookie(req: Request, res: Response): void {
  const cookieAttrs = isHttpsRequest(req)
    ? 'HttpOnly; Secure; SameSite=None; Partitioned'
    : 'HttpOnly; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; ${cookieAttrs}`
  );
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { hash, salt: actualSalt };
}

function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  if (!salt || !expectedHash || typeof salt !== 'string' || typeof expectedHash !== 'string') {
    return false;
  }
  if (!/^[0-9a-f]+$/i.test(expectedHash) || expectedHash.length % 2 !== 0) {
    return false;
  }
  const { hash } = hashPassword(password, salt);
  const actualBuf = Buffer.from(hash, 'hex');
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (actualBuf.length === 0 || actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function createInitialStore(): DataraStore {
  const ownerId = 'usr_owner';
  const defaultCreds = hashPassword('DataraExec2026!');
  const analystCreds = hashPassword('DataraAnalyst2026!');
  const viewerCreds = hashPassword('DataraViewer2026!');
  const now = new Date().toISOString();

  const seed = buildSeedData(DEMO_WORKSPACE_ID, ownerId, 'Elena Vance', 'elena@datara.io');

  const users: StoredUser[] = [
    {
      id: ownerId,
      name: 'Elena Vance',
      email: 'elena@datara.io',
      roleTitle: 'VP of Business Intelligence',
      activeWorkspaceId: DEMO_WORKSPACE_ID,
      timezone: 'Asia/Kolkata',
      loginCount: 2,
      createdAt: now,
      lastLoginAt: now,
      accountStatus: 'Active',
      isDemoAccount: true,
      notificationPreferences: { goalAlerts: true, anomalyAlerts: true, reportUpdates: true },
      passwordHash: defaultCreds.hash,
      passwordSalt: defaultCreds.salt,
    },
    {
      id: 'usr_analyst',
      name: 'Marcus Chen',
      email: 'marcus.chen@datara.io',
      roleTitle: 'Senior Data Analyst',
      activeWorkspaceId: DEMO_WORKSPACE_ID,
      timezone: 'Asia/Kolkata',
      loginCount: 2,
      createdAt: now,
      lastLoginAt: now,
      accountStatus: 'Active',
      isDemoAccount: true,
      notificationPreferences: { goalAlerts: true, anomalyAlerts: true, reportUpdates: true },
      passwordHash: analystCreds.hash,
      passwordSalt: analystCreds.salt,
    },
    {
      id: 'usr_viewer',
      name: 'Priya Nair',
      email: 'priya.nair@datara.io',
      roleTitle: 'Operations Director',
      activeWorkspaceId: DEMO_WORKSPACE_ID,
      timezone: 'Asia/Kolkata',
      loginCount: 2,
      createdAt: now,
      lastLoginAt: now,
      accountStatus: 'Active',
      isDemoAccount: true,
      notificationPreferences: { goalAlerts: true, anomalyAlerts: false, reportUpdates: true },
      passwordHash: viewerCreds.hash,
      passwordSalt: viewerCreds.salt,
    },
  ];

  return {
    users,
    ...seed,
    auditLogs: [],
    errorLogs: [],
    usage: { aiRequestsCount: 0 },
  };
}

function normalizeLoadedStore(raw: Partial<DataraStore>): DataraStore {
  const users: StoredUser[] = Array.isArray(raw.users)
    ? raw.users.map((u) => ({
        ...u,
        timezone: normalizeTimezone(u.timezone, 'Asia/Kolkata'),
        accountStatus: u.accountStatus === 'Suspended' ? 'Suspended' : 'Active',
        loginCount: typeof u.loginCount === 'number' ? u.loginCount : 1,
        isDemoAccount: Boolean(u.isDemoAccount || DEMO_USER_IDS.has(u.id)),
      }))
    : [];

  validateStore(raw);
  return {
    ...raw,
    users,
    workspaces: Array.isArray(raw.workspaces) ? raw.workspaces : [],
    datasets: Array.isArray(raw.datasets) ? raw.datasets : [],
    kpis: Array.isArray(raw.kpis) ? raw.kpis : [],
    dashboards: Array.isArray(raw.dashboards) ? raw.dashboards : [],
    anomalies: Array.isArray(raw.anomalies) ? raw.anomalies : [],
    recommendations: Array.isArray(raw.recommendations) ? raw.recommendations : [],
    goals: Array.isArray(raw.goals) ? raw.goals : [],
    scenarios: Array.isArray(raw.scenarios) ? raw.scenarios : [],
    stories: Array.isArray(raw.stories) ? raw.stories : [],
    reports: Array.isArray(raw.reports) ? raw.reports : [],
    scheduledReports: Array.isArray(raw.scheduledReports) ? raw.scheduledReports : [],
    notifications: Array.isArray(raw.notifications) ? raw.notifications : [],
    auditLogs: Array.isArray(raw.auditLogs) ? raw.auditLogs : [],
    errorLogs: Array.isArray(raw.errorLogs) ? raw.errorLogs : [],
    platformOwnerUserId: typeof raw.platformOwnerUserId === 'string' ? raw.platformOwnerUserId : undefined,
    usage: raw.usage && typeof raw.usage.aiRequestsCount === 'number' ? raw.usage : { aiRequestsCount: 0 },
  };
}

function loadStore(): DataraStore {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    if (process.env.DATARA_INIT_EMPTY !== 'true' || fs.existsSync(SESSIONS_PATH) || fs.existsSync(path.join(DATA_DIR,'backups'))) {
      throw Error('Store missing. Restore the original data directory or initialize a NEW empty directory explicitly.');
    }
    const initial = createInitialStore();
    saveStore(initial);
    return initial;
  }
  let parsedUnknown: unknown;
  try {
    const rawText = fs.readFileSync(STORE_PATH, 'utf8');
    parsedUnknown = JSON.parse(rawText) as unknown;
  } catch {
    throw Error('Store unreadable. Original file preserved. Restore a verified copy to a separate directory.');

  }

  if (isEncryptedEnvelope(parsedUnknown)) {
    const { configured, key } = getEncryptionKeyInfo();
    if (!configured || !key) {
      throw new Error('datara-store.json is encrypted, but DATA_ENCRYPTION_KEY is missing or under 16 characters.');
    }
    const plaintext = decryptStringAtRest(parsedUnknown, key);
    return normalizeLoadedStore(JSON.parse(plaintext) as Partial<DataraStore>);
  }
  const migrated = normalizeLoadedStore(parsedUnknown as Partial<DataraStore>);
  if (getEncryptionKeyInfo().configured) {
    saveStore(migrated);
  }
  return migrated;
}

function saveStore(targetStore: DataraStore): void {
  if (pool) { requestState.getStore()!.dirty = true; return; }
  validateStore(targetStore);
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const serialized = JSON.stringify(targetStore);
  const { configured, key } = getEncryptionKeyInfo();
  const diskText = configured && key ? JSON.stringify(encryptStringAtRest(serialized, key)) : serialized;
  const tmpPath = `${STORE_PATH}.${process.pid}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmpPath, diskText, 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

let localStore = pool ? undefined : loadStore();
if (!pool) loadSessions();
function currentStore(): DataraStore {
  const value = requestState.getStore()?.store ?? localStore;
  if (!value) throw Error('Missing database context');
  return value;
}

function activeArchive(): Archive {
  return {store:currentStore(),sessions:[...currentSessions().values()].filter(s=>Date.now()-s.createdAt < SESSION_TTL_MS)};
}

function isPlatformOwnerUser(user: StoredUser): boolean {
  if (user.isDemoAccount || DEMO_USER_IDS.has(user.id)) return false;
  if (user.accountStatus === 'Suspended') return false;
  const envOwnerEmail = (process.env.PLATFORM_OWNER_EMAIL ?? '').trim().toLowerCase();
  if (envOwnerEmail) {
    return user.email.toLowerCase() === envOwnerEmail;
  }
  return Boolean(currentStore().platformOwnerUserId && currentStore().platformOwnerUserId === user.id);
}

function logAudit(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>): void {
  const item: AuditLogEntry = {
    id: makeId('aud'),
    timestamp: new Date().toISOString(),
    ...entry,
  };
  currentStore().auditLogs.unshift(item);
  if (currentStore().auditLogs.length > 1000) {
    currentStore().auditLogs = currentStore().auditLogs.slice(0, 1000);
  }
  console.log(JSON.stringify({ type: 'audit', ...item }));
}

function recordServerError(req: Request, statusCode: number, rawMessage: string, userId?: string): void {
  const item: ServerErrorLog = {
    id: makeId('err'),
    timestamp: new Date().toISOString(),
    level: statusCode >= 500 ? 'error' : 'warn',
    route: req.originalUrl || req.path,
    method: req.method,
    message: sanitizePublicError(rawMessage),
    statusCode,
    userId,
  };
  currentStore().errorLogs.unshift(item);
  if (currentStore().errorLogs.length > 250) {
    currentStore().errorLogs = currentStore().errorLogs.slice(0, 250);
  }
  console.error(JSON.stringify({ type: 'server_error', ...item }));
}

function toPublicUser(u: StoredUser): UserAccount {
  const loginCount = typeof u.loginCount === 'number' ? u.loginCount : 1;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    roleTitle: u.roleTitle,
    activeWorkspaceId: u.activeWorkspaceId,
    timezone: normalizeTimezone(u.timezone, 'Asia/Kolkata'),
    isFirstLogin: !u.isDemoAccount && loginCount <= 1,
    loginCount,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
    accountStatus: u.accountStatus ?? 'Active',
    isPlatformOwner: isPlatformOwnerUser(u),
    isDemoAccount: Boolean(u.isDemoAccount || DEMO_USER_IDS.has(u.id)),
    notificationPreferences: u.notificationPreferences,
  };
}

// Free local analytics is the default, even when hosting injects an API key.
function externalNarratives() {
  return process.env.DATARA_EXTERNAL_AI === 'true' && Boolean(process.env.GEMINI_API_KEY?.trim()) &&
    process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY';
}

function getGeminiClient(): GoogleGenAI {
  if (!externalNarratives()) throw Error('External narratives are disabled.');
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseGeminiError(error: unknown): { status: number; message: string; transient: boolean; quotaExhausted: boolean } {
  const raw = error instanceof Error ? error.message : String(error ?? 'AI service error.');
  let code = 502;
  let msg = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number; message?: string; status?: string } };
    if (parsed?.error) {
      code = parsed.error.code ?? 502;
      msg = parsed.error.message ?? raw;
    }
  } catch {
    const match = raw.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
    if (match) code = Number(match[1]);
  }
  const lower = msg.toLowerCase();
  const quotaExhausted = code === 429 || lower.includes('quota exceeded') || lower.includes('resource_exhausted');
  // Retry only transient 503/504/network issues—never retry daily 429 quota exhaustion
  const transient = !quotaExhausted && (code === 503 || code === 504 || lower.includes('high demand') || lower.includes('unavailable'));
  return { status: code >= 400 && code < 600 ? code : 502, message: msg, transient, quotaExhausted };
}

async function withTimeout<T>(promise: Promise<T>, ms = 12000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('503 Upstream AI request timed out.')), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function withGeminiRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await withTimeout(fn(), 12000);
    } catch (err) {
      lastErr = err;
      const info = parseGeminiError(err);
      if (!info.transient || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = 600 * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}

async function generateWithModelFallback<T>(callWithModel: (model: string) => Promise<T>): Promise<{ result: T; modelUsed: string }> {
  try {
    const result = await withGeminiRetry(() => callWithModel('gemini-4-hydrogen'), 2);
    return { result, modelUsed: 'gemini-4-hydrogen' };
  } catch (err) {
    const info = parseGeminiError(err);
    if (info.quotaExhausted || info.transient) {
      const result = await withGeminiRetry(() => callWithModel('gemini-3.1-flash-lite'), 1);
      return { result, modelUsed: 'gemini-3.1-flash-lite' };
    }
    throw err;
  }
}

function parseGeminiJson<T>(rawText: string | undefined, fallback: T): T {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) return fallback;
  const cleaned = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const startObj = cleaned.indexOf('{');
    const endObj = cleaned.lastIndexOf('}');
    if (startObj !== -1 && endObj > startObj) {
      try {
        return JSON.parse(cleaned.slice(startObj, endObj + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

const COLUMN_STOPWORDS = new Set(['total', 'average', 'mean', 'count', 'number', 'value', 'score', 'rate', 'pct', 'percent']);

function matchDatasetColumn(question: string, candidates: string[]): string | undefined {
  const qLower = question.toLowerCase();
  const qTokens = new Set(
    qLower
      .replace(/[^a-z0-9]+/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !COLUMN_STOPWORDS.has(t))
  );
  let bestCol: string | undefined;
  let bestScore = 0;
  for (const col of candidates) {
    const cLower = col.toLowerCase();
    const cNorm = cLower.replace(/[_-]+/g, ' ');
    if (qLower.includes(cLower) || qLower.includes(cNorm)) {
      const score = 100 + cNorm.length;
      if (score > bestScore) {
        bestScore = score;
        bestCol = col;
      }
      continue;
    }
    const cTokens = cNorm.split(/\s+/).filter((t) => t.length >= 3 && !COLUMN_STOPWORDS.has(t));
    let overlap = 0;
    for (const tok of cTokens) {
      if (qTokens.has(tok)) overlap += 10 + tok.length;
    }
    if (overlap > bestScore) {
      bestScore = overlap;
      bestCol = col;
    }
  }
  return bestScore > 0 ? bestCol : undefined;
}

function planDeterministicQuery(dataset: Dataset, question: string): {
  intent: string;
  metricColumn?: string;
  dimensionColumn?: string;
  aggregation: 'sum' | 'avg' | 'count' | 'min' | 'max' | 'median' | 'distinct_count';
  sortOrder: 'desc' | 'asc';
} {
  const q = question.toLowerCase();
  const numericCols = dataset.columns.filter((c) => c.type === 'number').map((c) => c.name);
  const catCols = dataset.columns.filter((c) => c.type === 'string').map((c) => c.name);
  const dateCols = dataset.columns.filter((c) => c.type === 'date').map((c) => c.name);

  let aggregation: 'sum' | 'avg' | 'count' | 'min' | 'max' | 'median' | 'distinct_count' = 'sum';
  if (/\b(average|avg|mean)\b/.test(q)) aggregation = 'avg';
  else if (/\bmedian\b/.test(q)) aggregation = 'median';
  else if (/\b(how many|count|number of)\b/.test(q) && !/\btotal\b/.test(q)) aggregation = 'count';
  else if (/\b(lowest|minimum|min|smallest)\b/.test(q)) aggregation = 'min';
  else if (/\b(highest|maximum|max|largest|biggest)\b/.test(q) && !/\b(segment|category|region|channel|by|per)\b/.test(q)) aggregation = 'max';
  else if (/\b(unique|distinct)\b/.test(q)) aggregation = 'distinct_count';

  const sortOrder: 'desc' | 'asc' = /\b(lowest|worst|smallest|bottom|least)\b/.test(q) ? 'asc' : 'desc';
  const metricColumn = matchDatasetColumn(q, numericCols) ?? numericCols[0] ?? dataset.columns[0]?.name;
  const explicitCat = matchDatasetColumn(q, catCols);
  const explicitDate = matchDatasetColumn(q, dateCols);

  if (/\b(qualit\w*|clean\w*|missing|duplicate\w*|hygiene|health|completeness|validity)\b/.test(q)) {
    return { intent: 'data_quality', metricColumn, aggregation, sortOrder };
  }
  if (/\b(anomal\w*|outlier\w*|unusual|spike\w*|drop\w*|abnormal)\b/.test(q)) {
    return { intent: 'anomaly', metricColumn, aggregation, sortOrder };
  }
  if (/\b(correlat\w*|relationship\w*|scatter|driver\w*|associated)\b/.test(q)) {
    return { intent: 'correlation', metricColumn, aggregation, sortOrder };
  }
  if (/\b(forecast\w*|predict\w*|projection\w*|future|next \d+|outlook)\b/.test(q) && dateCols.length > 0) {
    return { intent: 'forecast', metricColumn, dimensionColumn: explicitDate ?? dateCols[0], aggregation, sortOrder: 'asc' };
  }
  if (/\b(trend\w*|over time|monthly|weekly|daily|yearly|growth|trajectory|timeline|period\w*)\b/.test(q) && (dateCols.length > 0 || explicitDate)) {
    return { intent: 'trend', metricColumn, dimensionColumn: explicitDate ?? dateCols[0], aggregation, sortOrder: 'asc' };
  }
  if (
    explicitCat ||
    /\b(by|per|each|across|segment|category|region|channel|group|breakdown|compare|comparison|ranking|top|highest|lowest|best|worst)\b/.test(q)
  ) {
    const dim = explicitCat ?? catCols[0] ?? dateCols[0];
    return { intent: 'group_by', metricColumn, dimensionColumn: dim, aggregation, sortOrder };
  }
  if (/\b(summar\w*|overview|describe|profile|dataset|columns)\b/.test(q)) {
    return { intent: 'summary', metricColumn, aggregation, sortOrder };
  }
  return { intent: 'aggregation', metricColumn, dimensionColumn: catCols[0], aggregation, sortOrder };
}

function resolveSessionAuth(req: Request): { user: StoredUser; session: SessionRecord; usedCookie: boolean } | null {
  const now = Date.now();
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const rawToken = auth.slice(7).trim();
    const sess = currentSessions().get(hashSessionToken(rawToken));
    if (sess && now - sess.createdAt < SESSION_TTL_MS) {
      const user = currentStore().users.find((u) => u.id === sess.userId);
      if (user && user.accountStatus !== 'Suspended') return { user, session: sess, usedCookie: false };
    }
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    const sess = currentSessions().get(hashSessionToken(cookieToken));
    if (sess && now - sess.createdAt < SESSION_TTL_MS) {
      const user = currentStore().users.find((u) => u.id === sess.userId);
      if (user && user.accountStatus !== 'Suspended') return { user, session: sess, usedCookie: true };
    }
  }
  return null;
}

function isSameOriginMutationAllowed(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'DataraClient') return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) ?? req.headers.host;
  if (origin && host) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  return false;
}

function requireAuth(
  req: Request,
  res: Response
): { user: StoredUser; session: SessionRecord } | null {
  const auth = resolveSessionAuth(req);
  if (!auth) {
    res.status(401).json({ error: 'Authentication required. Please sign in or enter the demo workspace.' });
    return null;
  }
  if (auth.usedCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !isSameOriginMutationAllowed(req)) {
    res.status(403).json({ error: 'Cross-site mutation blocked.' });
    return null;
  }
  return { user: auth.user, session: auth.session };
}

function requirePlatformOwner(
  req: Request,
  res: Response
): { user: StoredUser; session: SessionRecord } | null {
  const auth = requireAuth(req, res);
  if (!auth) return null;
  if (!isPlatformOwnerUser(auth.user)) {
    recordServerError(req, 403, 'Unauthorized Platform Owner console access attempt.', auth.user.id);
    res.status(403).json({ error: 'Platform Owner authorization required.' });
    return null;
  }
  return auth;
}

function getUserRoleInWorkspace(userId: string, workspaceId: string): WorkspaceRole | null {
  const ws = currentStore().workspaces.find((w) => w.id === workspaceId);
  if (!ws) return null;
  const member = ws.members.find((m) => m.userId === userId);
  return member?.role ?? null;
}

function requireWorkspacePermission(
  req: Request,
  res: Response,
  workspaceId: string,
  allowedRoles: WorkspaceRole[]
): { user: StoredUser; role: WorkspaceRole; session: SessionRecord } | null {
  const auth = requireAuth(req, res);
  if (!auth) return null;
  const isDemoActor = Boolean(auth.user.isDemoAccount || DEMO_USER_IDS.has(auth.user.id));
  if (!isDemoActor && workspaceId === DEMO_WORKSPACE_ID) {
    res.status(403).json({ error: 'Access denied: real accounts cannot access the isolated Demo Workspace.' });
    return null;
  }
  if (isDemoActor && workspaceId !== DEMO_WORKSPACE_ID) {
    res.status(403).json({ error: 'Demo accounts are isolated to Demo Mode only.' });
    return null;
  }
  const role = getUserRoleInWorkspace(auth.user.id, workspaceId);
  if (!role) {
    res.status(403).json({ error: 'Access denied: you are not a member of this workspace.' });
    return null;
  }
  if (!allowedRoles.includes(role)) {
    res.status(403).json({
      error: `Role "${role}" does not have permission for this action. Required: ${allowedRoles.join(' or ')}.`,
    });
    return null;
  }
  return { user: auth.user, role, session: auth.session };
}

function getWorkspaceAiCount(ws: Workspace | undefined): number {
  if (!ws) return currentStore().usage.aiRequestsCount;
  return typeof ws.aiRequestsCount === 'number' ? ws.aiRequestsCount : currentStore().usage.aiRequestsCount;
}

function incrementWorkspaceAiCount(ws: Workspace | undefined): number {
  currentStore().usage.aiRequestsCount += 1;
  if (ws) {
    ws.aiRequestsCount = getWorkspaceAiCount(ws) + 1;
    return ws.aiRequestsCount;
  }
  return currentStore().usage.aiRequestsCount;
}

const syncKeys = [
  'kpis',
  'dashboards',
  'anomalies',
  'recommendations',
  'goals',
  'scenarios',
  'stories',
  'reports',
  'scheduledReports',
  'notifications',
] as const;
function syncVersions(workspaceId:string) {
  return Object.fromEntries(syncKeys.map(key => {
    const items = currentStore()[key].filter(item=>item.workspaceId === workspaceId);
    return [key,crypto.createHash('sha256').update(JSON.stringify(items, (_, value) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])) : value)).digest('hex')];
  }));
}

function buildBundleForUser(user: StoredUser, isRolePreview = false) {
  const isDemo = Boolean(user.isDemoAccount || DEMO_USER_IDS.has(user.id));
  const workspaces = currentStore().workspaces.filter((w) => {
    const isMember = w.members.some((m) => m.userId === user.id);
    if (!isMember) return false;
    // Strictly isolate Demo Workspace from real user accounts
    if (isDemo) return w.id === DEMO_WORKSPACE_ID;
    return w.id !== DEMO_WORKSPACE_ID;
  });
  const activeWorkspace =
    workspaces.find((w) => w.id === user.activeWorkspaceId) ?? workspaces[0];
  const activeWorkspaceId = activeWorkspace?.id ?? '';

  const datasets = activeWorkspaceId ? currentStore().datasets.filter((d) => d.workspaceId === activeWorkspaceId) : [];
  const kpis = activeWorkspaceId ? currentStore().kpis.filter((k) => k.workspaceId === activeWorkspaceId) : [];
  const dashboards = activeWorkspaceId ? currentStore().dashboards.filter((d) => d.workspaceId === activeWorkspaceId) : [];
  const anomalies = activeWorkspaceId ? currentStore().anomalies.filter((a) => a.workspaceId === activeWorkspaceId) : [];
  const recommendations = activeWorkspaceId ? currentStore().recommendations.filter((r) => r.workspaceId === activeWorkspaceId) : [];
  const goals = activeWorkspaceId ? currentStore().goals.filter((g) => g.workspaceId === activeWorkspaceId) : [];
  const scenarios = activeWorkspaceId ? currentStore().scenarios.filter((s) => s.workspaceId === activeWorkspaceId) : [];
  const stories = activeWorkspaceId ? currentStore().stories.filter((s) => s.workspaceId === activeWorkspaceId) : [];
  const reports = activeWorkspaceId ? currentStore().reports.filter((r) => r.workspaceId === activeWorkspaceId) : [];
  const scheduledReports = activeWorkspaceId ? currentStore().scheduledReports.filter((s) => s.workspaceId === activeWorkspaceId) : [];
  const notifications = activeWorkspaceId ? currentStore().notifications.filter((n) => n.workspaceId === activeWorkspaceId) : [];
  const pendingInvitations = isDemo
    ? []
    : currentStore().workspaces
        .filter((w) => w.id !== DEMO_WORKSPACE_ID)
        .flatMap((w) =>
          w.invitations.filter((inv) => inv.status === 'Pending' && inv.email.toLowerCase() === user.email.toLowerCase())
        );

  const storageBytes = datasets.reduce((acc, d) => acc + (d.fileSizeBytes || 0), 0);
  const envOwnerSet = Boolean((process.env.PLATFORM_OWNER_EMAIL ?? '').trim());
  const canClaimPlatformOwner = Boolean(process.env.PLATFORM_OWNER_SETUP_KEY?.trim()) && !isDemo && !envOwnerSet && !currentStore().platformOwnerUserId;

  return {
    user: toPublicUser({ ...user, activeWorkspaceId }),
    workspaces,
    activeWorkspaceId,
    syncVersions: syncVersions(activeWorkspaceId),
    datasets,
    kpis,
    dashboards,
    anomalies,
    recommendations,
    goals,
    scenarios,
    stories,
    reports,
    scheduledReports,
    notifications,
    pendingInvitations,
    isRolePreview,
    canClaimPlatformOwner,
    usage: {
      datasetCount: datasets.length,
      storageBytes,
      aiRequestsCount: getWorkspaceAiCount(activeWorkspace),
      reportCount: reports.length,
      dashboardCount: dashboards.length,
    },
  };
}

function summarizePlatformUsers(): PlatformUserSummary[] {
  return currentStore().users.map((u) => {
    const ownedOrMemberWs = currentStore().workspaces.filter((w) => w.members.some((m) => m.userId === u.id));
    const wsIds = new Set(ownedOrMemberWs.map((w) => w.id));
    const userDatasets = currentStore().datasets.filter((d) => wsIds.has(d.workspaceId));
    const userDashboards = currentStore().dashboards.filter((d) => wsIds.has(d.workspaceId));
    const userReports = currentStore().reports.filter((r) => wsIds.has(r.workspaceId));
    const storageBytes = userDatasets.reduce((sum, d) => sum + (d.fileSizeBytes || 0), 0);
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      roleTitle: u.roleTitle,
      accountStatus: u.accountStatus ?? 'Active',
      isPlatformOwner: isPlatformOwnerUser(u),
      isDemoAccount: Boolean(u.isDemoAccount || DEMO_USER_IDS.has(u.id)),
      timezone: normalizeTimezone(u.timezone, 'Asia/Kolkata'),
      loginCount: typeof u.loginCount === 'number' ? u.loginCount : 1,
      lastLoginAt: u.lastLoginAt,
      createdAt: u.createdAt,
      workspaceCount: ownedOrMemberWs.length,
      datasetCount: userDatasets.length,
      dashboardCount: userDashboards.length,
      reportCount: userReports.length,
      storageBytes,
    };
  });
}

function summarizePlatformWorkspaces(): PlatformWorkspaceSummary[] {
  return currentStore().workspaces.map((w) => {
    const owner = currentStore().users.find((u) => u.id === w.ownerId);
    const dsList = currentStore().datasets.filter((d) => d.workspaceId === w.id);
    const dashList = currentStore().dashboards.filter((d) => d.workspaceId === w.id);
    const repList = currentStore().reports.filter((r) => r.workspaceId === w.id);
    return {
      id: w.id,
      name: w.name,
      plan: w.plan,
      ownerId: w.ownerId,
      ownerEmail: owner?.email ?? 'unknown',
      isDemoWorkspace: w.id === DEMO_WORKSPACE_ID,
      memberCount: w.members.length,
      datasetCount: dsList.length,
      dashboardCount: dashList.length,
      reportCount: repList.length,
      storageBytes: dsList.reduce((acc, d) => acc + (d.fileSizeBytes || 0), 0),
      aiRequestsCount: getWorkspaceAiCount(w),
      createdAt: w.createdAt,
    };
  });
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(securityHeadersMiddleware);
  app.use(express.json({ limit: '25mb' }));
  app.use('/api/datasets', (req,res,next)=>{
    const d = req.body?.dataset;
    if (d && (['rows','originalRows','cleanedRows'].some(k=>d[k]?.length > 100000) ||
      ['columns','originalColumns','cleanedColumns'].some(k=>d[k]?.length > 250) ||
      !Number.isSafeInteger(d.fileSizeBytes) || d.fileSizeBytes < 0)) {
      res.status(400).json({error:'Invalid dataset size or dimensions. Split the file and retry.'});
      return;
    }
    next();
  });
  if (pool) {
    await transaction(pool, readState);
    // Each request receives a consistent snapshot. Never acknowledge a save before commit.
    app.use('/api', (_req,res,next) => {
      transaction(pool,readState).then(previous => {
        const a = structuredClone(previous.archive);
        const ctx: Context = {store: a.store as DataraStore, sessions:new Map(a.sessions.map(s=>[s.tokenHash,s])), dirty:false};
        requestState.run(ctx, () => {
          const send = res.json.bind(res);
          res.json = (body) => {
            if (!ctx.dirty || res.statusCode >= 400) return send(body);
            const updated = JSON.parse(JSON.stringify(activeArchive()));
            transaction(pool, db=>writeState(db,updated,previous)).then(()=>send(body)).catch(err=>{
              res.removeHeader('Set-Cookie');
              const conflict = err instanceof Conflict || err.code === '40001';
              res.status(conflict ? 409 : 503);
              send({error:conflict ? 'Data changed. Reload before saving again.' : 'Database write failed.'});
            });
            return res;
          };
          next();
        });
      }).catch(()=>res.status(503).json({error:'Database unavailable.'}));
    });
  }

  const authRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 30,
    message: 'Too many authentication attempts. Please wait a minute and try again.',
  });
  const otpRateLimiter = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    max: 6,
    message: 'Too many OTP verification requests. Please try again in a few minutes.',
  });
  const aiRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 30,
    message: 'AI rate limit reached for this minute. Please wait briefly.',
  });

  // Health endpoint (non-sensitive operational check)
  app.get('/api/health', (_req, res) => {
    const { configured } = getEncryptionKeyInfo();
    const otpEmailAvailable =
      Boolean((process.env.SMTP_WEBHOOK_URL ?? '').trim()) || process.env.ALLOW_TEST_OTP_PREVIEW === 'true';
    const platformOwnerConfigured =
      Boolean((process.env.PLATFORM_OWNER_EMAIL ?? '').trim()) || Boolean(currentStore().platformOwnerUserId);
    const aiConfigured = externalNarratives();
    const persistentDataDirConfigured = Boolean((process.env.DATARA_DATA_DIR ?? '').trim());
    const ephemeralStorageRisk = Boolean(!pool && process.env.K_SERVICE && !persistentDataDirConfigured);
    res.json({
      ok: true,
      service: 'datara-api',
      provider,
      uptimeSeconds: Math.round(process.uptime()),
      encryptionAtRest: configured,
      otpEmailAvailable,
      platformOwnerConfigured,
      aiConfigured,
      persistentDataDirConfigured,
      ephemeralStorageRisk,
    });
  });

  // Bootstrap / Workspace Bundle (requires valid authenticated session)
  app.get('/api/bootstrap', (req, res) => {
    const auth = resolveSessionAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'No active workspace session.' });
      return;
    }
    res.json(buildBundleForUser(auth.user, Boolean(auth.session.impersonatorUserId)));
  });

  // Enter Preloaded Demo Workspace explicitly (strictly isolated Demo Mode)
  app.post('/api/auth/demo', authRateLimiter, (req, res) => {
    const { plan } = (req.body ?? {}) as { plan?: Workspace['plan'] };
    const demoUser = currentStore().users.find((u) => u.id === 'usr_owner');
    if (!demoUser) {
      res.status(404).json({ error: 'Demo workspace unavailable.' });
      return;
    }
    demoUser.isDemoAccount = true;
    demoUser.activeWorkspaceId = DEMO_WORKSPACE_ID;
    if (plan && ['Free', 'Pro', 'Business'].includes(plan)) {
      const ws = currentStore().workspaces.find((w) => w.id === DEMO_WORKSPACE_ID);
      if (ws) {
        ws.plan = plan;
        saveStore(currentStore());
      }
    }
    const token = createSession(demoUser.id);
    setSessionCookie(req, res, token);
    res.json({ token, bundle: buildBundleForUser(demoUser, false) });
  });

  // Auth Routes
  app.post('/api/auth/register', authRateLimiter, (req, res) => {
    const body = (req.body ?? {}) as {
      name?: unknown;
      email?: unknown;
      password?: unknown;
      roleTitle?: unknown;
      plan?: Workspace['plan'];
      timezone?: unknown;
    };
    const name = typeof body.name === 'string' ? body.name : '';
    const email = typeof body.email === 'string' ? body.email : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const roleTitle = typeof body.roleTitle === 'string' ? body.roleTitle : undefined;
    const plan = body.plan;
    const timezone = typeof body.timezone === 'string' ? body.timezone : undefined;

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (
      !name.trim() ||
      !email.trim() ||
      !emailRegex.test(email.trim()) ||
      !password ||
      password.length < 6 ||
      password.length > 512
    ) {
      res.status(400).json({ error: 'Name, valid email, and password (6–512 chars) are required.' });
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (currentStore().users.some((u) => (u.email ?? '').trim().toLowerCase() === cleanEmail)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    const { hash, salt } = hashPassword(password);
    const userId = makeId('usr');
    const wsId = makeId('ws');
    const now = new Date().toISOString();
    const newUser: StoredUser = {
      id: userId,
      name: name.trim().slice(0, 100),
      email: cleanEmail,
      roleTitle: roleTitle?.trim().slice(0, 100) || 'Analytics Lead',
      activeWorkspaceId: wsId,
      timezone: normalizeTimezone(timezone, 'Asia/Kolkata'),
      loginCount: 1,
      createdAt: now,
      lastLoginAt: now,
      accountStatus: 'Active',
      isDemoAccount: false,
      notificationPreferences: { goalAlerts: true, anomalyAlerts: true, reportUpdates: true },
      passwordHash: hash,
      passwordSalt: salt,
    };

    // New user starts with a 100% clean, empty private workspace (NO demo/sample datasets or fake members)
    const emptyWorkspace: Workspace = {
      id: wsId,
      name: `${newUser.name.split(' ')[0]}'s Workspace`,
      description: 'Private analytics workspace',
      plan: plan && ['Free', 'Pro', 'Business'].includes(plan) ? plan : 'Pro',
      ownerId: userId,
      createdAt: now,
      members: [
        {
          id: makeId('mem'),
          userId,
          name: newUser.name,
          email: newUser.email,
          role: 'OWNER',
          joinedAt: now,
        },
      ],
      invitations: [],
      activity: [
        {
          id: makeId('act'),
          workspaceId: wsId,
          actorName: newUser.name,
          action: 'Initialized private workspace',
          target: 'Clean Workspace',
          timestamp: now,
        },
      ],
      aiRequestsCount: 0,
    };

    currentStore().users.push(newUser);
    currentStore().workspaces.push(emptyWorkspace);
    logAudit({
      actorUserId: userId,
      actorEmail: cleanEmail,
      actorRole: 'USER',
      action: 'Registered account and clean private workspace',
      targetType: 'workspace',
      targetId: wsId,
      targetSummary: emptyWorkspace.name,
      workspaceId: wsId,
      ip: req.ip,
    });
    saveStore(currentStore());

    const token = createSession(userId);
    setSessionCookie(req, res, token);
    res.status(201).json({ token, bundle: buildBundleForUser(newUser, false) });
  });

  app.post('/api/auth/login', authRateLimiter, (req, res) => {
    const body = (req.body ?? {}) as { email?: unknown; password?: unknown; timezone?: unknown };
    const email = typeof body.email === 'string' ? body.email : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const timezone = typeof body.timezone === 'string' ? body.timezone : undefined;
    if (!email.trim() || !password || password.length > 512) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (loginFailures.size > 5000) {
      const nowMs = Date.now();
      for (const [k, v] of loginFailures.entries()) {
        if (v.lockUntil && v.lockUntil <= nowMs) loginFailures.delete(k);
      }
    }
    const failState = loginFailures.get(cleanEmail);
    if (failState && failState.lockUntil > Date.now()) {
      res.status(429).json({ error: 'Account temporarily locked due to repeated failed sign-in attempts. Please wait 5 minutes.' });
      return;
    }
    const user = currentStore().users.find((u) => (u.email ?? '').trim().toLowerCase() === cleanEmail);
    if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      const nextCount = (failState?.count ?? 0) + 1;
      loginFailures.set(cleanEmail, {
        count: nextCount,
        lockUntil: nextCount >= 5 ? Date.now() + 5 * 60 * 1000 : 0,
      });
      const internalReason = !user
        ? 'account not present in instance store'
        : 'password verification failed';
      recordServerError(req, 401, `Failed login attempt for ${cleanEmail} (${internalReason})`);
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    if (user.accountStatus === 'Suspended') {
      recordServerError(req, 403, `Suspended account login blocked for ${cleanEmail}`, user.id);
      res.status(403).json({ error: 'This account has been suspended by the platform administrator.' });
      return;
    }
    loginFailures.delete(cleanEmail);
    user.loginCount = (typeof user.loginCount === 'number' ? user.loginCount : 1) + 1;
    user.lastLoginAt = new Date().toISOString();
    if (timezone) {
      user.timezone = normalizeTimezone(timezone, user.timezone ?? 'Asia/Kolkata');
    }
    saveStore(currentStore());

    const token = createSession(user.id);
    setSessionCookie(req, res, token);
    res.json({ token, bundle: buildBundleForUser(user, false) });
  });

  app.post('/api/auth/request-otp', otpRateLimiter, async (req, res) => {
    const rawEmail = (req.body as { email?: unknown } | undefined)?.email;
    const email = typeof rawEmail === 'string' ? rawEmail : '';
    if (!email.trim()) {
      res.status(400).json({ error: 'Email is required.' });
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    const webhookUrl = (process.env.SMTP_WEBHOOK_URL ?? '').trim();
    const allowTestPreview = process.env.ALLOW_TEST_OTP_PREVIEW === 'true';

    if (!webhookUrl && !allowTestPreview) {
      res.status(503).json({
        error: 'Email OTP delivery is disabled because no external email provider is configured. Please sign in with your password.',
      });
      return;
    }

    const user = currentStore().users.find((u) => (u.email ?? '').trim().toLowerCase() === cleanEmail);
    if (!user || user.accountStatus === 'Suspended') {
      // Avoid enumerating users when sending real OTP emails
      res.json({ message: 'If an active account exists for this email, a verification code has been issued.' });
      return;
    }

    const code = String(crypto.randomInt(100000, 999999));
    otpStore.set(cleanEmail, { email: cleanEmail, code, expiresAt: Date.now() + 5 * 60 * 1000, attempts: 0 });

    if (webhookUrl) {
      try {
        const parsed = new URL(webhookUrl);
        if (parsed.protocol !== 'https:') {
          throw new Error('SMTP_WEBHOOK_URL must use HTTPS.');
        }
        const delivery = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail, code, expiresInMinutes: 5 }),
          signal: AbortSignal.timeout(8000),
        });
        if (!delivery.ok) {
          throw new Error(`Email webhook returned ${delivery.status}`);
        }
      } catch (err) {
        otpStore.delete(cleanEmail);
        recordServerError(req, 502, err instanceof Error ? err.message : 'OTP delivery failed.', user.id);
        res.status(502).json({ error: 'Unable to deliver verification email. Please sign in with your password.' });
        return;
      }
      res.json({ message: '6-digit verification code sent to your email.' });
      return;
    }

    res.json({ message: 'Verification code generated (test mode).', previewCode: code });
  });

  app.post('/api/auth/verify-otp', otpRateLimiter, (req, res) => {
    const body = (req.body ?? {}) as { email?: unknown; code?: unknown; timezone?: unknown };
    const cleanEmail = (typeof body.email === 'string' ? body.email : '').trim().toLowerCase();
    const code = typeof body.code === 'string' ? body.code : '';
    const timezone = typeof body.timezone === 'string' ? body.timezone : undefined;
    const record = otpStore.get(cleanEmail);
    if (!record || record.expiresAt < Date.now()) {
      otpStore.delete(cleanEmail);
      res.status(401).json({ error: 'Invalid or expired verification code.' });
      return;
    }
    if (record.code !== code.trim()) {
      record.attempts += 1;
      if (record.attempts >= 5) {
        otpStore.delete(cleanEmail);
        res.status(429).json({ error: 'Too many invalid OTP attempts. Please request a new code.' });
        return;
      }
      res.status(401).json({ error: 'Invalid or expired verification code.' });
      return;
    }
    otpStore.delete(cleanEmail);
    const user = currentStore().users.find((u) => (u.email ?? '').trim().toLowerCase() === cleanEmail);
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    if (user.accountStatus === 'Suspended') {
      res.status(403).json({ error: 'This account has been suspended by the platform administrator.' });
      return;
    }
    user.loginCount = (typeof user.loginCount === 'number' ? user.loginCount : 1) + 1;
    user.lastLoginAt = new Date().toISOString();
    if (timezone) {
      user.timezone = normalizeTimezone(timezone, user.timezone ?? 'Asia/Kolkata');
    }
    saveStore(currentStore());

    const token = createSession(user.id);
    setSessionCookie(req, res, token);
    res.json({ token, bundle: buildBundleForUser(user, false) });
  });

  // Switch active persona / member account (restricted strictly to verified workspace OWNERs previewing member roles)
  app.post('/api/auth/switch-account', (req, res) => {
    const auth = requireAuth(req, res);
    if (!auth) return;
    const { userId } = req.body as { userId?: string };
    const targetUser = currentStore().users.find((u) => u.id === userId);
    if (!targetUser || targetUser.accountStatus === 'Suspended') {
      res.status(404).json({ error: 'User account not found or inactive.' });
      return;
    }
    const actorOwnerId = auth.session.impersonatorUserId ?? auth.session.userId;
    const ownsSharedWorkspace = currentStore().workspaces.some(
      (ws) =>
        ws.members.some((m) => m.userId === actorOwnerId && m.role === 'OWNER') &&
        ws.members.some((m) => m.userId === targetUser.id)
    );
    if (!ownsSharedWorkspace) {
      res.status(403).json({
        error: 'Role switching is restricted to workspace owners previewing members within their owned workspace.',
      });
      return;
    }
    currentSessions().delete(auth.session.tokenHash);
    const nextImpersonator = targetUser.id === actorOwnerId ? undefined : actorOwnerId;
    const token = createSession(targetUser.id, nextImpersonator);
    setSessionCookie(req, res, token);
    res.json({ token, bundle: buildBundleForUser(targetUser, Boolean(nextImpersonator)) });
  });

  app.post('/api/auth/logout', (req, res) => {
    const auth = resolveSessionAuth(req);
    if (auth) {
      if (auth.usedCookie && !isSameOriginMutationAllowed(req)) {
        res.status(403).json({ error: 'Cross-site mutation blocked.' });
        return;
      }
      currentSessions().delete(auth.session.tokenHash);
      const cookies = parseCookies(req.headers.cookie);
      const cookieToken = cookies[SESSION_COOKIE_NAME];
      if (cookieToken && isSameOriginMutationAllowed(req)) {
        currentSessions().delete(hashSessionToken(cookieToken));
      }
      saveSessions();
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // One-time Platform Owner Bootstrap Claim (only active when PLATFORM_OWNER_EMAIL is unset and unclaimed)
  app.post('/api/platform-owner/claim', (req, res) => {
    const auth = requireAuth(req, res);
    if (!auth) return;
    if (auth.user.isDemoAccount || DEMO_USER_IDS.has(auth.user.id)) {
      res.status(403).json({ error: 'Demo accounts cannot claim Platform Owner privileges.' });
      return;
    }
    const envOwner = (process.env.PLATFORM_OWNER_EMAIL ?? '').trim();
    if (envOwner || currentStore().platformOwnerUserId) {
      res.status(403).json({ error: 'Platform Owner is already configured for this deployment.' });
      return;
    }
    const setupKey = (process.env.PLATFORM_OWNER_SETUP_KEY ?? '').trim();
    if (!setupKey) {
      res.status(403).json({error:'Configure PLATFORM_OWNER_EMAIL or PLATFORM_OWNER_SETUP_KEY before claiming ownership.'});
      return;
    }
    if (setupKey) {
      const provided = String((req.body as { setupKey?: string })?.setupKey ?? '');
      if (provided !== setupKey) {
        res.status(403).json({ error: 'Invalid Platform Owner setup key.' });
        return;
      }
    }
    currentStore().platformOwnerUserId = auth.user.id;
    logAudit({
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: 'PLATFORM_OWNER',
      action: 'Claimed initial Platform Owner administration role',
      targetType: 'system',
      targetId: auth.user.id,
      targetSummary: auth.user.email,
      ip: req.ip,
    });
    saveStore(currentStore());
    res.json({ bundle: buildBundleForUser(auth.user, Boolean(auth.session.impersonatorUserId)) });
  });

  // Platform Owner Administrative Routes (strictly backend-enforced RBAC + Audit Logged)
  app.get('/api/admin/overview', (req, res) => {
    const owner = requirePlatformOwner(req, res);
    if (!owner) return;
    const { configured } = getEncryptionKeyInfo();
    let totalStoreBytes = 0;
    try {
      if (pool) totalStoreBytes = Buffer.byteLength(JSON.stringify(currentStore()));
      else if (fs.existsSync(STORE_PATH)) {
        totalStoreBytes = fs.statSync(STORE_PATH).size;
      }
    } catch {
      // ignore stat error
    }
    const mem = process.memoryUsage();
    const overview: PlatformOverviewResponse = {
      users: summarizePlatformUsers(),
      workspaces: summarizePlatformWorkspaces(),
      systemHealth: {
        status: currentStore().errorLogs.filter((e) => e.level === 'error').length > 10 ? 'degraded' : 'healthy',
        uptimeSeconds: Math.round(process.uptime()),
        memoryRssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
        heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
        totalStoreBytes,
        totalUsers: currentStore().users.length,
        totalWorkspaces: currentStore().workspaces.length,
        totalDatasets: currentStore().datasets.length,
        totalReports: currentStore().reports.length,
        encryptionAtRest: configured,
        encryptionKeySource: configured ? 'env' : 'unconfigured',
        rateLimiterActive: true,
        recentErrorCount: currentStore().errorLogs.length,
        rpoTarget: '15 minutes (scheduled snapshots + mutation checkpoints)',
        rtoTarget: '< 2 minutes (verified atomic restore)',
      },
      auditLogs: currentStore().auditLogs.slice(0, 100),
      errorLogs: currentStore().errorLogs.slice(0, 100),
      backups: listBackups(DATA_DIR),
    };
    res.json(overview);
  });

  app.get('/api/admin/users/:userId', (req, res) => {
    const owner = requirePlatformOwner(req, res);
    if (!owner) return;
    const summary = summarizePlatformUsers().find((u) => u.id === req.params.userId);
    if (!summary) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const userWorkspaces = summarizePlatformWorkspaces().filter((w) => {
      const full = currentStore().workspaces.find((ws) => ws.id === w.id);
      return Boolean(full?.members.some((m) => m.userId === summary.id));
    });
    const wsIds = new Set(userWorkspaces.map((w) => w.id));
    const detail: PlatformUserDetailResponse = {
      user: summary,
      workspaces: userWorkspaces,
      datasets: currentStore().datasets
        .filter((d) => wsIds.has(d.workspaceId))
        .map((d) => ({
          id: d.id,
          name: d.name,
          workspaceId: d.workspaceId,
          fileFormat: d.fileFormat,
          rowCount: d.rows.length,
          columnCount: d.columns.length,
          fileSizeBytes: d.fileSizeBytes,
          uploadedAt: d.uploadedAt,
        })),
      dashboards: currentStore().dashboards
        .filter((d) => wsIds.has(d.workspaceId))
        .map((d) => ({
          id: d.id,
          name: d.name,
          workspaceId: d.workspaceId,
          datasetId: d.datasetId,
          widgetCount: d.widgets.length,
          isPublicReadOnly: d.isPublicReadOnly,
          updatedAt: d.updatedAt,
        })),
      reports: currentStore().reports
        .filter((r) => wsIds.has(r.workspaceId))
        .map((r) => ({
          id: r.id,
          title: r.title,
          workspaceId: r.workspaceId,
          datasetId: r.datasetId,
          reportingPeriod: r.reportingPeriod,
          generatedAt: r.generatedAt,
        })),
    };
    logAudit({
      actorUserId: owner.user.id,
      actorEmail: owner.user.email,
      actorRole: 'PLATFORM_OWNER',
      action: 'Inspected user account inventory & assets',
      targetType: 'user',
      targetId: summary.id,
      targetSummary: summary.email,
      ip: req.ip,
    });
    saveStore(currentStore());
    res.json(detail);
  });

  app.get('/api/admin/dashboards/:dashboardId', (req, res) => {
    const owner = requirePlatformOwner(req, res);
    if (!owner) return;
    const dash = currentStore().dashboards.find((d) => d.id === req.params.dashboardId);
    if (!dash) {
      res.status(404).json({ error: 'Dashboard not found.' });
      return;
    }
    const dataset = currentStore().datasets.find((d) => d.id === dash.datasetId && d.workspaceId === dash.workspaceId) ?? null;
    const kpis = currentStore().kpis.filter((k) => k.workspaceId === dash.workspaceId);
    const anomalies = currentStore().anomalies.filter((a) => a.workspaceId === dash.workspaceId && a.datasetId === dash.datasetId);
    const recommendations = currentStore().recommendations.filter(
      (r) => r.workspaceId === dash.workspaceId && r.datasetId === dash.datasetId
    );
    const goals = currentStore().goals.filter((g) => g.workspaceId === dash.workspaceId && g.datasetId === dash.datasetId);
    const ws = currentStore().workspaces.find((w) => w.id === dash.workspaceId);
    const wsOwner = ws ? currentStore().users.find((u) => u.id === ws.ownerId) : undefined;

    logAudit({
      actorUserId: owner.user.id,
      actorEmail: owner.user.email,
      actorRole: 'PLATFORM_OWNER',
      action: 'Viewed user dashboard (authorized administrative inspection)',
      targetType: 'dashboard',
      targetId: dash.id,
      targetSummary: `${dash.name} (${wsOwner?.email ?? dash.workspaceId})`,
      workspaceId: dash.workspaceId,
      ip: req.ip,
    });
    saveStore(currentStore());
    res.json({
      dashboard: dash,
      dataset,
      kpis,
      anomalies,
      recommendations,
      goals,
      workspaceName: ws?.name ?? dash.workspaceId,
      ownerEmail: wsOwner?.email ?? 'unknown',
    });
  });

  app.patch('/api/admin/users/:userId/status', (req, res) => {
    const owner = requirePlatformOwner(req, res);
    if (!owner) return;
    const target = currentStore().users.find((u) => u.id === req.params.userId);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (target.id === owner.user.id || isPlatformOwnerUser(target)) {
      res.status(400).json({ error: 'Cannot suspend the Platform Owner account.' });
      return;
    }
    const { status } = req.body as { status?: 'Active' | 'Suspended' };
    if (status !== 'Active' && status !== 'Suspended') {
      res.status(400).json({ error: 'Status must be Active or Suspended.' });
      return;
    }
    target.accountStatus = status;
    if (status === 'Suspended') {
      revokeUserSessions(target.id);
    }
    logAudit({
      actorUserId: owner.user.id,
      actorEmail: owner.user.email,
      actorRole: 'PLATFORM_OWNER',
      action: `Set account status to ${status}`,
      targetType: 'user',
      targetId: target.id,
      targetSummary: target.email,
      ip: req.ip,
    });
    saveStore(currentStore());
    res.json({ ok: true, status });
  });

  app.post('/api/admin/export', authRateLimiter, (req,res) => {
    const owner = requirePlatformOwner(req,res);
    if (!owner) return;
    if (owner.session.impersonatorUserId || !verifyPassword(String(req.body?.password || ''), owner.user.passwordSalt, owner.user.passwordHash)) {
      res.status(403).json({error:'Owner password required.'});
      return;
    }
    if (!getEncryptionKeyInfo().key) {
      res.status(409).json({error:'Full export requires DATA_ENCRYPTION_KEY. Preserve existing data before changing deployment settings.'});
      return;
    }
    res.set('Cache-Control','no-store').json(seal(activeArchive()));
  });

  app.post('/api/admin/backups', (req, res) => {
    const owner = requirePlatformOwner(req, res);
    if (!owner) return;
    const record = createBackupSnapshot(DATA_DIR, currentStore() as unknown as Record<string, unknown>, 'admin-manual');
    logAudit({
      actorUserId: owner.user.id,
      actorEmail: owner.user.email,
      actorRole: 'PLATFORM_OWNER',
      action: 'Created verified backup snapshot',
      targetType: 'backup',
      targetId: record.id,
      targetSummary: `${record.filename} (${record.recordCounts.datasets} datasets)`,
      ip: req.ip,
    });
    saveStore(currentStore());
    res.status(201).json({ backup: record });
  });

  app.post('/api/admin/backups/:backupId/verify', (req, res) => {
    const owner = requirePlatformOwner(req, res);
    if (!owner) return;
    try {
      const check = verifyAndReadBackup(DATA_DIR, req.params.backupId);
      logAudit({
        actorUserId: owner.user.id,
        actorEmail: owner.user.email,
        actorRole: 'PLATFORM_OWNER',
        action: 'Verified backup integrity & schema (dry-run restore check)',
        targetType: 'backup',
        targetId: check.record.id,
        targetSummary: `${check.record.filename} — SHA-256 verified`,
        ip: req.ip,
      });
      saveStore(currentStore());
      res.json({
        valid: true,
        checksumVerified: check.checksumVerified,
        record: check.record,
      });
    } catch (err) {
      recordServerError(req, 400, err instanceof Error ? err.message : 'Backup verification failed.', owner.user.id);
      res.status(400).json({ error: sanitizePublicError(err) });
    }
  });

  app.post('/api/admin/backups/:backupId/restore', (req, res) => {
    const owner = requirePlatformOwner(req, res);
    if (!owner) return;
    try {
      const verified = verifyAndReadBackup(DATA_DIR, req.params.backupId);
      createBackupSnapshot(DATA_DIR, currentStore() as unknown as Record<string, unknown>, 'pre-restore-safety');
      const restored = normalizeLoadedStore(verified.data as Partial<DataraStore>);
      if (pool) requestState.getStore()!.store = restored;
      else localStore = restored;
      logAudit({
        actorUserId: owner.user.id,
        actorEmail: owner.user.email,
        actorRole: 'PLATFORM_OWNER',
        action: 'Restored store from verified backup snapshot',
        targetType: 'backup',
        targetId: verified.record.id,
        targetSummary: verified.record.filename,
        ip: req.ip,
      });
      saveStore(currentStore());
      res.json({ ok: true, restored: verified.record });
    } catch (err) {
      recordServerError(req, 400, err instanceof Error ? err.message : 'Backup restore failed.', owner.user.id);
      res.status(400).json({ error: sanitizePublicError(err) });
    }
  });

  // Profile & Settings
  app.patch('/api/user/profile', (req, res) => {
    const auth = requireAuth(req, res);
    if (!auth) return;
    const { user, session } = auth;
    const { name, roleTitle, activeWorkspaceId, timezone, notificationPreferences } = req.body as Partial<UserAccount>;
    if (name?.trim()) user.name = name.trim().slice(0, 100);
    if (roleTitle?.trim()) user.roleTitle = roleTitle.trim().slice(0, 100);
    if (timezone) {
      user.timezone = normalizeTimezone(timezone, user.timezone ?? 'Asia/Kolkata');
    }
    if (activeWorkspaceId) {
      const isDemo = Boolean(user.isDemoAccount || DEMO_USER_IDS.has(user.id));
      if (!isDemo && activeWorkspaceId === DEMO_WORKSPACE_ID) {
        res.status(403).json({ error: 'Demo workspace cannot be attached to a real account.' });
        return;
      }
      const member = currentStore().workspaces.find((w) => w.id === activeWorkspaceId)?.members.find((m) => m.userId === user.id);
      if (!member) {
        res.status(403).json({ error: 'Not a member of requested workspace.' });
        return;
      }
      user.activeWorkspaceId = activeWorkspaceId;
    }
    if (notificationPreferences && typeof notificationPreferences === 'object') {
      user.notificationPreferences = {
        goalAlerts:
          typeof notificationPreferences.goalAlerts === 'boolean'
            ? notificationPreferences.goalAlerts
            : user.notificationPreferences.goalAlerts,
        anomalyAlerts:
          typeof notificationPreferences.anomalyAlerts === 'boolean'
            ? notificationPreferences.anomalyAlerts
            : user.notificationPreferences.anomalyAlerts,
        reportUpdates:
          typeof notificationPreferences.reportUpdates === 'boolean'
            ? notificationPreferences.reportUpdates
            : user.notificationPreferences.reportUpdates,
      };
    }
    saveStore(currentStore());
    res.json({ bundle: buildBundleForUser(user, Boolean(session.impersonatorUserId)) });
  });

  // Workspace CRUD & RBAC
  app.post('/api/workspaces', (req, res) => {
    const auth = requireAuth(req, res);
    if (!auth) return;
    const { user, session } = auth;
    if (user.isDemoAccount || DEMO_USER_IDS.has(user.id)) {
      res.status(403).json({ error: 'Demo accounts are restricted to the Demo Workspace.' });
      return;
    }
    const { name, description, plan } = req.body as {
      name?: string;
      description?: string;
      plan?: Workspace['plan'];
    };
    if (!name?.trim()) {
      res.status(400).json({ error: 'Workspace name is required.' });
      return;
    }
    const wsId = makeId('ws');
    const now = new Date().toISOString();
    const ws: Workspace = {
      id: wsId,
      name: name.trim(),
      description: description?.trim() || 'Team analytics workspace',
      plan: plan && ['Free', 'Pro', 'Business'].includes(plan) ? plan : 'Pro',
      ownerId: user.id,
      createdAt: now,
      members: [
        { id: makeId('mem'), userId: user.id, name: user.name, email: user.email, role: 'OWNER', joinedAt: now },
      ],
      invitations: [],
      activity: [
        { id: makeId('act'), workspaceId: wsId, actorName: user.name, action: 'Created workspace', target: name.trim(), timestamp: now },
      ],
    };
    currentStore().workspaces.push(ws);
    user.activeWorkspaceId = wsId;
    saveStore(currentStore());
    res.status(201).json({ bundle: buildBundleForUser(user, Boolean(session.impersonatorUserId)) });
  });

  app.patch('/api/workspaces/:id', (req, res) => {
    const perm = requireWorkspacePermission(req, res, req.params.id, ['OWNER', 'ADMIN']);
    if (!perm) return;
    const ws = currentStore().workspaces.find((w) => w.id === req.params.id)!;
    const { name, description, plan } = req.body as { name?: string; description?: string; plan?: Workspace['plan'] };
    if (name?.trim()) ws.name = name.trim();
    if (description !== undefined) ws.description = description.trim();
    if (plan && ['Free', 'Pro', 'Business'].includes(plan)) ws.plan = plan;
    ws.activity.unshift({
      id: makeId('act'),
      workspaceId: ws.id,
      actorName: perm.user.name,
      action: 'Updated workspace settings',
      target: ws.name,
      timestamp: new Date().toISOString(),
    });
    saveStore(currentStore());
    res.json({ bundle: buildBundleForUser(perm.user, Boolean(perm.session.impersonatorUserId)) });
  });

  app.post('/api/workspaces/:id/invite', (req, res) => {
    const perm = requireWorkspacePermission(req, res, req.params.id, ['OWNER', 'ADMIN']);
    if (!perm) return;
    const ws = currentStore().workspaces.find((w) => w.id === req.params.id)!;
    const limits = PLAN_LIMITS[ws.plan] ?? PLAN_LIMITS.Pro;
    const pendingCount = ws.invitations.filter((i) => i.status === 'Pending').length;
    if (ws.members.length + pendingCount >= limits.members) {
      res.status(403).json({
        error: `${ws.plan} plan member quota (${limits.members}) reached. Upgrade your workspace plan to invite more members.`,
      });
      return;
    }
    const { email, role } = req.body as { email?: string; role?: WorkspaceRole };
    if (!email?.trim() || !role || !['ADMIN', 'EDITOR', 'VIEWER'].includes(role)) {
      res.status(400).json({ error: 'Valid email and role (ADMIN, EDITOR, VIEWER) required.' });
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (ws.members.some((m) => m.email.toLowerCase() === cleanEmail)) {
      res.status(409).json({ error: `${cleanEmail} is already a member of this workspace.` });
      return;
    }
    const inv = {
      id: makeId('inv'),
      workspaceId: ws.id,
      email: cleanEmail,
      role,
      token: crypto.randomBytes(12).toString('hex'),
      status: 'Pending' as const,
      invitedBy: perm.user.name,
      createdAt: new Date().toISOString(),
    };
    ws.invitations.unshift(inv);
    ws.activity.unshift({
      id: makeId('act'),
      workspaceId: ws.id,
      actorName: perm.user.name,
      action: `Invited ${cleanEmail} as ${role}`,
      target: ws.name,
      timestamp: new Date().toISOString(),
    });
    saveStore(currentStore());
    res.status(201).json({ bundle: buildBundleForUser(perm.user, Boolean(perm.session.impersonatorUserId)) });
  });

  app.post('/api/invitations/accept', (req, res) => {
    const auth = requireAuth(req, res);
    if (!auth) return;
    const isDemo = Boolean(auth.user.isDemoAccount || DEMO_USER_IDS.has(auth.user.id));
    if (isDemo) {
      res.status(403).json({ error: 'Demo accounts cannot accept production workspace invitations.' });
      return;
    }
    const { token } = req.body as { token?: string };
    const cleanToken = (token ?? '').trim();
    if (!cleanToken) {
      res.status(400).json({ error: 'Invitation token is required.' });
      return;
    }
    const ws = currentStore().workspaces.find(
      (w) => w.id !== DEMO_WORKSPACE_ID && w.invitations.some((inv) => inv.token === cleanToken && inv.status === 'Pending')
    );
    if (!ws) {
      res.status(404).json({ error: 'Invitation token is invalid, expired, or already used.' });
      return;
    }
    const inv = ws.invitations.find((i) => i.token === cleanToken && i.status === 'Pending')!;
    if (inv.email.toLowerCase() !== auth.user.email.toLowerCase()) {
      res.status(403).json({ error: 'This invitation token was issued to a different email address.' });
      return;
    }
    const limits = PLAN_LIMITS[ws.plan] ?? PLAN_LIMITS.Pro;
    const alreadyMember = ws.members.some((m) => m.userId === auth.user.id);
    if (!alreadyMember && ws.members.length >= limits.members) {
      res.status(403).json({
        error: `${ws.plan} plan member quota (${limits.members}) reached.`,
      });
      return;
    }
    if (!alreadyMember) {
      ws.members.push({
        id: makeId('mem'),
        userId: auth.user.id,
        name: auth.user.name,
        email: auth.user.email,
        role: inv.role,
        joinedAt: new Date().toISOString(),
      });
    }
    inv.status = 'Accepted';
    auth.user.activeWorkspaceId = ws.id;
    ws.activity.unshift({
      id: makeId('act'),
      workspaceId: ws.id,
      actorName: auth.user.name,
      action: `Accepted workspace invitation as ${inv.role}`,
      target: ws.name,
      timestamp: new Date().toISOString(),
    });
    saveStore(currentStore());
    res.json({ bundle: buildBundleForUser(auth.user, Boolean(auth.session.impersonatorUserId)) });
  });

  app.patch('/api/workspaces/:id/members/:memberId', (req, res) => {
    const perm = requireWorkspacePermission(req, res, req.params.id, ['OWNER', 'ADMIN']);
    if (!perm) return;
    const ws = currentStore().workspaces.find((w) => w.id === req.params.id)!;
    const member = ws.members.find((m) => m.id === req.params.memberId);
    if (!member) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    if (member.role === 'OWNER') {
      res.status(400).json({ error: 'Workspace owner role cannot be modified.' });
      return;
    }
    const { role } = req.body as { role?: WorkspaceRole };
    if (!role || !['ADMIN', 'EDITOR', 'VIEWER'].includes(role)) {
      res.status(400).json({ error: 'Valid role required.' });
      return;
    }
    member.role = role;
    saveStore(currentStore());
    res.json({ bundle: buildBundleForUser(perm.user, Boolean(perm.session.impersonatorUserId)) });
  });

  app.delete('/api/workspaces/:id/members/:memberId', (req, res) => {
    const perm = requireWorkspacePermission(req, res, req.params.id, ['OWNER', 'ADMIN']);
    if (!perm) return;
    const ws = currentStore().workspaces.find((w) => w.id === req.params.id)!;
    const member = ws.members.find((m) => m.id === req.params.memberId);
    if (!member) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    if (member.role === 'OWNER') {
      res.status(400).json({ error: 'Cannot remove workspace owner.' });
      return;
    }
    ws.members = ws.members.filter((m) => m.id !== req.params.memberId);
    saveStore(currentStore());
    res.json({ bundle: buildBundleForUser(perm.user, Boolean(perm.session.impersonatorUserId)) });
  });

  // Datasets CRUD
  app.get('/api/datasets/:id', (req, res) => {
    const existing = currentStore().datasets.find((d) => d.id === req.params.id);
    if (!existing) {
      const auth = requireAuth(req, res);
      if (!auth) return;
      res.status(404).json({ error: 'Dataset not found.' });
      return;
    }
    const perm = requireWorkspacePermission(req, res, existing.workspaceId, ['OWNER', 'ADMIN', 'EDITOR', 'VIEWER']);
    if (!perm) return;
    res.json({ dataset: existing });
  });

  app.post('/api/datasets', (req, res) => {
    const { dataset: rawDataset } = req.body as { dataset?: Dataset };
    if (!rawDataset?.workspaceId || !rawDataset.name || !Array.isArray(rawDataset.rows)) {
      res.status(400).json({ error: 'Valid dataset payload is required.' });
      return;
    }
    const perm = requireWorkspacePermission(req, res, rawDataset.workspaceId, ['OWNER', 'ADMIN', 'EDITOR']);
    if (!perm) return;
    if (rawDataset.id && typeof rawDataset.id !== 'string') {
      res.status(400).json({error:'Invalid dataset identifier.'});
      return;
    }
    if (rawDataset.id) {
      const existingById = currentStore().datasets.find((d) => d.id === rawDataset.id);
      if (existingById) {
        if (existingById.workspaceId !== rawDataset.workspaceId) {
          res.status(403).json({ error: 'Dataset identifier is not permitted for this workspace.' });
          return;
        }
        res.status(409).json({ error: 'Dataset with this identifier already exists.' });
        return;
      }
    }
    const dataset: Dataset = {
      ...sanitizeDatasetInput(rawDataset),
      id: rawDataset.id || makeId('ds'),
      workspaceId: rawDataset.workspaceId,
      ownerId: perm.user.id,
      ownerName: perm.user.name,
    };
    const ws = currentStore().workspaces.find((w) => w.id === dataset.workspaceId);
    const limits = PLAN_LIMITS[ws?.plan ?? 'Pro'] ?? PLAN_LIMITS.Pro;
    const wsDatasets = currentStore().datasets.filter((d) => d.workspaceId === dataset.workspaceId);
    if (wsDatasets.length >= limits.datasets) {
      res.status(403).json({
        error: `${ws?.plan ?? 'Pro'} plan dataset quota (${limits.datasets}) reached. Upgrade plan or remove an unused dataset.`,
      });
      return;
    }
    const currentBytes = wsDatasets.reduce((acc, d) => acc + (d.fileSizeBytes || 0), 0);
    if (currentBytes + (dataset.fileSizeBytes || 0) > limits.storageMb * 1024 * 1024) {
      res.status(403).json({
        error: `${ws?.plan ?? 'Pro'} plan storage quota (${limits.storageMb} MB) exceeded.`,
      });
      return;
    }

    currentStore().datasets.unshift(dataset);

    // Ensure newly uploaded datasets get starter KPIs immediately for KPI Engine & KPI Goals
    const numCols = dataset.columns.filter((c) => c.type === 'number');
    const dimCol = dataset.columns.find((c) => c.type === 'string')?.name;
    const nowIso = new Date().toISOString();
    const existingDsKpis = currentStore().kpis.filter((k) => k.datasetId === dataset.id);
    if (existingDsKpis.length === 0) {
      const kpiCols = numCols.length > 0 ? numCols.slice(0, 2) : dataset.columns.slice(0, 1);
      const generatedKpis: KPIDefinition[] = kpiCols.map((col) => {
        const isNum = col.type === 'number';
        const isRate = /pct|rate|margin|churn|percent/i.test(col.name);
        const isMoney = /rev|sales|cost|price|profit|amount|budget|income/i.test(col.name);
        const agg = !isNum ? 'count' : isRate ? 'avg' : 'sum';
        return {
          id: makeId('kpi'),
          workspaceId: dataset.workspaceId,
          datasetId: dataset.id,
          name: `${agg === 'avg' ? 'Average' : agg === 'count' ? 'Count' : 'Total'} ${col.name}`,
          description: `Auto-configured ${agg.toUpperCase()} KPI on ${col.name}`,
          metricColumn: col.name,
          aggregation: agg,
          dimensionColumn: dimCol,
          filters: [],
          format: isMoney ? 'currency' : isRate ? 'percent' : 'number',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      });
      currentStore().kpis.unshift(...generatedKpis);
    }

    // Run deterministic profiling, anomaly scan, and recommendations automatically
    const profile = profileDataset(dataset);
    const quality = evaluateDataQuality(dataset, profile);
    const anomalies = detectAnomalies(dataset, profile);
    currentStore().anomalies.unshift(...anomalies);

    const recs = generateDeterministicRecommendations(dataset, quality, currentStore().kpis, anomalies, currentStore().goals);
    currentStore().recommendations.unshift(...recs);

    ws?.activity.unshift({
      id: makeId('act'),
      workspaceId: dataset.workspaceId,
      actorName: perm.user.name,
      action: 'Imported dataset',
      target: dataset.name,
      timestamp: new Date().toISOString(),
    });
    saveStore(currentStore());
    res.status(201).json({ bundle: buildBundleForUser(perm.user, Boolean(perm.session.impersonatorUserId)) });
  });

  app.put('/api/datasets/:id', (req, res) => {
    const existing = currentStore().datasets.find((d) => d.id === req.params.id);
    if (!existing) {
      const auth = requireAuth(req, res);
      if (!auth) return;
      res.status(404).json({ error: 'Dataset not found.' });
      return;
    }
    const perm = requireWorkspacePermission(req, res, existing.workspaceId, ['OWNER', 'ADMIN', 'EDITOR']);
    if (!perm) return;
    const { dataset } = req.body as { dataset?: Dataset };
    if (!dataset) {
      res.status(400).json({ error: 'Dataset payload required.' });
      return;
    }
    const sanitizedDataset: Dataset = {
      ...sanitizeDatasetInput(dataset),
      id: existing.id,
      workspaceId: existing.workspaceId,
      ownerId: existing.ownerId,
      ownerName: existing.ownerName,
    };
    const ws = currentStore().workspaces.find(w=>w.id===existing.workspaceId);
    const used = currentStore().datasets.filter(d=>d.workspaceId===existing.workspaceId && d.id!==existing.id)
      .reduce((sum,d)=>sum+(d.fileSizeBytes || 0),0);
    if (used + sanitizedDataset.fileSizeBytes > PLAN_LIMITS[ws?.plan ?? 'Pro'].storageMb * 1024 * 1024) {
      res.status(403).json({error:'Workspace storage quota exceeded.'});
      return;
    }
    currentStore().datasets = currentStore().datasets.map((d) => (d.id === req.params.id ? sanitizedDataset : d));

    // Recalculate anomalies, goals, and recommendations for this dataset
    const profile = profileDataset(sanitizedDataset);
    const quality = evaluateDataQuality(sanitizedDataset, profile);
    const newAnomalies = detectAnomalies(sanitizedDataset, profile);
    currentStore().anomalies = [
      ...currentStore().anomalies.filter((a) => a.datasetId !== sanitizedDataset.id),
      ...newAnomalies,
    ];
    currentStore().goals = currentStore().goals.map((g) => {
      if (g.datasetId !== sanitizedDataset.id) return g;
      const kpi = currentStore().kpis.find((k) => k.id === g.kpiId);
      return kpi ? evaluateGoalProgress(sanitizedDataset, kpi, g) : g;
    });
    const newRecs = generateDeterministicRecommendations(
      sanitizedDataset,
      quality,
      currentStore().kpis,
      newAnomalies,
      currentStore().goals
    );
    currentStore().recommendations = [
      ...currentStore().recommendations.filter((r) => r.datasetId !== sanitizedDataset.id),
      ...newRecs,
    ];
    saveStore(currentStore());
    res.json({ bundle: buildBundleForUser(perm.user, Boolean(perm.session.impersonatorUserId)) });
  });

  app.delete('/api/datasets/:id', (req, res) => {
    const existing = currentStore().datasets.find((d) => d.id === req.params.id);
    if (!existing) {
      const auth = requireAuth(req, res);
      if (!auth) return;
      res.status(404).json({ error: 'Dataset not found.' });
      return;
    }
    const perm = requireWorkspacePermission(req, res, existing.workspaceId, ['OWNER', 'ADMIN', 'EDITOR']);
    if (!perm) return;
    const id = req.params.id;
    currentStore().datasets = currentStore().datasets.filter((d) => d.id !== id);
    currentStore().kpis = currentStore().kpis.filter((k) => k.datasetId !== id);
    currentStore().dashboards = currentStore().dashboards.filter((d) => d.datasetId !== id);
    currentStore().anomalies = currentStore().anomalies.filter((a) => a.datasetId !== id);
    currentStore().recommendations = currentStore().recommendations.filter((r) => r.datasetId !== id);
    currentStore().goals = currentStore().goals.filter((g) => g.datasetId !== id);
    currentStore().scenarios = currentStore().scenarios.filter((s) => s.datasetId !== id);
    currentStore().stories = currentStore().stories.filter(s => s.datasetId !== id);
    currentStore().reports = currentStore().reports.filter(r => r.datasetId !== id);
    currentStore().scheduledReports = currentStore().scheduledReports.filter(r => r.datasetId !== id);
    saveStore(currentStore());
    res.json({ bundle: buildBundleForUser(perm.user, Boolean(perm.session.impersonatorUserId)) });
  });

  app.get('/api/dashboards/:id', (req, res) => {
    const existing = currentStore().dashboards.find((d) => d.id === req.params.id);
    if (!existing) {
      const auth = requireAuth(req, res);
      if (!auth) return;
      res.status(404).json({ error: 'Dashboard not found.' });
      return;
    }
    const perm = requireWorkspacePermission(req, res, existing.workspaceId, ['OWNER', 'ADMIN', 'EDITOR', 'VIEWER']);
    if (!perm) return;
    res.json({ dashboard: existing });
  });

  // Generic workspace entity sync endpoints with strict cross-tenant referential verification
  app.post('/api/workspace/:workspaceId/sync', (req, res) => {
    const { workspaceId } = req.params;
    const perm = requireWorkspacePermission(req, res, workspaceId, ['OWNER', 'ADMIN', 'EDITOR']);
    if (!perm) return;
    const body = (req.body ?? {}) as Partial<DataraStore>;


    for (const key of syncKeys) {
      const val = body[key];
      if (val !== undefined && !Array.isArray(val)) {
        res.status(400).json({ error: `Invalid payload: ${key} must be an array.` });
        return;
      }
    }

    const allowedDatasetIds = new Set(
      currentStore().datasets.filter((d) => d.workspaceId === workspaceId).map((d) => d.id)
    );

    const hasForeignDatasetRef = (items?: Array<{ datasetId?: string }>): boolean => {
      if (!Array.isArray(items)) return false;
      return items.some((i) => Boolean(i?.datasetId) && !allowedDatasetIds.has(i.datasetId!));
    };

    if (
      hasForeignDatasetRef(body.kpis) ||
      hasForeignDatasetRef(body.dashboards) ||
      hasForeignDatasetRef(body.anomalies) ||
      hasForeignDatasetRef(body.recommendations) ||
      hasForeignDatasetRef(body.goals) ||
      hasForeignDatasetRef(body.scenarios) ||
      hasForeignDatasetRef(body.stories) ||
      hasForeignDatasetRef(body.reports) ||
      hasForeignDatasetRef(body.scheduledReports)
    ) {
      recordServerError(req, 403, 'Rejected cross-workspace dataset reference in /sync.', perm.user.id);
      res.status(403).json({ error: 'Cross-workspace dataset reference rejected.' });
      return;
    }

    const hasForeignEntityId = <T extends { id?: string; workspaceId: string }>(
      existing: T[],
      incoming?: T[]
    ): boolean => {
      if (!Array.isArray(incoming)) return false;
      const foreignIds = new Set(existing.filter((item) => item.workspaceId !== workspaceId).map((item) => item.id));
      return incoming.some((item) => Boolean(item?.id) && foreignIds.has(item.id!));
    };

    if (
      hasForeignEntityId(currentStore().kpis, body.kpis) ||
      hasForeignEntityId(currentStore().dashboards, body.dashboards) ||
      hasForeignEntityId(currentStore().anomalies, body.anomalies) ||
      hasForeignEntityId(currentStore().recommendations, body.recommendations) ||
      hasForeignEntityId(currentStore().goals, body.goals) ||
      hasForeignEntityId(currentStore().scenarios, body.scenarios) ||
      hasForeignEntityId(currentStore().stories, body.stories) ||
      hasForeignEntityId(currentStore().reports, body.reports) ||
      hasForeignEntityId(currentStore().scheduledReports, body.scheduledReports) ||
      hasForeignEntityId(currentStore().notifications, body.notifications)
    ) {
      recordServerError(req, 403, 'Rejected cross-workspace entity identifier collision in /sync.', perm.user.id);
      res.status(403).json({ error: 'Cross-workspace entity identifier rejected.' });
      return;
    }

    if (Array.isArray(body.goals)) {
      const foreignKpiIds = new Set(currentStore().kpis.filter((k) => k.workspaceId !== workspaceId).map((k) => k.id));
      if (body.goals.some((g) => Boolean(g?.kpiId) && foreignKpiIds.has(g.kpiId))) {
        recordServerError(req, 403, 'Rejected cross-workspace KPI reference in /sync.', perm.user.id);
        res.status(403).json({ error: 'Cross-workspace KPI reference rejected.' });
        return;
      }
    }

    if (Array.isArray(body.stories)) {
      const foreignDashIds = new Set(currentStore().dashboards.filter((d) => d.workspaceId !== workspaceId).map((d) => d.id));
      if (body.stories.some((s) => Boolean(s?.dashboardId) && foreignDashIds.has(s.dashboardId))) {
        recordServerError(req, 403, 'Rejected cross-workspace dashboard reference in /sync.', perm.user.id);
        res.status(403).json({ error: 'Cross-workspace dashboard reference rejected.' });
        return;
      }
    }

    if (body.dashboards) {
      const ws = currentStore().workspaces.find((w) => w.id === workspaceId);
      const limits = PLAN_LIMITS[ws?.plan ?? 'Pro'] ?? PLAN_LIMITS.Pro;
      const prevDashCount = currentStore().dashboards.filter((d) => d.workspaceId === workspaceId).length;
      if (body.dashboards.length > prevDashCount && body.dashboards.length > limits.dashboards) {
        res.status(403).json({
          error: `${ws?.plan ?? 'Pro'} plan dashboard quota (${limits.dashboards}) reached.`,
        });
        return;
      }
      const foreignShareTokens = new Set(
        currentStore().dashboards
          .filter((d) => d.workspaceId !== workspaceId && d.shareToken)
          .map((d) => d.shareToken!)
      );
      if (body.dashboards.some((d) => d.shareToken && foreignShareTokens.has(d.shareToken))) {
        recordServerError(req, 403, 'Rejected cross-workspace shareToken collision in /sync.', perm.user.id);
        res.status(403).json({ error: 'Share token conflicts with another workspace.' });
        return;
      }
      const existingDashMap = new Map(
        currentStore().dashboards.filter((d) => d.workspaceId === workspaceId).map((d) => [d.id, d])
      );
      body.dashboards = body.dashboards.map((d) => {
        const existingDash = existingDashMap.get(d.id);
        let nextShareToken: string | undefined;
        if (d.isPublicReadOnly) {
          if (existingDash?.shareToken && d.shareToken === existingDash.shareToken) {
            nextShareToken = existingDash.shareToken;
          } else {
            nextShareToken = generateSecureToken(16);
          }
        }
        return {
          ...d,
          shareToken: nextShareToken,
        };
      });
    }

    const versions = syncVersions(workspaceId);
    for (const key of syncKeys) {
      const list = body[key];
      if (!list) continue;
      if (list.some(item => typeof item?.id !== 'string' || !item.id) || new Set(list.map(item=>item.id)).size !== list.length) {
        res.status(400).json({error:'Missing or duplicate record ID.'});
        return;
      }
      if (req.body.syncVersions?.[key] !== versions[key]) {
        res.status(409).json({error:'This collection changed. Reload the workspace before saving again.'});
        return;
      }
    }
    if (body.scheduledReports) {
      const existing = new Map(currentStore().scheduledReports.filter(c=>c.workspaceId === workspaceId).map(c=>[c.id,c]));
      if (body.scheduledReports.some(c=>!allowedDatasetIds.has(c.datasetId) ||
          typeof c.reportTitle !== 'string' || !c.reportTitle.trim() || c.reportTitle.length > 240 ||
          !['Daily','Weekly','Monthly'].includes(c.frequency) || typeof c.enabled !== 'boolean' ||
          (c.dashboardId && !currentStore().dashboards.some(d=>d.id===c.dashboardId && d.workspaceId===workspaceId && d.datasetId===c.datasetId)))) {
        res.status(400).json({error:'Check the report title, dataset, dashboard and frequency.'});
        return;
      }
      body.scheduledReports = body.scheduledReports.map(c=>scheduleConfig(c,existing.get(c.id)));
    }
    const replaceForWs = <T extends { workspaceId: string }>(arr: T[], incoming?: T[]): T[] => {
      if (!incoming) return arr;
      return [...arr.filter((item) => item.workspaceId !== workspaceId), ...incoming.map((i) => ({ ...i, workspaceId }))];
    };

    if (body.kpis) currentStore().kpis = replaceForWs(currentStore().kpis, body.kpis);
    if (body.dashboards) currentStore().dashboards = replaceForWs(currentStore().dashboards, body.dashboards);
    if (body.anomalies) currentStore().anomalies = replaceForWs(currentStore().anomalies, body.anomalies);
    if (body.recommendations) currentStore().recommendations = replaceForWs(currentStore().recommendations, body.recommendations);
    if (body.goals) currentStore().goals = replaceForWs(currentStore().goals, body.goals);
    if (body.scenarios) currentStore().scenarios = replaceForWs(currentStore().scenarios, body.scenarios);
    if (body.stories) currentStore().stories = replaceForWs(currentStore().stories, body.stories);
    if (body.reports) currentStore().reports = replaceForWs(currentStore().reports, body.reports);
    if (body.scheduledReports) currentStore().scheduledReports = replaceForWs(currentStore().scheduledReports, body.scheduledReports);
    if (body.notifications) currentStore().notifications = replaceForWs(currentStore().notifications, body.notifications);

    saveStore(currentStore());
    res.json({ bundle: buildBundleForUser(perm.user, Boolean(perm.session.impersonatorUserId)) });
  });

  app.post('/api/workspace/:workspaceId/reports/:id/run', (req,res)=>{
    const {workspaceId,id} = req.params;
    const perm = requireWorkspacePermission(req,res,workspaceId,['OWNER','ADMIN','EDITOR']);
    if (!perm) return;
    const state = currentStore();
    const cfg = state.scheduledReports.find(c=>c.workspaceId===workspaceId && c.id===id);
    if (!cfg) { res.status(404).json({error:'Schedule not found.'}); return; }
    const updated = compileReports(state,new Date(),cfg);
    saveStore(updated);
    Object.assign(state,updated);
    res.json({bundle:buildBundleForUser(perm.user,Boolean(perm.session.impersonatorUserId))});
  });

  // Public Shared Dashboard read-only lookup (sanitized projection: no owner PII or raw cleaning snapshots)
  app.get('/api/shared/:token', (req, res) => {
    const dash = currentStore().dashboards.find((d) => d.shareToken === req.params.token && d.isPublicReadOnly);
    if (!dash) {
      res.status(404).json({ error: 'Shared dashboard link is invalid or has been revoked.' });
      return;
    }
    const rawDs = currentStore().datasets.find((d) => d.id === dash.datasetId && d.workspaceId === dash.workspaceId) ?? null;
    const dataset = rawDs
      ? {
          ...rawDs,
          ownerId: 'redacted',
          ownerName: 'Workspace',
          originalRows: [],
          originalColumns: [],
          cleaningHistory: [],
        }
      : null;
    const kpis = currentStore().kpis.filter((k) => k.workspaceId === dash.workspaceId);
    const anomalies = currentStore().anomalies.filter((a) => a.workspaceId === dash.workspaceId && a.datasetId === dash.datasetId);
    const recommendations = currentStore().recommendations.filter(
      (r) => r.workspaceId === dash.workspaceId && r.datasetId === dash.datasetId
    );
    const goals = currentStore().goals.filter((g) => g.workspaceId === dash.workspaceId && g.datasetId === dash.datasetId);
    res.json({ dashboard: dash, dataset, kpis, anomalies, recommendations, goals });
  });

  // Server-side AI Data Analyst (Deterministic Query Planning & Calculation -> Verified Gemini Interpretation)
  app.post('/api/ai/analyst', aiRateLimiter, async (req, res) => {
    const { workspaceId, datasetId, question, format = 'Analysis', history = [] } = req.body as {
      workspaceId?: string;
      datasetId?: string;
      question?: string;
      format?: 'Quick Answer' | 'Analysis' | 'Deep Analysis';
      history?: { role?: string; content?: string }[];
    };

    if (!workspaceId || !datasetId || !question?.trim()) {
      res.status(400).json({ error: 'Workspace, dataset, and question are required.' });
      return;
    }
    const perm = requireWorkspacePermission(req, res, workspaceId, ['OWNER', 'ADMIN', 'EDITOR', 'VIEWER']);
    if (!perm) return;

    const ws = currentStore().workspaces.find((w) => w.id === workspaceId);
    const limits = PLAN_LIMITS[ws?.plan ?? 'Pro'] ?? PLAN_LIMITS.Pro;
    if (externalNarratives() && getWorkspaceAiCount(ws) >= limits.aiRequests) {
      res.status(429).json({
        error: `${ws?.plan ?? 'Pro'} plan AI request quota (${limits.aiRequests}) reached. Upgrade plan to continue.`,
      });
      return;
    }

    const dataset = currentStore().datasets.find((d) => d.id === datasetId && d.workspaceId === workspaceId);
    if (!dataset) {
      res.status(404).json({ error: 'Selected dataset not found in workspace.' });
      return;
    }

    const profile = profileDataset(dataset);
    const quality = evaluateDataQuality(dataset, profile);
    const colSummary = dataset.columns.map((c) => `${c.name} (${c.type})`).join(', ');
    const numericCols = dataset.columns.filter((c) => c.type === 'number').map((c) => c.name);
    const catCols = dataset.columns.filter((c) => c.type === 'string').map((c) => c.name);
    const dateCols = dataset.columns.filter((c) => c.type === 'date').map((c) => c.name);

    // Step 1: Deterministic query routing (preserves AI quota and never invents column names)
    const plan = planDeterministicQuery(dataset, question);
    const validMetric = plan.metricColumn;
    const validDim = plan.dimensionColumn;
    const validAgg = plan.aggregation;

    // Step 2: Execute deterministic analytics engine (NEVER let LLM calculate numbers)
    let verifiedResultText = '';
    let tableData: AIAnalystMessage['tableData'] | undefined;
    let chartData: AIAnalystMessage['chartData'] | undefined;
    let provenance = buildProvenance({
      label: 'AI interpretation',
      dataset,
      sourceColumns: validMetric ? [validMetric] : [],
      operation: `AI Analyst (${plan.intent})`,
      formula: 'Deterministic engine execution followed by Gemini explanation',
      rowsConsidered: dataset.rows.length,
      aiInvolvement: 'Gemini narrative over verified deterministic engine execution',
      evidenceSummary: 'Grounded in Datara Deterministic Engine',
    });

    if (plan.intent === 'data_quality') {
      verifiedResultText = `Dataset "${dataset.name}" achieved an Overall Quality Score of ${quality.overallScore}%. Weighted formula: ${quality.formulaDescription}. Dimension scores: ${quality.dimensions.map((d) => `${d.label} ${d.score}%`).join(', ')}. ${
        quality.issues.length > 0
          ? `Identified ${quality.issues.length} hygiene findings: ${quality.issues.slice(0, 4).map((i) => `${i.title} (${i.affectedCount})`).join('; ')}.`
          : 'No data hygiene issues detected.'
      }`;
      tableData = {
        columns: ['Dimension', 'Score (%)', 'Weight'],
        rows: quality.dimensions.map((d) => [d.label, d.score, `${Math.round(d.weight * 100)}%`]),
      };
    } else if (plan.intent === 'anomaly') {
      const anoms = detectAnomalies(dataset, profile);
      verifiedResultText =
        anoms.length > 0
          ? `Detected ${anoms.length} statistical anomalies (|z| >= 2.2) in "${dataset.name}": ${anoms
              .slice(0, 5)
              .map((a) => `${a.metricColumn} at ${a.dimensionLabel} = ${a.observedValue} (z=${a.zScore}, ${a.deviationPct >= 0 ? '+' : ''}${a.deviationPct}%)`)
              .join('; ')}.`
          : `No statistical anomalies with |z| >= 2.2 were detected across numeric columns in "${dataset.name}".`;
      if (anoms.length > 0) {
        tableData = {
          columns: ['Metric', 'Period/Segment', 'Observed', 'Baseline Mean', 'Z-Score', 'Severity'],
          rows: anoms.slice(0, 8).map((a) => [a.metricColumn, a.dimensionLabel, a.observedValue, a.baselineMean, a.zScore, a.severity]),
        };
      }
    } else if (plan.intent === 'correlation') {
      const corr = computeCorrelationMatrix(dataset);
      provenance = { ...corr.provenance, label: 'AI interpretation', aiInvolvement: 'Gemini narrative over deterministic Pearson correlations' };
      verifiedResultText =
        corr.pairs.length > 0
          ? `Strongest Pearson correlations in "${dataset.name}": ${corr.pairs
              .slice(0, 5)
              .map((p) => `${p.colA} vs ${p.colB}: r = ${p.r} (${p.strength}, n=${p.n})`)
              .join('; ')}.`
          : `Fewer than 2 numeric columns are available in "${dataset.name}" for correlation analysis.`;
      if (corr.pairs.length > 0) {
        tableData = {
          columns: ['Column A', 'Column B', 'Pearson r', 'Strength', 'Pairs (n)'],
          rows: corr.pairs.slice(0, 8).map((p) => [p.colA, p.colB, p.r, p.strength, p.n]),
        };
      }
    } else if (plan.intent === 'forecast' && dateCols.length > 0 && validMetric) {
      try {
        const fc = computeForecast(dataset, validDim ?? dateCols[0], validMetric, 6);
        provenance = { ...fc.provenance, label: 'Forecast', aiInvolvement: 'Gemini interpretation of deterministic OLS forecast' };
        verifiedResultText = fc.summaryText;
        chartData = {
          type: 'line',
          labelKey: validDim ?? dateCols[0],
          valueKey: validMetric,
          points: fc.points.map((p) => ({ label: p.period, value: p.actual ?? p.forecast ?? 0 })),
        };
        tableData = {
          columns: ['Period', 'Type', 'Value', '95% Interval'],
          rows: fc.points.slice(-8).map((p) => [
            p.period,
            p.isForecast ? 'Forecast' : 'Actual',
            p.actual ?? p.forecast ?? 0,
            p.isForecast ? `${p.lowerBound} to ${p.upperBound}` : 'Actual',
          ]),
        };
      } catch (err) {
        verifiedResultText = err instanceof Error ? err.message : 'Unable to compute forecast.';
      }
    } else if (plan.intent === 'summary') {
      const numSummaries = profile.columns
        .filter((c) => c.type === 'number' && c.numeric)
        .map((c) => `${c.name}: sum=${c.numeric!.sum.toLocaleString(undefined, { maximumFractionDigits: 1 })}, mean=${c.numeric!.mean.toFixed(2)}, min=${c.numeric!.min}, max=${c.numeric!.max}`);
      verifiedResultText = `Dataset "${dataset.name}" contains ${profile.rowCount} rows and ${profile.columnCount} columns (${profile.missingValues} missing cells, ${profile.duplicateRows} duplicate rows) with an Overall Quality Score of ${quality.overallScore}%. Numeric column totals & averages: ${numSummaries.join(' | ') || 'none'}.`;
      tableData = {
        columns: ['Column', 'Type', 'Non-Null', 'Unique', 'Mean / Top Value'],
        rows: profile.columns.map((c) => [
          c.name,
          c.type,
          c.nonNullCount,
          c.uniqueCount,
          c.numeric ? c.numeric.mean.toFixed(2) : c.categorical?.topValues[0]?.value ?? c.date?.latest ?? '—',
        ]),
      };
    } else if (validMetric) {
      const dim = validDim ?? (plan.intent === 'trend' ? dateCols[0] : catCols[0]);
      const agg = computeAggregation(dataset, {
        metricColumn: validMetric,
        aggregation: validAgg,
        dimensionColumn: dim,
        sortOrder: plan.intent === 'trend' ? 'asc' : plan.sortOrder,
        limit: 12,
      });
      provenance = {
        ...agg.provenance,
        label: 'AI interpretation',
        aiInvolvement: 'Gemini explanation over deterministic aggregation',
      };
      let growthNote = '';
      if (plan.intent === 'trend' && agg.breakdown.length >= 2) {
        const first = agg.breakdown[0];
        const last = agg.breakdown[agg.breakdown.length - 1];
        const prev = agg.breakdown[agg.breakdown.length - 2];
        const mom = prev.value !== 0 ? (((last.value - prev.value) / Math.abs(prev.value)) * 100).toFixed(1) : 'N/A';
        const overall = first.value !== 0 ? (((last.value - first.value) / Math.abs(first.value)) * 100).toFixed(1) : 'N/A';
        growthNote = ` Latest period (${last.label}): ${last.value.toLocaleString(undefined, { maximumFractionDigits: 2 })}, period-over-period change vs ${prev.label}: ${mom}%, full-span change from ${first.label}: ${overall}%.`;
      }
      verifiedResultText = `${validAgg.toUpperCase()}(${validMetric}) = ${agg.value !== null ? agg.value.toLocaleString(undefined, { maximumFractionDigits: 2 }) : 'N/A'} across ${agg.provenance.rowsConsidered} rows.${growthNote}${
        agg.breakdown.length > 0
          ? ` Breakdown by ${dim}: ${agg.breakdown.slice(0, 8).map((b) => `${b.label} (${b.value.toLocaleString(undefined, { maximumFractionDigits: 2 })})`).join(', ')}.`
          : ''
      }`;
      if (agg.breakdown.length > 0) {
        chartData = {
          type: plan.intent === 'trend' ? 'line' : 'bar',
          labelKey: dim ?? 'Segment',
          valueKey: validMetric,
          points: agg.breakdown.map((b) => ({ label: b.label, value: Number(b.value.toFixed(2)) })),
        };
        tableData = {
          columns: [dim ?? 'Category', `${validAgg.toUpperCase()}(${validMetric})`, 'Rows'],
          rows: agg.breakdown.map((b) => [b.label, Number(b.value.toFixed(2)), b.count]),
        };
      }
    }

    const defaultFollowUps = [
      catCols[0] && numericCols[0] ? `Break down ${numericCols[0]} by ${catCols[0]}` : `Summarize ${dataset.name} data quality`,
      numericCols.length >= 2 ? `Show correlations across numeric columns` : `Detect anomalies in ${dataset.name}`,
      dateCols[0] && numericCols[0] ? `Forecast ${numericCols[0]} for the next 6 periods` : `Summarize ${dataset.name}`,
    ].slice(0, 3);

    if (!externalNarratives()) {
      const message: AIAnalystMessage = {
        id:makeId('msg'), role:'assistant', content:verifiedResultText || 'No matching calculation was found.',
        intent:plan.intent, format, tableData, chartData, followUpQuestions:defaultFollowUps,
        provenance:{...provenance, label:'Calculated by Datara', aiInvolvement:'Local calculation only'},
        timestamp:new Date().toISOString()
      };
      res.json({message,aiRequestsCount:getWorkspaceAiCount(ws)});
      return;
    }
    // Step 3: Single Gemini narrative call grounded strictly in verified deterministic output
    try {
      const ai = getGeminiClient();
      const depthInstruction =
        format === 'Quick Answer'
          ? 'Respond in 2 concise, direct sentences citing the exact verified numbers.'
          : format === 'Deep Analysis'
            ? 'Provide a structured 3-paragraph analytical interpretation citing the verified figures, segment dispersion, and concrete follow-up checks without inventing causality.'
            : 'Provide a clear 1-2 paragraph executive analysis citing the verified figures and key takeaway.';

      const priorTurns = Array.isArray(history)
        ? history
            .filter((h) => h && typeof h.content === 'string' && h.content.trim())
            .slice(-7, -1)
            .map((h) => `${h.role === 'user' ? 'User' : 'Analyst'}: ${String(h.content).slice(0, 320)}`)
            .join('\n')
        : '';

      const { result: narrativeResp, modelUsed } = await generateWithModelFallback((model) =>
        ai.models.generateContent({
          model,
          contents: `${priorTurns ? `Recent conversation context:\n${priorTurns}\n\n` : ''}User question: "${question}"
Dataset: "${dataset.name}"
Verified Deterministic Engine Output:
${verifiedResultText}

${depthInstruction}
Also propose 3 short analytical follow-up questions strictly answerable from columns (${colSummary}).`,
          config: {
            systemInstruction:
              'You are Datara AI Data Analyst. Strictly follow accuracy rules: never compute or alter numbers yourself, never claim unsupported causality, and clearly state if data is unavailable.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                answer: { type: Type.STRING },
                followUpQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['answer', 'followUpQuestions'],
            },
          },
        })
      );

      const parsedNarrative = parseGeminiJson<{
        answer?: string;
        followUpQuestions?: string[];
      }>(narrativeResp.text, {});

      provenance = { ...provenance, aiInvolvement: `${modelUsed} narrative over verified deterministic engine execution` };
      const updatedAiCount = incrementWorkspaceAiCount(ws);
      saveStore(currentStore());

      const message: AIAnalystMessage = {
        id: makeId('msg'),
        role: 'assistant',
        content: parsedNarrative.answer || verifiedResultText || 'Analysis completed.',
        intent: plan.intent || 'analysis',
        format,
        tableData,
        chartData,
        followUpQuestions:
          Array.isArray(parsedNarrative.followUpQuestions) && parsedNarrative.followUpQuestions.length > 0
            ? parsedNarrative.followUpQuestions.slice(0, 3)
            : defaultFollowUps,
        provenance,
        timestamp: new Date().toISOString(),
      };

      res.json({ message, aiRequestsCount: updatedAiCount });
    } catch (error) {
      // Surface upstream Gemini error explicitly while still delivering verified deterministic results
      const info = parseGeminiError(error);
      const hint =
        info.status === 400 || info.status === 401 || info.status === 403 || info.message.includes('GEMINI_API_KEY')
          ? 'Verify or configure a valid GEMINI_API_KEY in Settings > Secrets.'
          : info.quotaExhausted
            ? 'Narrative quota reached. Local calculations remain available.'
            : 'Upstream Gemini service is temporarily unavailable.';
      const deterministicProvenance = {
        ...provenance,
        label: 'Calculated by Datara' as const,
        aiInvolvement: `Gemini narrative unavailable (${info.status}); verified deterministic calculation displayed`,
      };
      const message: AIAnalystMessage = {
        id: makeId('msg'),
        role: 'assistant',
        content: verifiedResultText || `Unable to interpret "${question}" on "${dataset.name}".`,
        aiWarning: `${hint} (${info.message.split('\n')[0]}) — Showing verified deterministic engine calculation below.`,
        intent: `${plan.intent} (deterministic)`,
        format,
        tableData,
        chartData,
        followUpQuestions: defaultFollowUps,
        provenance: deterministicProvenance,
        timestamp: new Date().toISOString(),
      };
      res.json({ message, aiRequestsCount: getWorkspaceAiCount(ws) });
    }
  });

  // Server-side AI Anomaly Explanation
  app.post('/api/ai/explain-anomaly', aiRateLimiter, async (req, res) => {
    const { workspaceId, anomalyId } = req.body as { workspaceId?: string; anomalyId?: string };
    if (!workspaceId || !anomalyId) {
      res.status(400).json({ error: 'workspaceId and anomalyId required.' });
      return;
    }
    const perm = requireWorkspacePermission(req, res, workspaceId, ['OWNER', 'ADMIN', 'EDITOR', 'VIEWER']);
    if (!perm) return;
    const ws = currentStore().workspaces.find((w) => w.id === workspaceId);
    const limits = PLAN_LIMITS[ws?.plan ?? 'Pro'] ?? PLAN_LIMITS.Pro;
    if (externalNarratives() && getWorkspaceAiCount(ws) >= limits.aiRequests) {
      res.status(429).json({
        error: `${ws?.plan ?? 'Pro'} plan AI request quota (${limits.aiRequests}) reached. Upgrade plan to continue.`,
      });
      return;
    }
    const anomaly = currentStore().anomalies.find((a) => a.id === anomalyId && a.workspaceId === workspaceId);
    if (!anomaly) {
      res.status(404).json({ error: 'Anomaly not found.' });
      return;
    }
    if (!externalNarratives()) {
      const explanation = `${anomaly.metricColumn} in ${anomaly.dimensionLabel} measured ${anomaly.observedValue} against a mean of ${anomaly.baselineMean} (z-score ${anomaly.zScore}). Check the source rows and compare adjacent periods before drawing conclusions about the cause.`;
      res.json({explanation,aiRequestsCount:getWorkspaceAiCount(ws)});
      return;
    }
    try {
      const ai = getGeminiClient();
      const { result: resp } = await generateWithModelFallback((model) =>
        ai.models.generateContent({
          model,
          contents: `Explain this verified anomaly concisely in 3 sentences (what happened, which metric deviated, and what the analyst should investigate next). Do NOT invent a root cause.
Metric: ${anomaly.metricColumn}
Segment/Period: ${anomaly.dimensionLabel}
Observed Value: ${anomaly.observedValue}
Baseline Mean: ${anomaly.baselineMean}
Z-Score: ${anomaly.zScore}
Deviation: ${anomaly.deviationPct}%
Severity: ${anomaly.severity}`,
        })
      );
      const explanation = (resp.text ?? '').trim();
      anomaly.aiExplanation = explanation;
      const updatedAiCount = incrementWorkspaceAiCount(ws);
      saveStore(currentStore());
      res.json({ explanation, aiRequestsCount: updatedAiCount });
    } catch (error) {
      const info = parseGeminiError(error);
      recordServerError(req, info.status, info.message, perm.user.id);
      res.status(info.status).json({ error: sanitizePublicError(info.message) });
    }
  });

  // Server-side AI Dashboard Story Generation
  app.post('/api/ai/generate-story', aiRateLimiter, async (req, res) => {
    const { workspaceId, dashboardId, datasetId } = req.body as {
      workspaceId?: string;
      dashboardId?: string;
      datasetId?: string;
    };
    if (!workspaceId || !datasetId) {
      res.status(400).json({ error: 'workspaceId and datasetId required.' });
      return;
    }
    const perm = requireWorkspacePermission(req, res, workspaceId, ['OWNER', 'ADMIN', 'EDITOR']);
    if (!perm) return;
    const ws = currentStore().workspaces.find((w) => w.id === workspaceId);
    const limits = PLAN_LIMITS[ws?.plan ?? 'Pro'] ?? PLAN_LIMITS.Pro;
    if (externalNarratives() && getWorkspaceAiCount(ws) >= limits.aiRequests) {
      res.status(429).json({
        error: `${ws?.plan ?? 'Pro'} plan AI request quota (${limits.aiRequests}) reached. Upgrade plan to continue.`,
      });
      return;
    }

    const dataset = currentStore().datasets.find((d) => d.id === datasetId && d.workspaceId === workspaceId);
    if (!dataset) {
      res.status(404).json({ error: 'Dataset not found.' });
      return;
    }
    const candidates = currentStore().dashboards.filter(d=>d.workspaceId===workspaceId && d.datasetId===dataset.id);
    const dashboard = candidates.find(d=>d.id===dashboardId) ?? candidates[0];
    const profile = profileDataset(dataset);
    const quality = evaluateDataQuality(dataset, profile);
    const kpiSummaries = currentStore().kpis
      .filter((k) => k.datasetId === dataset.id && k.workspaceId === workspaceId)
      .map((k) => {
        const r = calculateKPI(dataset, k);
        return `${k.name}: ${r.formattedValue}${r.growthPct !== null && r.growthPct !== undefined ? ` (MoM ${r.growthPct.toFixed(1)}%)` : ''}`;
      });
    const anomalies = currentStore().anomalies.filter((a) => a.datasetId === dataset.id && a.workspaceId === workspaceId).slice(0, 3);
    const dateCol = dataset.columns.find((c) => c.type === 'date')?.name;
    const numCol = dataset.columns.find((c) => c.type === 'number')?.name;
    let forecastText = 'No multi-period time forecast available.';
    if (dateCol && numCol) {
      try {
        forecastText = computeForecast(dataset, dateCol, numCol, 6).summaryText;
      } catch {
        // ignore insufficient periods
      }
    }

    const remote = externalNarratives();
    try {
      let source = 'Local calculations';
      let parsed: Record<string,string> = {
        executive_summary: `${dataset.name} has ${profile.rowCount} rows across ${profile.columnCount} columns. The quality score is ${quality.overallScore}%.`,
        what_happened: `The current snapshot contains ${profile.missingValues} missing cells and ${profile.duplicateRows} duplicate rows.`,
        key_drivers: kpiSummaries.join('\n') || 'No KPIs are defined for this dataset.',
        risks: anomalies.map(a=>a.metricColumn + ' in ' + a.dimensionLabel + ' measured ' + a.observedValue + ' against a mean of ' + a.baselineMean + '.').join('\n') || 'No anomalies were flagged.',
        outlook: forecastText,
        recommended_actions: quality.issues.slice(0,3).map(i=>'Review ' + i.title + ' (' + i.affectedCount + ' affected).').join('\n') ||
          'Compare the current KPIs with the previous reporting period.'
      };
      if (remote) {
      const ai = getGeminiClient();
      const { result: resp, modelUsed } = await generateWithModelFallback((model) =>
        ai.models.generateContent({
          model,
          contents: `Generate an executive 6-section Dashboard Story strictly from this verified analytical evidence for "${dataset.name}" (${dataset.rows.length} rows):
KPIs: ${kpiSummaries.join(' | ') || 'None'}
Data Quality: ${quality.overallScore}% (${quality.issues.length} open issues)
Anomalies: ${anomalies.map((a) => `${a.title} at ${a.dimensionLabel} (${a.deviationPct}%)`).join(' | ') || 'None'}
Forecast: ${forecastText}

Never invent metrics or unsupported causality. Identify forecasts as forecasts.`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                executive_summary: { type: Type.STRING },
                what_happened: { type: Type.STRING },
                key_drivers: { type: Type.STRING },
                risks: { type: Type.STRING },
                outlook: { type: Type.STRING },
                recommended_actions: { type: Type.STRING },
              },
              required: ['executive_summary', 'what_happened', 'key_drivers', 'risks', 'outlook', 'recommended_actions'],
            },
          },
        })
      );
      const narrative = parseGeminiJson<Record<string, string>>(resp.text, {});
      for (const key of Object.keys(parsed)) {
        if (typeof narrative[key] === 'string' && narrative[key].trim()) parsed[key] = narrative[key];
      }
      source = modelUsed;
      }
      const story: DashboardStory = {
        id: makeId('story'),
        workspaceId,
        dashboardId: dashboard?.id ?? 'default',
        datasetId: dataset.id,
        title: `${dashboard?.name ?? dataset.name} — Executive Story`,
        generatedAt: new Date().toISOString(),
        sections: [
          { id: makeId('sec'), key: 'executive_summary', title: 'Executive Summary', content: parsed.executive_summary || '', evidenceRef: 'Verified KPIs', visible: true },
          { id: makeId('sec'), key: 'what_happened', title: 'What Happened', content: parsed.what_happened || '', evidenceRef: `Quality ${quality.overallScore}%`, visible: true },
          { id: makeId('sec'), key: 'key_drivers', title: 'Key Drivers', content: parsed.key_drivers || '', evidenceRef: 'Segment & Metric Breakdown', visible: true },
          { id: makeId('sec'), key: 'risks', title: 'Risks & Anomalies', content: parsed.risks || '', evidenceRef: `${anomalies.length} Flagged Anomalies`, visible: true },
          { id: makeId('sec'), key: 'outlook', title: 'Outlook (Forecast)', content: parsed.outlook || '', evidenceRef: 'OLS Deterministic Forecast', visible: true },
          { id: makeId('sec'), key: 'recommended_actions', title: 'Recommended Actions', content: parsed.recommended_actions || '', evidenceRef: 'Evidence-Backed Recommendations', visible: true },
        ],
        provenance: buildProvenance({
          label: remote ? 'AI interpretation' : 'Calculated by Datara',
          dataset,
          sourceColumns: dataset.columns.slice(0, 4).map((c) => c.name),
          operation: 'Executive Story Narrative',
          formula: 'Grounded narrative synthesis from deterministic KPIs, quality, anomalies, and forecast',
          rowsConsidered: dataset.rows.length,
          aiInvolvement: remote ? source + ' narrative synthesis' : 'Local calculations only',
          evidenceSummary: `${kpiSummaries.length} KPIs, ${anomalies.length} anomalies`,
        }),
      };
      currentStore().stories = [story, ...currentStore().stories.filter((s) => !(s.datasetId === dataset.id && s.workspaceId === workspaceId))];
      if (remote) incrementWorkspaceAiCount(ws);
      saveStore(currentStore());
      res.json({ story, bundle: buildBundleForUser(perm.user, Boolean(perm.session.impersonatorUserId)) });
    } catch (error) {
      const info = parseGeminiError(error);
      recordServerError(req, info.status, info.message, perm.user.id);
      res.status(info.status).json({ error: sanitizePublicError(info.message) });
    }
  });

  // Catch-all 404 for unknown /api routes so API misses never fall through to SPA HTML
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Error handler for API routes (sanitized message, structured log)
  app.use('/api', (err: Error, req: Request, res: Response, _next: NextFunction) => {
    if (!pool || requestState.getStore()) recordServerError(req, 500, err.message || 'Internal server error.');
    res.status(500).json({ error: sanitizePublicError(err) });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  // One catch-up snapshot per overdue schedule. No external mail or hosted job service.
  let compiling = false;
  const tickReports = async () => {
    if (compiling) return;
    compiling = true;
    try {
      const now = new Date();
      if (pool) {
        await transaction(pool,async db=>{
          const due = await db.query(`select 1 from datara."scheduledReports"
            where payload @> '{"automatic":true,"enabled":true}' and payload->>'nextRunAt' <= $1 limit 1`,[now.toISOString()]);
          if (!due.rows.length) return;
          const before = await readState(db);
          const state = before.archive.store as DataraStore;
          const updated = compileReports(state,now);
          if (updated !== state) await writeState(db,{...before.archive,store:updated},before);
        });
      } else {
        const state = currentStore();
        const updated = compileReports(state,now);
        if (state !== updated) {
          saveStore(updated);
          Object.assign(state,updated);
        }
      }
    } catch { console.error('Scheduled report check failed. Retrying in one minute.'); }
    finally { compiling = false; }
  };
  void tickReports();
  setInterval(tickReports,60000).unref();

  // Scheduled automatic backup snapshot every 15 minutes
  const backupInterval = setInterval(async () => {
    try {
      const snapshot = pool ? (await transaction(pool,readState)).archive.store : currentStore();
      createBackupSnapshot(DATA_DIR, snapshot as Record<string,unknown>, 'scheduled-15m');
    } catch { console.error('Scheduled snapshot failed. Check storage and permissions.'); }
  }, 15 * 60 * 1000);
  backupInterval.unref();

  const gracefulFlush = () => {
    if (pool) return;
    saveStore(currentStore());
    saveSessions();
  };

  process.on('SIGTERM', () => {
    gracefulFlush();
    process.exit(0);
  });
  process.on('SIGINT', () => {
    gracefulFlush();
    process.exit(0);
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    const encConfigured = getEncryptionKeyInfo().configured;
    console.log(`Datara server running on http://localhost:${PORT} (encryptionAtRest=${encConfigured})`);
    if (!pool && process.env.K_SERVICE && !(process.env.DATARA_DATA_DIR ?? '').trim()) {
      console.warn(
        '[Datara Persistence Warning] Running on Cloud Run with local container storage (./data). ' +
          'Container filesystem writes are ephemeral across revisions/restarts; mount persistent storage or configure DATARA_DATA_DIR / external database for multi-instance persistence.'
      );
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start Datara server:', err);
  process.exit(1);
});
