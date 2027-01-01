import type {
  AIAnalystMessage,
  AnomalyRecord,
  BackupRecord,
  Dataset,
  KPIGoal,
  PlatformOverviewResponse,
  PlatformUserDetailResponse,
  RecommendationRecord,
  WorkspaceBundle,
  WorkspaceRole,
} from '../types/datara';

const SESSION_STORAGE_KEY = 'datara_session_token';

function readStoredSessionToken(): string | null {
  try {
    return window.sessionStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredSessionToken(token: string | null): void {
  try {
    if (token) {
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, token);
    } else {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors in restricted iframe environments
  }
}

let inMemoryAuthToken: string | null = readStoredSessionToken();
let unauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryAuthToken = token;
  writeStoredSessionToken(token);
}

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function registerUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

function formatApiError(rawError: unknown, status: number): string {
  if (typeof rawError === 'string' && rawError.trim()) {
    try {
      const parsed = JSON.parse(rawError) as { error?: { message?: string; code?: number } };
      if (parsed?.error?.message) {
        return parsed.error.message;
      }
    } catch {
      // plain string error
    }
    return rawError;
  }
  return `Request failed (${status})`;
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'DataraClient',
    ...((options.headers as Record<string, string>) ?? {}),
  };
  const isUnauthenticatedAuthEntry =
    url === '/api/auth/login' ||
    url === '/api/auth/register' ||
    url === '/api/auth/demo' ||
    url === '/api/auth/request-otp' ||
    url === '/api/auth/verify-otp';
  if (inMemoryAuthToken && !isUnauthenticatedAuthEntry) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 25000);
  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      headers,
      credentials: 'include',
      signal: options.signal ?? controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Request timed out. Please check your connection and retry.');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
  const rawText = await res.text();
  let data: unknown = {};
  if (rawText.trim()) {
    try {
      data = JSON.parse(rawText);
    } catch {
      if (!res.ok) {
        throw new Error(`Request failed (${res.status})`);
      }
      throw new Error('Server returned an unexpected non-JSON response.');
    }
  } else if (res.ok) {
    throw new Error('Server returned an empty response.');
  }
  if (!res.ok) {
    const isAuthOrBootstrap =
      url.startsWith('/api/auth/') ||
      url === '/api/bootstrap' ||
      url.startsWith('/api/shared/') ||
      url === '/api/health';
    if (res.status === 401) {
      if (url === '/api/bootstrap') {
        setAuthToken(null);
      } else if (!isAuthOrBootstrap) {
        setAuthToken(null);
        unauthorizedHandler?.();
      }
    }
    const errPayload = (data as { error?: unknown })?.error;
    throw new Error(formatApiError(errPayload, res.status));
  }
  return data as T;
}

function datasetPayload(dataset:Dataset, creating=false) {
  const payload = {...dataset};
  // The server restores missing originals from rows on creation.
  if (creating && dataset.originalRows?.length === dataset.rows.length &&
      dataset.rows.every((row,i)=>JSON.stringify(row) === JSON.stringify(dataset.originalRows[i]))) {
    Reflect.deleteProperty(payload,'originalRows');
  }
  const body = JSON.stringify({dataset:payload});
  if (new Blob([body]).size > 25 * 1024 * 1024) throw Error('Expanded dataset exceeds 25 MB. Split it before saving.');
  return body;
}

