import { parseUploadedFile } from '../src/utils/fileParsers';
import { nextRun, compileReports, scheduleConfig } from '../server/reports';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Dashboard, Dataset, PlatformOverviewResponse, WorkspaceBundle } from '../src/types/datara';
import { buildPersonalizedGreeting } from '../src/utils/greeting';
import { calculateKPI, computeAggregation, formatValue } from '../src/engine/analyticsEngine';

let TEST_PORT = 3199;
let BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_ENCRYPTION_KEY = 'datara_test_encryption_key_32_bytes_min';
const OWNER_EMAIL = 'platform.owner@datara-test.io';

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 3199;
      srv.close(() => resolve(port));
    });
  });
}

interface ApiCallResult<T = unknown> {
  status: number;
  headers: Headers;
  data: T;
  latencyMs: number;
}

async function apiReq<T = unknown>(
  route: string,
  opts: {
    method?: string;
    token?: string;
    cookie?: string;
    origin?: string;
    omitRequestedWith?: boolean;
    body?: unknown;
  } = {}
): Promise<ApiCallResult<T>> {
  const start = performance.now();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (!opts.omitRequestedWith) {
    headers['X-Requested-With'] = 'DataraClient';
  }
  if (opts.token) {
    headers.Authorization = `Bearer ${opts.token}`;
  }
  if (opts.cookie) {
    headers.Cookie = opts.cookie;
  }
  if (opts.origin) {
    headers.Origin = opts.origin;
  }
  const res = await fetch(`${BASE_URL}${route}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data: unknown = {};
  if (text.trim()) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return {
    status: res.status,
    headers: res.headers,
    data: data as T,
    latencyMs: performance.now() - start,
  };
}

function extractSessionCookiePair(headers: Headers): string {
  const raw = headers.get('set-cookie') ?? '';
  const match = raw.match(/datara_session=[^;]+/);
  return match ? match[0] : '';
}

async function stopChildServer(proc: ChildProcess | null): Promise<void> {
  if (!proc || proc.exitCode !== null) return;
  proc.kill('SIGTERM');
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      if (proc.exitCode === null) {
        proc.kill('SIGKILL');
      }
      resolve();
    }, 2000);
    proc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function summarizeLatencies(samples: number[]): {
  avgMs: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
} {
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const pick = (pct: number) => sorted[Math.min(sorted.length - 1, Math.floor((pct / 100) * sorted.length))] ?? 0;
  return {
    avgMs: Number((sum / Math.max(1, sorted.length)).toFixed(2)),
    p95Ms: Number(pick(95).toFixed(2)),
    p99Ms: Number(pick(99).toFixed(2)),
    maxMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(2)),
  };
}

async function waitForServerReady(timeoutMs = 20000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {
      // keep polling until Express binds
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Test server failed to start within timeout.');
}

function makeSampleDataset(id: string, workspaceId: string, name: string, ownerId: string): Dataset {
  const now = new Date().toISOString();
  return {
    id,
    workspaceId,
    name,
    originalFilename: `${name.replace(/\s+/g, '_')}.csv`,
    fileFormat: 'csv',
    fileSizeBytes: 2048,
    uploadedAt: now,
    updatedAt: now,
    ownerId,
    ownerName: 'Test User',
    columns: [
      { name: 'month', originalName: 'month', type: 'date', nullable: false },
      { name: 'region', originalName: 'region', type: 'string', nullable: false },
      { name: 'revenue', originalName: 'revenue', type: 'number', nullable: false },
    ],
    rows: [
      { month: '2026-01-01', region: 'North', revenue: 1200 },
      { month: '2026-02-01', region: 'South', revenue: 1800 },
      { month: '2026-03-01', region: 'North', revenue: 2400 },
    ],
    originalColumns: [
      { name: 'month', originalName: 'month', type: 'date', nullable: false },
      { name: 'region', originalName: 'region', type: 'string', nullable: false },
      { name: 'revenue', originalName: 'revenue', type: 'number', nullable: false },
    ],
    originalRows: [
      { month: '2026-01-01', region: 'North', revenue: 1200 },
      { month: '2026-02-01', region: 'South', revenue: 1800 },
      { month: '2026-03-01', region: 'North', revenue: 2400 },
    ],
    cleaningHistory: [],
    isCleanedView: false,
    status: 'ready',
  };
}

async function runTests(): Promise<void> {
  const csv = (value:string)=>parseUploadedFile(new File([value],'test.csv'));
  const large = await csv('x,x,x_2\n'+'abc,2,3\n'.repeat(100000));
  assert.equal(large.rows.length,100000);
  assert.deepEqual(Object.values(large.rows[99999]),['abc','2','3']);
  const multiline = await csv('a,b\n"'+ 'x'.repeat(262144)+'\ny",2');
  assert.equal(multiline.rows[0].b,'2');
  await assert.rejects(csv('x\n'+'1\n'.repeat(100001)),/100,000/);
  await assert.rejects(csv('a,b\n1,2\n3,4,5'),/fields/);
  await assert.rejects(csv('a,b\n1,"2'),/parse error/);
  await assert.rejects(parseUploadedFile(new File(['[{"a":1},null]'],'test.json')),/object/);
  const jan = new Date('2024-01-31T13:00:00Z');
  assert.equal(nextRun('Monthly',jan),'2024-02-01T00:00:00.000Z');
  assert.equal(nextRun('Weekly',jan),'2024-02-05T00:00:00.000Z');
  const config = scheduleConfig({id:'s',workspaceId:'a',datasetId:'d',enabled:true,automatic:true,
    frequency:'Daily',reportTitle:'Sample'} as any,undefined,jan);
  const state = {datasets:[{id:'d',workspaceId:'b'} as Dataset],reports:[],notifications:[],kpis:[],scheduledReports:[config]};
  const later = new Date('2024-02-08T01:00:00Z');
  const caughtUp = compileReports(state,later);
  assert.equal(caughtUp.scheduledReports[0].lastRunStatus,'Failed');
  assert.equal(caughtUp.scheduledReports[0].executionHistory.length,1);
  assert.equal(caughtUp.reports.length,0);
  assert.equal(compileReports(caughtUp,later),caughtUp);
  assert.equal(scheduleConfig({...config,enabled:false},config,jan).nextRunAt,undefined);
  console.log('Import boundaries and schedule checks passed.');
  const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'datara-verify-'));
  let child: ChildProcess | null = null;
  const serverStderr: string[] = [];

  try {
    TEST_PORT = await getFreePort();
    BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
    console.log(`\n[Verify] Starting isolated test server on port ${TEST_PORT} (DATA_DIR=${tempDataDir})`);

    const spawnManagedServer = (port: number, envOverrides: Record<string, string>): ChildProcess => {
      const proc = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          PORT: String(port),
          NODE_ENV: 'production', DATARA_EXTERNAL_AI:'false', GEMINI_API_KEY:'', SMTP_WEBHOOK_URL:'', DATABASE_PROVIDER:'json', DATARA_INIT_EMPTY:'true',
          DATARA_DATA_DIR: tempDataDir,
          DATA_ENCRYPTION_KEY: TEST_ENCRYPTION_KEY,
          PLATFORM_OWNER_EMAIL: OWNER_EMAIL,
          ALLOW_TEST_OTP_PREVIEW: 'false',
          ...envOverrides,
        },
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      proc.stderr?.on('data', (chunk) => serverStderr.push(String(chunk)));
      return proc;
    };

    child = spawnManagedServer(TEST_PORT, {});

    await waitForServerReady();
    console.log('[Verify] Test server ready.\n');

    // 1. Health, Security Headers & API 404 Catch-All check
    const health = await apiReq<{
      ok: boolean;
      encryptionAtRest: boolean;
      otpEmailAvailable?: boolean;
      persistentDataDirConfigured?: boolean;
      ephemeralStorageRisk?: boolean;
    }>('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.encryptionAtRest, true);
    assert.equal(health.data.otpEmailAvailable, false);
    assert.equal(health.data.persistentDataDirConfigured, true);
    assert.equal(health.data.ephemeralStorageRisk, false);
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('x-powered-by'), null);

    const unknownApi = await apiReq<{ error?: string }>('/api/nonexistent-route-check');
    assert.equal(unknownApi.status, 404);
    assert.equal(typeof unknownApi.data.error, 'string');
    console.log('✓ Health endpoint, security headers, and JSON 404 API catch-all verified');

    // 2. Unauthenticated access must fail with 401
    const unauthBootstrap = await apiReq('/api/bootstrap');
    assert.equal(unauthBootstrap.status, 401);
    const unauthAdmin = await apiReq('/api/admin/overview');
    assert.equal(unauthAdmin.status, 401);
    console.log('✓ Unauthenticated /api/bootstrap & /api/admin/overview blocked (401)');

    // 3. Scenario 1: New User Clean Workspace (0 datasets, 0 dashboards, 0 KPIs, 0 reports)
    const userAReg = await apiReq<{ token: string; bundle: WorkspaceBundle }>('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Alice Private',
        email: 'alice@example.com',
        password: 'StrongPassword123!',
        timezone: 'Asia/Kolkata',
      },
    });
    assert.equal(userAReg.status, 201);
    const tokenA = userAReg.data.token;
    const bundleA = userAReg.data.bundle;
    assert.equal(bundleA.datasets.length, 0, 'New user must have 0 preloaded datasets');
    assert.equal(bundleA.dashboards.length, 0, 'New user must have 0 preloaded dashboards');
    assert.equal(bundleA.kpis.length, 0, 'New user must have 0 preloaded KPIs');
    assert.equal(bundleA.reports.length, 0, 'New user must have 0 preloaded reports');
    assert.equal(bundleA.user.isFirstLogin, true, 'First login flag must be true on registration');
    assert.equal(bundleA.user.isPlatformOwner, false, 'Regular user must not be Platform Owner');
    assert.equal(bundleA.workspaces.length, 1);
    assert.equal(bundleA.workspaces[0].members.length, 1);

    // Immediate login right after registration + page-reload (/api/bootstrap) simulation
    const immediateLoginA = await apiReq<{ token: string; bundle: WorkspaceBundle }>('/api/auth/login', {
      method: 'POST',
      body: { email: 'alice@example.com', password: 'StrongPassword123!' },
    });
    assert.equal(immediateLoginA.status, 200, 'Immediate login right after registration must succeed');
    assert.ok(immediateLoginA.data.token);
    const immediateReloadCookie = extractSessionCookiePair(immediateLoginA.headers);
    const reloadBootstrapToken = await apiReq<WorkspaceBundle>('/api/bootstrap', { token: immediateLoginA.data.token });
    assert.equal(reloadBootstrapToken.status, 200, 'Reload bootstrap with token must succeed');
    const reloadBootstrapCookie = await apiReq<WorkspaceBundle>('/api/bootstrap', { cookie: immediateReloadCookie });
    assert.equal(reloadBootstrapCookie.status, 200, 'Reload bootstrap with cookie must succeed');
    assert.equal((await apiReq('/api/auth/logout', { method: 'POST', token: immediateLoginA.data.token })).status, 200);

    // Email case normalization, whitespace handling, malformed payloads, and generic unknown-email 401
    const normReg = await apiReq<{ token: string; bundle: WorkspaceBundle }>('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Case Whitespace User',
        email: '  Mixed.Case.User@Example.COM  ',
        password: 'NormPassword!2026',
        timezone: 'Asia/Kolkata',
      },
    });
    assert.equal(normReg.status, 201);
    assert.equal(normReg.data.bundle.user.email, 'mixed.case.user@example.com');
    const normLogin = await apiReq<{ token: string; bundle: WorkspaceBundle }>('/api/auth/login', {
      method: 'POST',
      body: { email: '   MIXED.case.user@example.com ', password: 'NormPassword!2026' },
    });
    assert.equal(normLogin.status, 200, 'Email lookup must be case-insensitive and whitespace-trimmed');

    // Existing seeded scrypt account password compatibility
    const seededCompatLogin = await apiReq<{ token: string; bundle: WorkspaceBundle }>('/api/auth/login', {
      method: 'POST',
      body: { email: 'elena@datara.io', password: 'DataraExec2026!' },
    });
    assert.equal(seededCompatLogin.status, 200, 'Pre-existing scrypt password hashes must remain compatible');

    // Missing or malformed (including non-string) auth payloads must return 400, never 500
    assert.equal((await apiReq('/api/auth/login', { method: 'POST', body: {} })).status, 400);
    assert.equal((await apiReq('/api/auth/login', { method: 'POST', body: { email: '   ', password: 'x' } })).status, 400);
    assert.equal(
      (await apiReq('/api/auth/login', { method: 'POST', body: { email: { $ne: '' }, password: ['bad'] } })).status,
      400
    );
    assert.equal(
      (await apiReq('/api/auth/register', { method: 'POST', body: { name: 123, email: null, password: {} } })).status,
      400
    );

    // Unknown email must return identical generic 401 without revealing account existence
    const unknownLogin = await apiReq<{ error?: string }>('/api/auth/login', {
      method: 'POST',
      body: { email: 'nonexistent-user@example.com', password: 'SomePassword123!' },
    });
    assert.equal(unknownLogin.status, 401);
    assert.equal(unknownLogin.data.error, 'Invalid email or password.');
    console.log('✓ Scenario 1: Clean empty workspace, immediate login, reload bootstrap, normalization & malformed payload checks passed');

    // 4. Scenario 2: Upload dataset + Dashboard Sync + Logout + Re-Login Persistence + Deterministic Math Check
    const wsIdA = bundleA.activeWorkspaceId;
    const dsA = makeSampleDataset('ds_alice_rev', wsIdA, 'Alice Q1 Ledger', bundleA.user.id);
    // Test prototype pollution key sanitization during dataset upload
    const dsWithPollution = {
      ...dsA,
      rows: [
        ...dsA.rows,
        JSON.parse('{"month":"2026-04-01","region":"West","revenue":600,"__proto__":{"polluted":true}}'),
      ],
    };
    const uploadRes = await apiReq<{ bundle: WorkspaceBundle }>('/api/datasets', {
      method: 'POST',
      token: tokenA,
      body: { dataset: dsWithPollution },
    });
    assert.equal(uploadRes.status, 201);
    assert.equal(uploadRes.data.bundle.datasets.length, 1);
    const savedRow = uploadRes.data.bundle.datasets[0].rows[3];
    assert.equal(Object.prototype.hasOwnProperty.call(savedRow, '__proto__'), false);
    assert.equal((({} as Record<string, unknown>)).polluted, undefined);

    // Verify deterministic calculation matches UI & exports
    const aggCheck = computeAggregation(uploadRes.data.bundle.datasets[0], {
      metricColumn: 'revenue',
      aggregation: 'sum',
    });
    assert.equal(aggCheck.value, 6000);
    assert.equal(formatValue(aggCheck.value, 'currency'), '$6,000');

    // Save dashboard & share link in Alice's workspace
    const dashA: Dashboard = {
      id: 'dash_alice_main',
      workspaceId: wsIdA,
      name: 'Alice Executive KPIs',
      description: 'Private quarterly revenue view',
      datasetId: dsA.id,
      widgets: [
        {
          id: 'w_rev',
          type: 'kpi',
          title: 'Total Revenue',
          datasetId: dsA.id,
          metricColumn: 'revenue',
          aggregation: 'sum',
          format: 'currency',
          colSpan: 2,
          visible: true,
        },
      ],
      versions: [],
      isPublicReadOnly: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const syncRes = await apiReq<{ bundle: WorkspaceBundle }>(`/api/workspace/${wsIdA}/sync`, {
      method: 'POST',
      token: tokenA,
      body: { dashboards: [dashA], syncVersions: uploadRes.data.bundle.syncVersions },
    });
    assert.equal(syncRes.status, 200);
    const stale = await apiReq(`/api/workspace/${wsIdA}/sync`, {
      method:'POST',token:tokenA,body:{dashboards:[],syncVersions:uploadRes.data.bundle.syncVersions}
    });
    assert.equal(stale.status,409);
    const postLocal = (path:string,body:object) => apiReq<any>(path,{method:'POST',token:tokenA,body});
    const scope = {workspaceId:wsIdA,datasetId:dsA.id};
    const schedule = {...scope,id:'sched',reportTitle:'Test snapshot',frequency:'Daily',automatic:true,enabled:true};
    const scheduled = await postLocal(`/api/workspace/${wsIdA}/sync`,{
      scheduledReports:[schedule],syncVersions:syncRes.data.bundle.syncVersions});
    assert.equal(scheduled.status,200);
    const due = scheduled.data.bundle.scheduledReports[0].nextRunAt;
    assert.ok(due);
    const run = await postLocal(`/api/workspace/${wsIdA}/reports/sched/run`,{});
    assert.equal(run.status,200);
    assert.equal(run.data.bundle.scheduledReports[0].nextRunAt,due);
    assert.equal(run.data.bundle.scheduledReports[0].executionHistory[0].status,'Success');
    assert.match(run.data.bundle.reports[0].executiveSummary,/Quality score/);
    const answer = await postLocal('/api/ai/analyst',{...scope,question:'Summarize data quality'});
    assert.equal(answer.status,200);
    assert.equal(answer.data.message.provenance.label,'Calculated by Datara');
    const narrative = await postLocal('/api/ai/generate-story',{...scope,dashboardId:dashA.id});
    assert.equal(narrative.status,200);
    assert.equal(narrative.data.story.sections.length,6);
    assert.ok(narrative.data.story.sections.every((section:any)=>section.content.trim()));
    const serverGeneratedToken = syncRes.data.bundle.dashboards[0].shareToken;
    assert.ok(serverGeneratedToken && serverGeneratedToken.length >= 24, 'Server must enforce strong shareToken');

    // Verify shared read-only view strips private owner/originalRows
    const sharedRes = await apiReq<{ dashboard: Dashboard; dataset: Dataset | null }>(`/api/shared/${serverGeneratedToken}`);
    assert.equal(sharedRes.status, 200);
    assert.equal(sharedRes.data.dataset?.ownerId, 'redacted');
    assert.equal(sharedRes.data.dataset?.originalRows.length, 0);

    // Verify HTTP session cookie attributes, cookie-only auth, and CSRF defense
    const setCookieA = userAReg.headers.get('set-cookie') ?? '';
    assert.ok(setCookieA.includes('datara_session='), 'Registration must issue session cookie');
    assert.ok(setCookieA.includes('HttpOnly'), 'Session cookie must be HttpOnly');
    assert.ok(setCookieA.includes('SameSite=Lax'), 'Plain HTTP requests must receive SameSite=Lax cookie');
    assert.equal(setCookieA.includes('Secure'), false, 'Plain HTTP requests must not set Secure cookie');

    // Logout & verify old session token is immediately invalidated and cookie cleared
    const logoutRes = await apiReq('/api/auth/logout', { method: 'POST', token: tokenA });
    assert.equal(logoutRes.status, 200);
    assert.ok((logoutRes.headers.get('set-cookie') ?? '').includes('Max-Age=0'), 'Logout must clear session cookie');
    const staleBootstrap = await apiReq('/api/bootstrap', { token: tokenA });
    assert.equal(staleBootstrap.status, 401, 'Session must be rejected after logout');

    // Invalid password must return 401 and issue no session
    const badLoginAlice = await apiReq<{ token?: string }>('/api/auth/login', {
      method: 'POST',
      body: { email: 'alice@example.com', password: 'IncorrectPassword!' },
    });
    assert.equal(badLoginAlice.status, 401);
    assert.equal(badLoginAlice.data.token, undefined);

    // HTTPS Origin login must emit HttpOnly; Secure; SameSite=None; Partitioned cookie
    const httpsLogin = await apiReq<{ token: string; bundle: WorkspaceBundle }>('/api/auth/login', {
      method: 'POST',
      origin: 'https://ais-pre-example.run.app',
      body: { email: 'alice@example.com', password: 'StrongPassword123!', timezone: 'Asia/Kolkata' },
    });
    assert.equal(httpsLogin.status, 200);
    const httpsCookieHeader = httpsLogin.headers.get('set-cookie') ?? '';
    assert.ok(httpsCookieHeader.includes('HttpOnly'), 'HTTPS cookie must include HttpOnly');
    assert.ok(httpsCookieHeader.includes('Secure'), 'HTTPS cookie must include Secure');
    assert.ok(httpsCookieHeader.includes('SameSite=None'), 'HTTPS cookie must include SameSite=None');
    assert.ok(httpsCookieHeader.includes('Partitioned'), 'HTTPS cookie must include Partitioned');
    const httpsCookiePair = extractSessionCookiePair(httpsLogin.headers);

    // Re-login Alice -> must preserve dataset & dashboard AND set isFirstLogin = false
    const loginResA = await apiReq<{ token: string; bundle: WorkspaceBundle }>('/api/auth/login', {
      method: 'POST',
      body: { email: 'alice@example.com', password: 'StrongPassword123!', timezone: 'Asia/Kolkata' },
    });
    assert.equal(loginResA.status, 200);
    let tokenA2 = loginResA.data.token;
    const cookieA2 = extractSessionCookiePair(loginResA.headers);
    assert.ok(cookieA2, 'Login must issue session cookie');

    // Logout with tokenA2 + older httpsCookiePair must revoke both sessions cleanly
    assert.equal(
      (await apiReq('/api/auth/logout', { method: 'POST', token: httpsLogin.data.token, cookie: httpsCookiePair })).status,
      200
    );
    assert.equal((await apiReq('/api/bootstrap', { token: httpsLogin.data.token })).status, 401);

    const cookieBootstrap = await apiReq<WorkspaceBundle>('/api/bootstrap', { cookie: cookieA2 });
    assert.equal(cookieBootstrap.status, 200, 'Cookie-only authenticated GET must succeed over HTTP');
    assert.equal(cookieBootstrap.data.user.email, 'alice@example.com');

    const csrfBlocked = await apiReq('/api/workspaces', {
      method: 'POST',
      cookie: cookieA2,
      omitRequestedWith: true,
      origin: 'https://evil-attacker.example',
      body: { name: 'CSRF Workspace' },
    });
    assert.equal(csrfBlocked.status, 403, 'Cross-site cookie mutation without CSRF header must be blocked');

    assert.equal(loginResA.data.bundle.datasets.length, 1);
    assert.equal(loginResA.data.bundle.dashboards.length, 1);
    assert.equal(loginResA.data.bundle.user.isFirstLogin, false, 'Returning login must mark isFirstLogin=false');
    console.log('✓ Scenario 2: Dataset/dashboard persistence, cookies, CSRF defense, logout revocation, re-login & sanitization verified');

    // 5. Scenario 3: Multi-Tenant User Isolation (User B sees 0 of Alice data and gets 403 on Alice resources)
    const userBReg = await apiReq<{ token: string; bundle: WorkspaceBundle }>('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Bob Tenant',
        email: 'bob@example.com',
        password: 'StrongPassword456!',
        timezone: 'America/New_York',
      },
    });
    assert.equal(userBReg.status, 201);
    const tokenB = userBReg.data.token;
    const bundleB = userBReg.data.bundle;
    assert.equal(bundleB.datasets.length, 0);
    assert.equal(bundleB.dashboards.length, 0);

    const crossSync = await apiReq(`/api/workspace/${wsIdA}/sync`, {
      method: 'POST',
      token: tokenB,
      body: { dashboards: [] },
    });
    assert.equal(crossSync.status, 403, 'User B must get 403 when syncing Alice workspace');

    const crossDatasetUpdate = await apiReq(`/api/datasets/${dsA.id}`, {
      method: 'PUT',
      token: tokenB,
      body: { dataset: dsA },
    });
    assert.equal(crossDatasetUpdate.status, 403, 'User B must get 403 modifying Alice dataset');

    const crossWorkspaceSyncTamper = await apiReq(`/api/workspace/${bundleB.activeWorkspaceId}/sync`, {
      method: 'POST',
      token: tokenB,
      body: {
        dashboards: [{ ...dashA, id: 'dash_tamper', workspaceId: bundleB.activeWorkspaceId, datasetId: dsA.id }],
      },
    });
    assert.equal(crossWorkspaceSyncTamper.status, 403, 'Bob cannot reference Alice datasetId in Bob dashboard');

    const bobAdminAttempt = await apiReq('/api/admin/overview', { token: tokenB });
    assert.equal(bobAdminAttempt.status, 403, 'Standard user cannot access Platform Owner API');

    // Direct resource endpoint IDOR / unauthenticated checks
    assert.equal((await apiReq(`/api/datasets/${dsA.id}`)).status, 401);
    assert.equal((await apiReq(`/api/dashboards/${dashA.id}`)).status, 401);
    assert.equal((await apiReq(`/api/datasets/${dsA.id}`, { token: tokenB })).status, 403);
    assert.equal((await apiReq(`/api/dashboards/${dashA.id}`, { token: tokenB })).status, 403);
    assert.equal((await apiReq(`/api/datasets/${dsA.id}`, { method: 'DELETE', token: tokenB })).status, 403);
    assert.equal(
      (
        await apiReq('/api/datasets', {
          method: 'POST',
          token: tokenB,
          body: { dataset: makeSampleDataset(dsA.id, bundleB.activeWorkspaceId, 'Collision Attempt', bundleB.user.id) },
        })
      ).status,
      403,
      'User B cannot create a dataset using User A dataset ID'
    );
    assert.equal(
      (
        await apiReq(`/api/workspace/${bundleB.activeWorkspaceId}/sync`, {
          method: 'POST',
          token: tokenB,
          body: {
            dashboards: [
              {
                ...dashA,
                id: dashA.id,
                workspaceId: bundleB.activeWorkspaceId,
                datasetId: '',
              },
            ],
          },
        })
      ).status,
      403,
      'User B cannot overwrite or hijack User A dashboard ID in sync'
    );
    assert.equal(
      (
        await apiReq(`/api/workspace/${bundleB.activeWorkspaceId}/sync`, {
          method: 'POST',
          token: tokenB,
          body: {
            dashboards: [
              {
                ...dashA,
                id: 'dash_bob_clean',
                workspaceId: bundleB.activeWorkspaceId,
                datasetId: '',
                shareToken: serverGeneratedToken,
              },
            ],
          },
        })
      ).status,
      403,
      'User B cannot claim User A shareToken'
    );

    // Multi-user logout independence: Bob logging out invalidates Bob only; Alice remains logged in
    assert.equal((await apiReq('/api/admin/export',{method:'POST',token:tokenB,body:{password:'wrong'}})).status,403);
    const bobLogout = await apiReq('/api/auth/logout', { method: 'POST', token: tokenB });
    assert.equal(bobLogout.status, 200);
    assert.equal((await apiReq('/api/bootstrap', { token: tokenB })).status, 401);
    assert.equal((await apiReq('/api/bootstrap', { token: tokenA2 })).status, 200);
    console.log('✓ Scenario 3: Strict cross-user isolation, IDOR prevention & independent multi-user sessions verified');

    // 6. Scenario 4: Demo Mode Isolation & Role Preview Switch
    const demoRes = await apiReq<{ token: string; bundle: WorkspaceBundle }>('/api/auth/demo', {
      method: 'POST',
      body: {},
    });
    assert.equal(demoRes.status, 200);
    assert.equal(demoRes.data.bundle.user.isDemoAccount, true);
    assert.equal(demoRes.data.bundle.user.isPlatformOwner, false, 'Demo account must never become Platform Owner');
    assert.equal(demoRes.data.bundle.activeWorkspaceId, 'ws_datara_exec');
    assert.ok(demoRes.data.bundle.datasets.length > 0, 'Demo mode loads sample datasets');
    assert.equal(
      demoRes.data.bundle.datasets.some((d) => d.id === dsA.id),
      false,
      'Demo mode must never expose real user datasets'
    );
    const demoAdminAttempt = await apiReq('/api/admin/overview', { token: demoRes.data.token });
    assert.equal(demoAdminAttempt.status, 403, 'Demo user must be rejected from admin endpoints');

    // Demo owner switching to demo analyst must retain Demo Workspace read access
    const demoSwitchRes = await apiReq<{ token: string; bundle: WorkspaceBundle }>('/api/auth/switch-account', {
      method: 'POST',
      token: demoRes.data.token,
      body: { userId: 'usr_analyst' },
    });
    assert.equal(demoSwitchRes.status, 200);
    assert.equal(demoSwitchRes.data.bundle.isRolePreview, true);
    const demoDsId = demoSwitchRes.data.bundle.datasets[0]?.id;
    assert.ok(demoDsId);
    assert.equal((await apiReq(`/api/datasets/${demoDsId}`, { token: demoSwitchRes.data.token })).status, 200);
    console.log('✓ Scenario 4: Demo Mode strictly isolated from real accounts & role preview switch verified');

    // 7. Scenario 5: Platform Owner Authentication, User/Dashboard Inspection & Audit Log
    const ownerReg = await apiReq<{ token: string; bundle: WorkspaceBundle }>('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Platform Owner',
        email: OWNER_EMAIL,
        password: 'OwnerStrongPassword999!',
        timezone: 'Asia/Kolkata',
      },
    });
    assert.equal(ownerReg.status, 201);
    let ownerToken = ownerReg.data.token;
    assert.equal(ownerReg.data.bundle.user.isPlatformOwner, true);
    assert.equal(ownerReg.data.bundle.datasets.length, 0, 'Platform owner personal workspace starts clean too');

    const exportRoute = '/api/admin/export';
    assert.equal((await apiReq(exportRoute, {method:'POST',token:ownerToken,body:{password:'wrong'}})).status,403);
    const archiveRes = await apiReq<{encrypted:boolean}>(exportRoute,{method:'POST',token:ownerToken,body:{password:'OwnerStrongPassword999!'}});
    assert.equal(archiveRes.status,200);
    assert.equal(archiveRes.data.encrypted,true);
    const {readArchive} = await import('../server/archive');
    process.env.DATA_ENCRYPTION_KEY = TEST_ENCRYPTION_KEY;
    const archive = readArchive(JSON.stringify(archiveRes.data));
    assert.ok(archive.store.users.some((u:any)=>u.email === OWNER_EMAIL));
    assert.ok(archive.sessions.some(s=>s.userId === ownerReg.data.bundle.user.id));
    assert.ok(archive.store.datasets.some((d:any)=>d.id === dsA.id));
    assert.equal((await apiReq(exportRoute,{method:'POST',token:tokenB,body:{password:'wrong'}})).status,401);
    const adminOverview = await apiReq<PlatformOverviewResponse>('/api/admin/overview', { token: ownerToken });
    assert.equal(adminOverview.status, 200);
    assert.ok(adminOverview.data.users.some((u) => u.email === 'alice@example.com'));
    assert.ok(adminOverview.data.users.some((u) => u.email === 'bob@example.com'));
    assert.equal(adminOverview.data.systemHealth.encryptionAtRest, true);

    const inspectDash = await apiReq<{ dashboard: Dashboard; ownerEmail: string }>(
      '/api/admin/dashboards/dash_alice_main',
      { token: ownerToken }
    );
    assert.equal(inspectDash.status, 200);
    assert.equal(inspectDash.data.dashboard.name, 'Alice Executive KPIs');

    const adminOverviewAfter = await apiReq<PlatformOverviewResponse>('/api/admin/overview', { token: ownerToken });
    assert.ok(
      adminOverviewAfter.data.auditLogs.some(
        (l) => l.actorRole === 'PLATFORM_OWNER' && l.targetType === 'dashboard' && l.targetId === 'dash_alice_main'
      ),
      'Platform Owner inspection must be recorded in immutable audit log'
    );
    console.log('✓ Scenario 5: Platform Owner governance console & audit trail verified');

    // 8. Encryption at Rest Verification on Disk (Store + Sessions)
    const storeFilePath = path.join(tempDataDir, 'datara-store.json');
    const sessionsFilePath = path.join(tempDataDir, 'datara-sessions.json');
    const storeDiskRaw = fs.readFileSync(storeFilePath, 'utf8');
    const storeDiskJson = JSON.parse(storeDiskRaw) as { encrypted?: boolean; alg?: string };
    assert.equal(storeDiskJson.encrypted, true, 'datara-store.json must be encrypted at rest on disk');
    assert.equal(storeDiskJson.alg, 'aes-256-gcm');
    assert.equal(storeDiskRaw.includes('Alice Q1 Ledger'), false, 'Plaintext dataset names must not appear on disk');
    assert.equal(storeDiskRaw.includes('alice@example.com'), false, 'Plaintext emails must not appear on disk');
    const sessionsDiskJson = JSON.parse(fs.readFileSync(sessionsFilePath, 'utf8')) as { encrypted?: boolean; alg?: string };
    assert.equal(sessionsDiskJson.encrypted, true, 'datara-sessions.json must be encrypted at rest on disk');
    console.log('✓ Encryption at rest verified on disk (AES-256-GCM store & sessions; zero plaintext leakage)');

    // 8b. Server Restart Persistence + Fail-Closed Key Protection
    // Log Alice out before restart so we explicitly verify logout + full process restart + re-login
    assert.equal((await apiReq('/api/auth/logout', { method: 'POST', token: tokenA2 })).status, 200);
    await stopChildServer(child);
    child = null;
    const storeHashBeforeRestart = crypto.createHash('sha256').update(fs.readFileSync(storeFilePath)).digest('hex');
    const sessionsHashBeforeRestart = crypto.createHash('sha256').update(fs.readFileSync(sessionsFilePath)).digest('hex');

    // Missing DATA_ENCRYPTION_KEY must fail closed without overwriting encrypted store or sessions on disk
    const expectStartupFailure = async (badKey: string, label: string): Promise<void> => {
      const failPort = await getFreePort();
      const badProc = spawnManagedServer(failPort, { DATA_ENCRYPTION_KEY: badKey });
      const exitCode = await new Promise<number | null>((resolve) => {
        const timer = setTimeout(() => {
          badProc.kill('SIGKILL');
          resolve(null);
        }, 5000);
        badProc.once('exit', (code) => {
          clearTimeout(timer);
          resolve(code);
        });
      });
      assert.notEqual(exitCode, 0, `${label}: server must refuse to start when encrypted store cannot be decrypted`);
      assert.notEqual(exitCode, null, `${label}: server must exit cleanly instead of hanging`);
      const hashAfterFailure = crypto.createHash('sha256').update(fs.readFileSync(storeFilePath)).digest('hex');
      const sessHashAfterFailure = crypto.createHash('sha256').update(fs.readFileSync(sessionsFilePath)).digest('hex');
      assert.equal(hashAfterFailure, storeHashBeforeRestart, `${label}: encrypted store on disk must never be overwritten`);
      assert.equal(
        sessHashAfterFailure,
        sessionsHashBeforeRestart,
        `${label}: encrypted sessions on disk must never be overwritten`
      );
    };

    const corruptDir = path.join(tempDataDir, 'corrupt');
    fs.mkdirSync(corruptDir);
    const damaged = path.join(corruptDir,'datara-store.json');
    fs.writeFileSync(damaged,'{"users":');
    const invalid = spawnManagedServer(await getFreePort(),{DATARA_DATA_DIR:corruptDir});
    const invalidExit = await new Promise<number|null>(resolve=>{
      const timer = setTimeout(()=>{invalid.kill();resolve(null);},10000);
      invalid.once('exit',code=>{clearTimeout(timer);resolve(code);});
    });
    assert.equal(invalidExit,1);
    assert.equal(fs.readFileSync(damaged,'utf8'),'{"users":');
    await expectStartupFailure('', 'Missing DATA_ENCRYPTION_KEY');
    await expectStartupFailure('wrong_encryption_key_32_bytes_long', 'Wrong DATA_ENCRYPTION_KEY');

    // Restart server cleanly with original DATA_ENCRYPTION_KEY and DATARA_DATA_DIR
    TEST_PORT = await getFreePort();
    BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
    child = spawnManagedServer(TEST_PORT, {});
    await waitForServerReady();

    // Alice logs back in after full restart using original credentials
    const alicePostRestart = await apiReq<{ token: string; bundle: WorkspaceBundle }>('/api/auth/login', {
      method: 'POST',
      body: { email: 'alice@example.com', password: 'StrongPassword123!', timezone: 'Asia/Kolkata' },
    });
    assert.equal(alicePostRestart.status, 200, 'Alice must log in successfully after logout & server restart');
    tokenA2 = alicePostRestart.data.token;
    assert.equal(alicePostRestart.data.bundle.user.isFirstLogin, false);
    assert.equal(alicePostRestart.data.bundle.datasets.length, 1);
    assert.equal(alicePostRestart.data.bundle.datasets[0].name, 'Alice Q1 Ledger');
    assert.equal(alicePostRestart.data.bundle.dashboards.length, 1);

    // Bob logs back in after restart and isolation still holds
    const bobPostRestart = await apiReq<{ token: string; bundle: WorkspaceBundle }>('/api/auth/login', {
      method: 'POST',
      body: { email: 'bob@example.com', password: 'StrongPassword456!', timezone: 'America/New_York' },
    });
    assert.equal(bobPostRestart.status, 200);
    assert.equal(bobPostRestart.data.bundle.datasets.length, 0);
    assert.equal((await apiReq(`/api/datasets/${dsA.id}`, { token: bobPostRestart.data.token })).status, 403);

    // Platform Owner logs back in after restart (previous session also persists across restart)
    assert.equal((await apiReq('/api/admin/overview', { token: ownerToken })).status, 200);
    const ownerPostRestart = await apiReq<{ token: string; bundle: WorkspaceBundle }>('/api/auth/login', {
      method: 'POST',
      body: { email: OWNER_EMAIL, password: 'OwnerStrongPassword999!', timezone: 'Asia/Kolkata' },
    });
    assert.equal(ownerPostRestart.status, 200);
    assert.equal(ownerPostRestart.data.bundle.user.isPlatformOwner, true);
    ownerToken = ownerPostRestart.data.token;

    // Normalized user also persists across restart
    const normPostRestart = await apiReq<{ token: string; bundle: WorkspaceBundle }>('/api/auth/login', {
      method: 'POST',
      body: { email: 'mixed.case.user@example.com', password: 'NormPassword!2026' },
    });
    assert.equal(normPostRestart.status, 200, 'Normalized registered account must persist across restart');

    // Separate ephemeral instance check (simulates 2 independent Cloud Run containers without shared DB)
    const instanceBDir = fs.mkdtempSync(path.join(os.tmpdir(), 'datara-verify-instb-'));
    const instanceBPort = await getFreePort();
    const instanceBProc = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PORT: String(instanceBPort),
        NODE_ENV: 'production', DATARA_EXTERNAL_AI:'false', GEMINI_API_KEY:'', SMTP_WEBHOOK_URL:'', DATABASE_PROVIDER:'json', DATARA_INIT_EMPTY:'true',
        DATARA_DATA_DIR: instanceBDir,
        DATA_ENCRYPTION_KEY: TEST_ENCRYPTION_KEY,
        PLATFORM_OWNER_EMAIL: OWNER_EMAIL,
        ALLOW_TEST_OTP_PREVIEW: 'false',
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    try {
      const instBDeadline = Date.now() + 15000;
      while (Date.now() < instBDeadline) {
        try {
          const h = await fetch(`http://127.0.0.1:${instanceBPort}/api/health`);
          if (h.ok) break;
        } catch {
          // wait
        }
        await new Promise((r) => setTimeout(r, 200));
      }
      const crossInstLogin = await fetch(`http://127.0.0.1:${instanceBPort}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'DataraClient' },
        body: JSON.stringify({ email: 'alice@example.com', password: 'StrongPassword123!' }),
      });
      assert.equal(
        crossInstLogin.status,
        401,
        'Confirmed architectural constraint: separate ephemeral instance without shared DB cannot see Instance A user'
      );
    } finally {
      await stopChildServer(instanceBProc);
      fs.rmSync(instanceBDir, { recursive: true, force: true });
    }
    console.log('✓ Server restart persistence, fail-closed missing/wrong key protection, post-restart isolation & multi-instance boundary verified');

    // 9. OTP Delivery Hardening (without SMTP_WEBHOOK_URL & ALLOW_TEST_OTP_PREVIEW=false -> 503, no leaked code)
    const otpReq = await apiReq<{ previewCode?: string; error?: string }>('/api/auth/request-otp', {
      method: 'POST',
      body: { email: 'alice@example.com' },
    });
    assert.equal(otpReq.status, 503, 'OTP must fail closed (503) when no email webhook or test preview is enabled');
    assert.equal(otpReq.data.previewCode, undefined, 'OTP code must never leak in API response');
    console.log('✓ OTP takeover prevention verified (no leaked previewCode)');

    // 10. Scenario 7: Time-of-Day Personalized Greeting Unit Tests (Asia/Kolkata & fallback)
    const firstGreeting = buildPersonalizedGreeting({
      name: 'Alice Private',
      timezone: 'Asia/Kolkata',
      isFirstLogin: true,
      loginCount: 1,
      isDemoAccount: false,
    });
    assert.match(firstGreeting.headline, /Welcome to Datara, Alice Private!/);

    // Asia/Kolkata is UTC+05:30:
    // 09:00 IST -> 03:30 UTC
    const morning = buildPersonalizedGreeting(
      { name: 'Alice Private', timezone: 'Asia/Kolkata', isFirstLogin: false, loginCount: 2 },
      new Date('2026-06-01T03:30:00.000Z')
    );
    assert.equal(morning.headline, 'Good morning, Alice Private!');
    // 14:30 IST -> 09:00 UTC
    const afternoon = buildPersonalizedGreeting(
      { name: 'Alice Private', timezone: 'Asia/Kolkata', isFirstLogin: false, loginCount: 2 },
      new Date('2026-06-01T09:00:00.000Z')
    );
    assert.equal(afternoon.headline, 'Good afternoon, Alice Private!');
    // 20:00 IST -> 14:30 UTC
    const evening = buildPersonalizedGreeting(
      { name: 'Alice Private', timezone: 'Asia/Kolkata', isFirstLogin: false, loginCount: 2 },
      new Date('2026-06-01T14:30:00.000Z')
    );
    assert.equal(evening.headline, 'Good evening, Alice Private!');
    // Invalid timezone fallback to Asia/Kolkata
    const invalidTz = buildPersonalizedGreeting(
      { name: 'Alice Private', timezone: 'Invalid/Zone', isFirstLogin: false, loginCount: 2 },
      new Date('2026-06-01T03:30:00.000Z')
    );
    assert.equal(invalidTz.timezone, 'Asia/Kolkata');
    assert.equal(invalidTz.headline, 'Good morning, Alice Private!');
    console.log('✓ Scenario 7: Morning / Afternoon / Evening / First-Login & timezone fallback verified');

    // 11. Scenario 10: Backup Creation, Checksum Verification, Simulated Data Loss & Restoration Verification
    const backupCreate = await apiReq<{ backup: { id: string; encrypted: boolean; checksumSha256: string } }>(
      '/api/admin/backups',
      { method: 'POST', token: ownerToken }
    );
    assert.equal(backupCreate.status, 201);
    assert.equal(backupCreate.data.backup.encrypted, true);
    const backupId = backupCreate.data.backup.id;

    const verifyBackup = await apiReq<{ valid: boolean; checksumVerified: boolean }>(
      `/api/admin/backups/${backupId}/verify`,
      { method: 'POST', token: ownerToken }
    );
    assert.equal(verifyBackup.status, 200);
    assert.equal(verifyBackup.data.valid, true);
    assert.equal(verifyBackup.data.checksumVerified, true);

    // Delete Alice's dataset to simulate accidental deletion / data loss
    const deleteAliceDs = await apiReq(`/api/datasets/${dsA.id}`, { method: 'DELETE', token: tokenA2 });
    assert.equal(deleteAliceDs.status, 200);
    const postDeleteBootstrap = await apiReq<WorkspaceBundle>('/api/bootstrap', { token: tokenA2 });
    assert.equal(postDeleteBootstrap.data.datasets.length, 0);

    // Restore from backup and verify Alice's dataset returns intact
    const restoreRes = await apiReq<{ ok: boolean }>(`/api/admin/backups/${backupId}/restore`, {
      method: 'POST',
      token: ownerToken,
    });
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.data.ok, true);

    const postRestoreBootstrap = await apiReq<WorkspaceBundle>('/api/bootstrap', { token: tokenA2 });
    assert.equal(postRestoreBootstrap.data.datasets.length, 1);
    assert.equal(postRestoreBootstrap.data.datasets[0].name, 'Alice Q1 Ledger');
    console.log('✓ Scenario 10: Encrypted backup creation, SHA-256 verification & full restore verified');

    // 12. Real Concurrent Load Tests (10, 50, 100 concurrent HTTP requests)
    console.log('\n--- Real Concurrent Load Testing (Local Child Express Server) ---');
    const runConcurrentBatch = async (label: string, concurrency: number, fn: (idx: number) => Promise<ApiCallResult>) => {
      const batchStart = performance.now();
      const results = await Promise.all(Array.from({ length: concurrency }, (_, i) => fn(i)));
      const totalSec = Math.max(0.001, (performance.now() - batchStart) / 1000);
      const stats = summarizeLatencies(results.map((r) => r.latencyMs));
      const errors = results.filter((r) => r.status >= 400).length;
      const rps = Number((concurrency / totalSec).toFixed(1));
      console.log(
        `  [${label}] n=${concurrency} | RPS=${rps} | avg=${stats.avgMs}ms | P95=${stats.p95Ms}ms | P99=${stats.p99Ms}ms | errors=${errors}`
      );
      return { concurrency, rps, ...stats, errors };
    };

    const h10 = await runConcurrentBatch('GET /api/health', 10, () => apiReq('/api/health'));
    const h50 = await runConcurrentBatch('GET /api/health', 50, () => apiReq('/api/health'));
    const h100 = await runConcurrentBatch('GET /api/health', 100, () => apiReq('/api/health'));
    assert.equal(h10.errors + h50.errors + h100.errors, 0);

    const b10 = await runConcurrentBatch('GET /api/bootstrap (auth)', 10, () => apiReq('/api/bootstrap', { token: tokenA2 }));
    const b50 = await runConcurrentBatch('GET /api/bootstrap (auth)', 50, () => apiReq('/api/bootstrap', { token: tokenA2 }));
    const b100 = await runConcurrentBatch('GET /api/bootstrap (auth)', 100, () => apiReq('/api/bootstrap', { token: tokenA2 }));
    assert.equal(b10.errors + b50.errors + b100.errors, 0);

    const login10 = await runConcurrentBatch('POST /api/auth/login (scrypt)', 10, () =>
      apiReq('/api/auth/login', {
        method: 'POST',
        body: { email: 'bob@example.com', password: 'StrongPassword456!' },
      })
    );
    assert.equal(login10.errors, 0);

    const kpiDataset = postRestoreBootstrap.data.datasets[0];
    const kpiStart = performance.now();
    const kpiCalc = calculateKPI(kpiDataset, {
      id: 'k_tmp',
      workspaceId: wsIdA,
      datasetId: kpiDataset.id,
      name: 'Total Rev',
      description: 'Sum revenue',
      metricColumn: 'revenue',
      aggregation: 'sum',
      format: 'currency',
      filters: [],
      createdAt: '',
      updatedAt: '',
    });
    assert.equal(kpiCalc.value, 6000);
    console.log(`  [Deterministic KPI Calc] 1 evaluation in ${(performance.now() - kpiStart).toFixed(3)}ms`);

    // 13. Brute-force account lockout & Rate-limiter verification (run last so limiter doesn't affect prior tests)
    for (let i = 0; i < 5; i++) {
      const badLogin = await apiReq('/api/auth/login', {
        method: 'POST',
        body: { email: 'bob@example.com', password: 'WrongPassword!' },
      });
      assert.equal(badLogin.status, 401);
    }
    const lockedLogin = await apiReq('/api/auth/login', {
      method: 'POST',
      body: { email: 'bob@example.com', password: 'StrongPassword456!' },
    });
    assert.equal(lockedLogin.status, 429, 'Account must lock out on 6th attempt after 5 failures');

    // Trigger IP auth rate limit (>30 requests/min)
    let saw429 = false;
    for (let i = 0; i < 35; i++) {
      const r = await apiReq('/api/auth/login', {
        method: 'POST',
        body: { email: 'nobody@example.com', password: 'x' },
      });
      if (r.status === 429) {
        saw429 = true;
        break;
      }
    }
    assert.equal(saw429, true, 'Sliding-window IP rate limiter must return HTTP 429');
    console.log('✓ Brute-force lockout (5 attempts) and IP rate limiting (429) verified');

    const overviewFinal = await apiReq<PlatformOverviewResponse>('/api/admin/overview', { token: ownerToken });
    console.log(
      `\n[Verify] Final Memory RSS=${overviewFinal.data.systemHealth.memoryRssMb}MB | Heap=${overviewFinal.data.systemHealth.heapUsedMb}MB`
    );
    console.log('\nALL DATARA PRODUCTION READINESS VERIFICATION CHECKS PASSED.\n');
  } catch (err) {
    console.error('\n[Verify] FAILURE:', err);
    if (serverStderr.length > 0) {
      console.error('[Verify] Child server stderr:\n', serverStderr.join(''));
    }
    process.exitCode = 1;
  } finally {
    await stopChildServer(child);
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  }
}

void runTests();