export const dataraApi = {
  exportArchive: (password: string) => apiFetch<unknown>('/api/admin/export', {
    method: 'POST', body: JSON.stringify({password})
  }),
  health: () =>
    apiFetch<{
      ok: boolean;
      service: string;
      uptimeSeconds: number;
      encryptionAtRest: boolean;
      otpEmailAvailable?: boolean;
    }>('/api/health'),

  bootstrap: () => apiFetch<WorkspaceBundle>('/api/bootstrap'),

  enterDemo: async (plan?: 'Free' | 'Pro' | 'Business') => {
    const res = await apiFetch<{ token: string; bundle: WorkspaceBundle }>('/api/auth/demo', {
      method: 'POST',
      body: JSON.stringify({ plan }),
    });
    setAuthToken(res.token);
    return res.bundle;
  },

  register: async (payload: {
    name: string;
    email: string;
    password: string;
    roleTitle?: string;
    plan?: 'Free' | 'Pro' | 'Business';
    timezone?: string;
  }) => {
    const res = await apiFetch<{ token: string; bundle: WorkspaceBundle }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        timezone: payload.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'Asia/Kolkata',
      }),
    });
    setAuthToken(res.token);
    return res.bundle;
  },

  login: async (payload: { email: string; password: string; timezone?: string }) => {
    const res = await apiFetch<{ token: string; bundle: WorkspaceBundle }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        timezone: payload.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'Asia/Kolkata',
      }),
    });
    setAuthToken(res.token);
    return res.bundle;
  },

  requestOtp: (email: string) =>
    apiFetch<{ message: string; previewCode?: string }>('/api/auth/request-otp', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  verifyOtp: async (email: string, code: string) => {
    const res = await apiFetch<{ token: string; bundle: WorkspaceBundle }>('/api/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({
        email,
        code,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'Asia/Kolkata',
      }),
    });
    setAuthToken(res.token);
    return res.bundle;
  },

  switchAccount: async (userId: string) => {
    const res = await apiFetch<{ token: string; bundle: WorkspaceBundle }>('/api/auth/switch-account', {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
    setAuthToken(res.token);
    return res.bundle;
  },

  logout: async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    setAuthToken(null);
  },

  updateProfile: (payload: Record<string, unknown>) =>
    apiFetch<{ bundle: WorkspaceBundle }>('/api/user/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }).then((r) => r.bundle),

  createWorkspace: (payload: { name: string; description?: string; plan?: 'Free' | 'Pro' | 'Business' }) =>
    apiFetch<{ bundle: WorkspaceBundle }>('/api/workspaces', {
      method: 'POST',
      body: JSON.stringify(payload),
    }).then((r) => r.bundle),

  updateWorkspace: (workspaceId: string, payload: { name?: string; description?: string; plan?: 'Free' | 'Pro' | 'Business' }) =>
    apiFetch<{ bundle: WorkspaceBundle }>(`/api/workspaces/${workspaceId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }).then((r) => r.bundle),

  inviteMember: (workspaceId: string, payload: { email: string; role: WorkspaceRole }) =>
    apiFetch<{ bundle: WorkspaceBundle }>(`/api/workspaces/${workspaceId}/invite`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }).then((r) => r.bundle),

  acceptInvitation: (token: string) =>
    apiFetch<{ bundle: WorkspaceBundle }>('/api/invitations/accept', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }).then((r) => r.bundle),

  updateMemberRole: (workspaceId: string, memberId: string, role: WorkspaceRole) =>
    apiFetch<{ bundle: WorkspaceBundle }>(`/api/workspaces/${workspaceId}/members/${memberId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }).then((r) => r.bundle),

  removeMember: (workspaceId: string, memberId: string) =>
    apiFetch<{ bundle: WorkspaceBundle }>(`/api/workspaces/${workspaceId}/members/${memberId}`, {
      method: 'DELETE',
    }).then((r) => r.bundle),

  createDataset: async (dataset: Dataset) =>
    apiFetch<{ bundle: WorkspaceBundle }>('/api/datasets', {
      method: 'POST',
      body: datasetPayload(dataset,true),
    }).then((r) => r.bundle),

  updateDataset: async (dataset: Dataset) =>
    apiFetch<{ bundle: WorkspaceBundle }>(`/api/datasets/${dataset.id}`, {
      method: 'PUT',
      body: datasetPayload(dataset),
    }).then((r) => r.bundle),

  deleteDataset: (datasetId: string) =>
    apiFetch<{ bundle: WorkspaceBundle }>(`/api/datasets/${datasetId}`, {
      method: 'DELETE',
    }).then((r) => r.bundle),

  runReport: (workspaceId: string, id: string) =>
    apiFetch<{bundle:WorkspaceBundle}>(`/api/workspace/${encodeURIComponent(workspaceId)}/reports/${encodeURIComponent(id)}/run`,{method:'POST'}).then(r=>r.bundle),

  syncWorkspace: (workspaceId: string, payload: Partial<WorkspaceBundle>) =>
    apiFetch<{ bundle: WorkspaceBundle }>(`/api/workspace/${workspaceId}/sync`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }).then((r) => r.bundle),

  askAnalyst: (payload: {
    workspaceId: string;
    datasetId: string;
    question: string;
    format: 'Quick Answer' | 'Analysis' | 'Deep Analysis';
    history: { role: string; content: string }[];
  }) =>
    apiFetch<{ message: AIAnalystMessage; aiRequestsCount: number }>('/api/ai/analyst', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  explainAnomaly: (workspaceId: string, anomalyId: string) =>
    apiFetch<{ explanation: string; aiRequestsCount: number }>('/api/ai/explain-anomaly', {
      method: 'POST',
      body: JSON.stringify({ workspaceId, anomalyId }),
    }),

  generateStory: (workspaceId: string, dashboardId: string, datasetId: string) =>
    apiFetch<{ bundle: WorkspaceBundle }>('/api/ai/generate-story', {
      method: 'POST',
      body: JSON.stringify({ workspaceId, dashboardId, datasetId }),
    }).then((r) => r.bundle),

  fetchSharedDashboard: (token: string) =>
    apiFetch<{
      dashboard: WorkspaceBundle['dashboards'][0];
      dataset: Dataset | null;
      kpis: WorkspaceBundle['kpis'];
      anomalies: AnomalyRecord[];
      recommendations: RecommendationRecord[];
      goals: KPIGoal[];
    }>(`/api/shared/${encodeURIComponent(token)}`),

  claimPlatformOwner: (setupKey?: string) =>
    apiFetch<{ bundle: WorkspaceBundle }>('/api/platform-owner/claim', {
      method: 'POST',
      body: JSON.stringify({ setupKey }),
    }).then((r) => r.bundle),

  fetchAdminOverview: () => apiFetch<PlatformOverviewResponse>('/api/admin/overview'),

  fetchAdminUserDetail: (userId: string) =>
    apiFetch<PlatformUserDetailResponse>(`/api/admin/users/${encodeURIComponent(userId)}`),

  inspectAdminDashboard: (dashboardId: string) =>
    apiFetch<{
      dashboard: WorkspaceBundle['dashboards'][0];
      dataset: Dataset | null;
      kpis: WorkspaceBundle['kpis'];
      anomalies: AnomalyRecord[];
      recommendations: RecommendationRecord[];
      goals: KPIGoal[];
      workspaceName: string;
      ownerEmail: string;
    }>(`/api/admin/dashboards/${encodeURIComponent(dashboardId)}`),

  updateAdminUserStatus: (userId: string, status: 'Active' | 'Suspended') =>
    apiFetch<{ ok: true; status: 'Active' | 'Suspended' }>(`/api/admin/users/${encodeURIComponent(userId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  createAdminBackup: () =>
    apiFetch<{ backup: BackupRecord }>('/api/admin/backups', { method: 'POST' }).then((r) => r.backup),

  verifyAdminBackup: (backupId: string) =>
    apiFetch<{ valid: boolean; checksumVerified: boolean; record: BackupRecord }>(
      `/api/admin/backups/${encodeURIComponent(backupId)}/verify`,
      { method: 'POST' }
    ),

  restoreAdminBackup: (backupId: string) =>
    apiFetch<{ ok: true; restored: BackupRecord }>(`/api/admin/backups/${encodeURIComponent(backupId)}/restore`, {
      method: 'POST',
    }),
};
