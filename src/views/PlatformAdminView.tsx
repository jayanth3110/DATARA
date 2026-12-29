import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Archive,
  CheckCircle2,
  Database,
  Eye,
  FileText,
  HardDrive,
  LayoutDashboard,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { dataraApi } from '../services/apiClient';
import {
  calculateKPI,
  computeAggregation,
  computeForecast,
  evaluateDataQuality,
  formatValue,
  parseNumeric,
  profileDataset,
} from '../engine/analyticsEngine';
import { DataraChart } from '../components/DataraChart';
import type {
  AnomalyRecord,
  Dashboard,
  Dataset,
  KPIDefinition,
  KPIGoal,
  PlatformOverviewResponse,
  PlatformUserDetailResponse,
  RecommendationRecord,
} from '../types/datara';

interface PlatformAdminViewProps {
  currentUserId: string;
  onRefreshWorkspace?: () => Promise<void>;
}

type AdminSubTab = 'users' | 'workspaces' | 'backups' | 'logs';

export const PlatformAdminView: React.FC<PlatformAdminViewProps> = ({
  currentUserId,
  onRefreshWorkspace,
}) => {
  const [subTab, setSubTab] = useState<AdminSubTab>('users');
  const [overview, setOverview] = useState<PlatformOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState('');

  const [selectedUserDetail, setSelectedUserDetail] = useState<PlatformUserDetailResponse | null>(null);
  const [inspectedDashboard, setInspectedDashboard] = useState<{
    dashboard: Dashboard;
    dataset: Dataset | null;
    kpis: KPIDefinition[];
    anomalies: AnomalyRecord[];
    recommendations: RecommendationRecord[];
    goals: KPIGoal[];
    workspaceName: string;
    ownerEmail: string;
  } | null>(null);
  const [pendingRestoreId, setPendingRestoreId] = useState<string | null>(null);

  const loadOverview = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await dataraApi.fetchAdminOverview();
      setOverview(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Platform Owner console.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview();
  }, []);

  const filteredUsers = useMemo(() => {
    if (!overview) return [];
    const q = userSearch.trim().toLowerCase();
    if (!q) return overview.users;
    return overview.users.filter(
      (u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
    );
  }, [overview, userSearch]);

  const handleInspectUser = async (userId: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const detail = await dataraApi.fetchAdminUserDetail(userId);
      setSelectedUserDetail(detail);
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load user inventory.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStatus = async (userId: string, currentStatus: 'Active' | 'Suspended') => {
    const nextStatus = currentStatus === 'Active' ? 'Suspended' : 'Active';
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await dataraApi.updateAdminUserStatus(userId, nextStatus);
      setStatusMsg(`Updated account status to ${nextStatus}.`);
      await loadOverview();
      if (selectedUserDetail?.user.id === userId) {
        const refreshed = await dataraApi.fetchAdminUserDetail(userId);
        setSelectedUserDetail(refreshed);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update account status.');
    } finally {
      setBusy(false);
    }
  };

  const handleInspectDashboard = async (dashboardId: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const data = await dataraApi.inspectAdminDashboard(dashboardId);
      setInspectedDashboard(data);
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to inspect dashboard.');
    } finally {
      setBusy(false);
    }
  };

  const [exportPassword,setExportPassword] = useState('');
  const downloadArchive = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const encrypted = await dataraApi.exportArchive(exportPassword);
      const blob = new Blob([JSON.stringify(encrypted)], {type:'application/json'});
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'datara-full-' + Date.now() + '.enc.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url),60000);
      setStatusMsg('Download requested. Check your downloads and verify the archive before migration.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExportPassword('');
      setBusy(false);
    }
  };

  const handleCreateBackup = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const backup = await dataraApi.createAdminBackup();
      setStatusMsg(
        `Snapshot backup created (${backup.id}, ${backup.encrypted ? 'AES-256-GCM encrypted' : 'plaintext'}, ${(
          backup.sizeBytes / 1024
        ).toFixed(1)} KB).`
      );
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create backup.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyBackup = async (backupId: string) => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const result = await dataraApi.verifyAdminBackup(backupId);
      if (result.valid && result.checksumVerified) {
        setStatusMsg(
          `Verified ${backupId}: SHA-256 checksum & schema intact (${result.record.recordCounts.users} users, ${result.record.recordCounts.datasets} datasets).`
        );
      } else {
        setErrorMsg(`Backup ${backupId} failed verification.`);
      }
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreBackup = async (backupId: string) => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await dataraApi.restoreAdminBackup(backupId);
      setPendingRestoreId(null);
      setStatusMsg(`Restored Datara state from verified backup ${res.restored.id}.`);
      await loadOverview();
      if (onRefreshWorkspace) {
        await onRefreshWorkspace();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Backup restoration failed.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !overview) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-12 text-center text-xs text-slate-500">
        Loading Platform Owner telemetry and governance inventory…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
            <ShieldCheck className="w-3.5 h-3.5" />
            Platform Owner Governance Console
          </div>
          <h2 className="text-lg font-semibold text-slate-900">
            Multi-Tenant Inventory, System Health &amp; Disaster Recovery
          </h2>
          <p className="text-xs text-slate-600">
            All owner inspection and administrative operations are backend-authorized and recorded in the immutable audit log.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading || busy}
          className="inline-flex items-center gap-1.5 self-start rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:border-emerald-600 hover:text-emerald-700 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Telemetry
        </button>
      </div>

      {statusMsg && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{statusMsg}</span>
          </span>
          <button type="button" onClick={() => setStatusMsg(null)} className="text-emerald-700 hover:text-emerald-900 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{errorMsg}</span>
          </span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-red-500 hover:text-red-800 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* System Health Strip */}
      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-6 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 rounded-lg border border-slate-200 bg-[#F8FAFC] text-xs">
          <div className="p-3.5">
            <span className="text-[11px] text-slate-500 block">Server Health</span>
            <span className="mt-0.5 inline-flex items-center gap-1.5 font-semibold text-emerald-700 uppercase">
              <Activity className="w-3.5 h-3.5" />
              {overview.systemHealth.status}
            </span>
            <span className="block mt-0.5 font-mono-tabular text-[11px] text-slate-500">
              Uptime {Math.floor(overview.systemHealth.uptimeSeconds / 60)}m
            </span>
          </div>
          <div className="p-3.5">
            <span className="text-[11px] text-slate-500 block">At-Rest Encryption</span>
            <span
              className={`mt-0.5 font-semibold block ${
                overview.systemHealth.encryptionAtRest ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {overview.systemHealth.encryptionAtRest ? 'AES-256-GCM Active' : 'Key Unconfigured'}
            </span>
            <span className="block mt-0.5 text-[11px] text-slate-500">
              Source: {overview.systemHealth.encryptionKeySource}
            </span>
          </div>
          <div className="p-3.5">
            <span className="text-[11px] text-slate-500 block">Users &amp; Workspaces</span>
            <span className="mt-0.5 font-mono-tabular text-sm font-semibold text-slate-900 block">
              {overview.systemHealth.totalUsers} users · {overview.systemHealth.totalWorkspaces} ws
            </span>
            <span className="block mt-0.5 text-[11px] text-slate-500">
              {overview.systemHealth.totalDatasets} datasets · {overview.systemHealth.totalReports} reports
            </span>
          </div>
          <div className="p-3.5">
            <span className="text-[11px] text-slate-500 block">Memory (RSS / Heap)</span>
            <span className="mt-0.5 font-mono-tabular text-sm font-semibold text-slate-900 block">
              {overview.systemHealth.memoryRssMb} / {overview.systemHealth.heapUsedMb} MB
            </span>
            <span className="block mt-0.5 text-[11px] text-slate-500">
              Store {(overview.systemHealth.totalStoreBytes / 1024).toFixed(1)} KB
            </span>
          </div>
          <div className="p-3.5">
            <span className="text-[11px] text-slate-500 block">Recovery Targets</span>
            <span className="mt-0.5 font-mono-tabular font-semibold text-slate-900 block">
              RPO {overview.systemHealth.rpoTarget}
            </span>
            <span className="block mt-0.5 font-mono-tabular text-[11px] text-slate-500">
              RTO {overview.systemHealth.rtoTarget}
            </span>
          </div>
          <div className="p-3.5">
            <span className="text-[11px] text-slate-500 block">Recent Error Events</span>
            <span
              className={`mt-0.5 font-mono-tabular text-sm font-semibold block ${
                overview.systemHealth.recentErrorCount > 0 ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {overview.systemHealth.recentErrorCount} logged
            </span>
            <span className="block mt-0.5 text-[11px] text-slate-500">
              Rate limiter: {overview.systemHealth.rateLimiterActive ? 'Active' : 'Off'}
            </span>
          </div>
        </div>
      )}

      {/* Sub-Navigation */}
      <div className="flex flex-wrap items-center gap-1 p-0.5 rounded-md bg-[#F8FAFC] border border-slate-200 w-fit text-xs">
        {(
          [
            ['users', 'Users & Dashboards', Users],
            ['workspaces', 'Workspaces & Storage', HardDrive],
            ['backups', 'Backups & Recovery', Archive],
            ['logs', 'Audit & Error Logs', ShieldAlert],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded font-medium transition-colors cursor-pointer ${
              subTab === id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* USERS & DASHBOARDS TAB */}
      {overview && subTab === 'users' && (
        <div className="space-y-6">
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 bg-[#F8FAFC] border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">
                Registered Accounts ({filteredUsers.length})
              </h3>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Filter by name or email…"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] text-slate-500 bg-white">
                  <tr>
                    <th className="py-2.5 pl-5 pr-4 font-medium">User</th>
                    <th className="py-2.5 px-3 font-medium">Account Type</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-3 font-medium text-right">Workspaces</th>
                    <th className="py-2.5 px-3 font-medium text-right">Datasets</th>
                    <th className="py-2.5 px-3 font-medium text-right">Dashboards</th>
                    <th className="py-2.5 px-3 font-medium text-right">Storage</th>
                    <th className="py-2.5 px-3 font-medium text-right">Logins</th>
                    <th className="py-2.5 pl-3 pr-5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredUsers.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 pl-5 pr-4">
                        <div className="font-medium text-slate-900">{u.name}</div>
                        <div className="text-[11px] text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-2.5 px-3 text-[11px]">
                        {u.isPlatformOwner ? (
                          <span className="font-semibold text-emerald-700">Platform Owner</span>
                        ) : u.isDemoAccount ? (
                          <span className="font-medium text-amber-700">Demo Account</span>
                        ) : (
                          <span className="text-slate-600">Standard User</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex rounded px-2 py-0.5 text-[11px] font-medium ${
                            u.accountStatus === 'Active'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-red-50 text-red-700 border border-red-200'
                          }`}
                        >
                          {u.accountStatus}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-tabular">{u.workspaceCount}</td>
                      <td className="py-2.5 px-3 text-right font-mono-tabular">{u.datasetCount}</td>
                      <td className="py-2.5 px-3 text-right font-mono-tabular">{u.dashboardCount}</td>
                      <td className="py-2.5 px-3 text-right font-mono-tabular">
                        {(u.storageBytes / 1024).toFixed(1)} KB
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-tabular">{u.loginCount}</td>
                      <td className="py-2.5 pl-3 pr-5 text-right space-x-2.5 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleInspectUser(u.id)}
                          className="font-medium text-emerald-700 hover:underline cursor-pointer"
                        >
                          Inspect
                        </button>
                        {u.id !== currentUserId && !u.isPlatformOwner && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleStatus(u.id, u.accountStatus)}
                            className={`font-medium hover:underline cursor-pointer ${
                              u.accountStatus === 'Active' ? 'text-red-600' : 'text-slate-700'
                            }`}
                          >
                            {u.accountStatus === 'Active' ? 'Suspend' : 'Activate'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Selected User Inventory Drawer / Card */}
          {selectedUserDetail && (
            <div className="rounded-lg border border-emerald-200 bg-white p-5 space-y-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                    Authorized Account Inventory
                  </div>
                  <h4 className="text-base font-semibold text-slate-900">
                    {selectedUserDetail.user.name} ({selectedUserDetail.user.email})
                  </h4>
                  <p className="text-xs text-slate-500">
                    Timezone: {selectedUserDetail.user.timezone} · Last Login:{' '}
                    {selectedUserDetail.user.lastLoginAt
                      ? new Date(selectedUserDetail.user.lastLoginAt).toLocaleString()
                      : 'Never'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedUserDetail(null)}
                  className="rounded-md border border-slate-200 px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Close Inventory
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
                {/* Datasets */}
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-4 space-y-2.5">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                    <Database className="w-3.5 h-3.5 text-emerald-600" />
                    Datasets ({selectedUserDetail.datasets.length})
                  </div>
                  {selectedUserDetail.datasets.length === 0 ? (
                    <p className="text-slate-500">No uploaded datasets.</p>
                  ) : (
                    <div className="space-y-2">
                      {selectedUserDetail.datasets.map((ds) => (
                        <div key={ds.id} className="rounded border border-slate-200 bg-white p-2.5">
                          <div className="font-medium text-slate-900 truncate">{ds.name}</div>
                          <div className="mt-0.5 font-mono-tabular text-[11px] text-slate-500">
                            {ds.fileFormat.toUpperCase()} · {ds.rowCount} rows × {ds.columnCount} cols ·{' '}
                            {(ds.fileSizeBytes / 1024).toFixed(1)} KB
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Dashboards */}
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-4 space-y-2.5">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                    <LayoutDashboard className="w-3.5 h-3.5 text-emerald-600" />
                    Dashboards ({selectedUserDetail.dashboards.length})
                  </div>
                  {selectedUserDetail.dashboards.length === 0 ? (
                    <p className="text-slate-500">No created dashboards.</p>
                  ) : (
                    <div className="space-y-2">
                      {selectedUserDetail.dashboards.map((dash) => (
                        <div key={dash.id} className="rounded border border-slate-200 bg-white p-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 truncate">{dash.name}</div>
                            <div className="mt-0.5 font-mono-tabular text-[11px] text-slate-500">
                              {dash.widgetCount} widgets · {dash.isPublicReadOnly ? 'Shared' : 'Private'}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleInspectDashboard(dash.id)}
                            className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 shrink-0 cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            View
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Reports */}
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-4 space-y-2.5">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                    <FileText className="w-3.5 h-3.5 text-emerald-600" />
                    Saved Reports ({selectedUserDetail.reports.length})
                  </div>
                  {selectedUserDetail.reports.length === 0 ? (
                    <p className="text-slate-500">No saved reports.</p>
                  ) : (
                    <div className="space-y-2">
                      {selectedUserDetail.reports.map((rep) => (
                        <div key={rep.id} className="rounded border border-slate-200 bg-white p-2.5">
                          <div className="font-medium text-slate-900 truncate">{rep.title}</div>
                          <div className="mt-0.5 font-mono-tabular text-[11px] text-slate-500">
                            {rep.reportingPeriod} · {new Date(rep.generatedAt).toLocaleDateString()}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* WORKSPACES TAB */}
      {overview && subTab === 'workspaces' && (
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-3.5 bg-[#F8FAFC] border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">
              All Workspaces ({overview.workspaces.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[11px] text-slate-500">
                <tr>
                  <th className="py-2.5 pl-5 pr-4 font-medium">Workspace</th>
                  <th className="py-2.5 px-3 font-medium">Owner</th>
                  <th className="py-2.5 px-3 font-medium">Plan</th>
                  <th className="py-2.5 px-3 font-medium text-right">Members</th>
                  <th className="py-2.5 px-3 font-medium text-right">Datasets</th>
                  <th className="py-2.5 px-3 font-medium text-right">Dashboards</th>
                  <th className="py-2.5 px-3 font-medium text-right">AI Requests</th>
                  <th className="py-2.5 pl-3 pr-5 font-medium text-right">Storage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {overview.workspaces.map((ws) => (
                  <tr key={ws.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pl-5 pr-4">
                      <span className="font-medium text-slate-900">{ws.name}</span>
                      {ws.isDemoWorkspace && (
                        <span className="ml-2 text-[10px] font-semibold uppercase text-amber-700">Demo</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{ws.ownerEmail}</td>
                    <td className="py-2.5 px-3 font-medium text-emerald-700">{ws.plan}</td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular">{ws.memberCount}</td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular">{ws.datasetCount}</td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular">{ws.dashboardCount}</td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular">{ws.aiRequestsCount}</td>
                    <td className="py-2.5 pl-3 pr-5 text-right font-mono-tabular">
                      {(ws.storageBytes / 1024).toFixed(1)} KB
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* BACKUPS TAB */}
      {overview && subTab === 'backups' && (
        <div className="space-y-4">
            <section className="space-y-3 rounded-xl border border-slate-200 p-4">
              <h3 className="text-sm font-semibold">Full database export</h3>
              <p className="text-xs text-slate-600">Includes all workspaces, credentials and active sessions. Store the server encryption key separately. This archive excludes previous snapshots.</p>
              <input type="password" aria-label="Platform owner password" autoComplete="current-password"
                placeholder="Owner password" value={exportPassword} onChange={e=>setExportPassword(e.target.value)}
                className="rounded-lg border px-3 py-2 text-sm" />
              <button type="button" disabled={busy || !exportPassword} onClick={downloadArchive}
                className="ml-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm text-white disabled:opacity-50">
                Download encrypted backup
              </button>
            </section>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-[#F8FAFC] px-5 py-4">
            <div className="text-xs">
              <h3 className="text-sm font-semibold text-slate-900">Server snapshots</h3>
              <p className="text-slate-600 mt-0.5">
                Snapshots run automatically every 15 minutes and before restore operations. Checksums use SHA-256.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreateBackup()}
              className="rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              Create Snapshot Now
            </button>
          </div>

          {pendingRestoreId && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-5 py-3.5 text-xs text-amber-900">
              <span>
                Confirm full restoration from backup <strong className="font-mono-tabular">{pendingRestoreId}</strong>? A
                pre-restore safety backup of the current database will be captured automatically.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPendingRestoreId(null)}
                  className="rounded border border-amber-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRestoreBackup(pendingRestoreId)}
                  className="rounded bg-amber-700 px-3.5 py-1.5 font-semibold text-white hover:bg-amber-800 disabled:opacity-50 cursor-pointer"
                >
                  Confirm Restore
                </button>
              </div>
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] text-slate-500 bg-[#F8FAFC]">
                  <tr>
                    <th className="py-2.5 pl-5 pr-4 font-medium">Backup ID</th>
                    <th className="py-2.5 px-3 font-medium">Created</th>
                    <th className="py-2.5 px-3 font-medium">Reason</th>
                    <th className="py-2.5 px-3 font-medium">Encryption</th>
                    <th className="py-2.5 px-3 font-medium">Contents</th>
                    <th className="py-2.5 px-3 font-medium text-right">Size</th>
                    <th className="py-2.5 pl-3 pr-5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {overview.backups.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        No backup snapshots generated yet.
                      </td>
                    </tr>
                  ) : (
                    overview.backups.map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pl-5 pr-4 font-mono-tabular font-medium text-slate-900">
                          {b.id}
                          <div className="text-[10px] text-slate-400">
                            sha256: {b.checksumSha256.slice(0, 14)}…
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">
                          {new Date(b.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">{b.reason}</td>
                        <td className="py-2.5 px-3">
                          <span className={b.encrypted ? 'text-emerald-700 font-medium' : 'text-amber-700'}>
                            {b.encrypted ? 'AES-256-GCM' : 'Plaintext'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono-tabular text-[11px] text-slate-600">
                          {b.recordCounts.users}u · {b.recordCounts.workspaces}ws · {b.recordCounts.datasets}ds ·{' '}
                          {b.recordCounts.dashboards}db
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-tabular">
                          {(b.sizeBytes / 1024).toFixed(1)} KB
                        </td>
                        <td className="py-2.5 pl-3 pr-5 text-right space-x-3 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleVerifyBackup(b.id)}
                            className="font-medium text-emerald-700 hover:underline cursor-pointer"
                          >
                            Verify
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setPendingRestoreId(b.id)}
                            className="inline-flex items-center gap-1 font-medium text-amber-700 hover:underline cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Restore
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* AUDIT & ERROR LOGS TAB */}
      {overview && subTab === 'logs' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-3.5 bg-[#F8FAFC] border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">
                Immutable Security &amp; Owner Audit Trail ({overview.auditLogs.length})
              </h3>
            </div>
            <div className="max-h-96 overflow-y-auto divide-y divide-slate-200 text-xs">
              {overview.auditLogs.length === 0 ? (
                <p className="p-6 text-center text-slate-500">No audit entries recorded yet.</p>
              ) : (
                overview.auditLogs.map((log) => (
                  <div key={log.id} className="px-5 py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tabular font-semibold text-slate-900">{log.action}</span>
                      <span className="font-mono-tabular text-[11px] text-slate-400">
                        {new Date(log.timestamp).toLocaleString()}
                      </span>
                    </div>
                    <div className="text-slate-600">{log.targetSummary}</div>
                    <div className="text-[11px] text-slate-400">
                      Actor: {log.actorEmail} ({log.actorRole}) · {log.targetType}: {log.targetId}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-3.5 bg-[#F8FAFC] border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">
                Server Error &amp; Auth Failure Stream ({overview.errorLogs.length})
              </h3>
            </div>
            <div className="max-h-96 overflow-y-auto divide-y divide-slate-200 text-xs">
              {overview.errorLogs.length === 0 ? (
                <p className="p-6 text-center text-slate-500">Zero server errors or auth lockouts recorded.</p>
              ) : (
                overview.errorLogs.map((err) => (
                  <div key={err.id} className="px-5 py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-mono-tabular font-semibold ${
                          err.statusCode >= 500 ? 'text-red-700' : 'text-amber-700'
                        }`}
                      >
                        {err.statusCode} · {err.method} {err.route}
                      </span>
                      <span className="font-mono-tabular text-[11px] text-slate-400">
                        {new Date(err.timestamp).toLocaleString()}
                      </span>
                    </div>
                    <div className="text-slate-700">{err.message}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* READ-ONLY DASHBOARD INSPECTOR MODAL */}
      {inspectedDashboard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setInspectedDashboard(null)}
        >
          <div
            className="w-full max-w-5xl max-h-[88vh] flex flex-col rounded-xl border border-slate-200 bg-[#F7F8FA] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                  Authorized Read-Only Inspection · Logged to Audit Trail
                </span>
                <h4 className="text-base font-semibold text-slate-900">
                  {inspectedDashboard.dashboard.name}
                </h4>
                <p className="text-xs text-slate-500">
                  Workspace: {inspectedDashboard.workspaceName} · Owner: {inspectedDashboard.ownerEmail}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedDashboard(null)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                aria-label="Close inspector"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                {inspectedDashboard.dashboard.widgets
                  .filter((w) => w.visible)
                  .map((w) => {
                    const dataset = inspectedDashboard.dataset;
                    const spanClass =
                      w.colSpan === 4
                        ? 'md:col-span-2 xl:col-span-4'
                        : w.colSpan === 3
                          ? 'md:col-span-2 xl:col-span-3'
                          : w.colSpan === 2
                            ? 'md:col-span-2'
                            : '';

                    if (w.type === 'kpi') {
                      const kpiDef = inspectedDashboard.kpis.find((k) => k.id === w.kpiId);
                      let val = '—';
                      if (dataset && kpiDef) {
                        val = calculateKPI(dataset, kpiDef).formattedValue;
                      } else if (dataset) {
                        const metricCol = w.metricColumn ?? dataset.columns[0]?.name;
                        if (metricCol) {
                          val = formatValue(
                            computeAggregation(dataset, {
                              metricColumn: metricCol,
                              aggregation: w.aggregation ?? 'sum',
                              filters: w.filters ?? [],
                            }).value,
                            w.format ?? 'compact'
                          );
                        }
                      }
                      return (
                        <div key={w.id} className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5`}>
                          <p className="text-xs text-slate-500">{w.title}</p>
                          <p className="mt-2 font-mono-tabular text-2xl font-semibold text-slate-900">{val}</p>
                        </div>
                      );
                    }

                    if (w.type === 'quality' && dataset) {
                      const qual = evaluateDataQuality(dataset, profileDataset(dataset));
                      return (
                        <div key={w.id} className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5`}>
                          <p className="text-xs text-slate-500">{w.title}</p>
                          <p className="mt-2 font-mono-tabular text-2xl font-semibold text-emerald-700">
                            {qual.overallScore.toFixed(1)}%
                          </p>
                        </div>
                      );
                    }

                    if ((w.type === 'bar' || w.type === 'line' || w.type === 'area' || w.type === 'pie') && dataset) {
                      const metricCol =
                        w.metricColumn ?? dataset.columns.find((c) => c.type === 'number')?.name ?? dataset.columns[0]?.name;
                      const dimCol =
                        w.dimensionColumn ??
                        dataset.columns.find((c) =>
                          w.type === 'line' || w.type === 'area' ? c.type === 'date' : c.type === 'string'
                        )?.name ??
                        dataset.columns[0]?.name;
                      const agg = computeAggregation(dataset, {
                        metricColumn: metricCol,
                        aggregation: w.aggregation ?? 'sum',
                        dimensionColumn: dimCol,
                        filters: w.filters ?? [],
                        sortOrder: w.sortOrder ?? (w.type === 'line' || w.type === 'area' ? 'asc' : 'desc'),
                        limit: w.limit ?? 12,
                      });
                      return (
                        <div key={w.id} className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5`}>
                          <p className="text-sm font-medium text-slate-900 mb-3">{w.title}</p>
                          <DataraChart
                            type={w.type}
                            data={agg.breakdown.map((p) => ({ label: p.label, value: p.value }))}
                            format={w.format ?? 'compact'}
                            height={200}
                          />
                        </div>
                      );
                    }

                    if (w.type === 'forecast' && dataset) {
                      const dateCol = w.dimensionColumn ?? dataset.columns.find((c) => c.type === 'date')?.name ?? '';
                      const metricCol =
                        w.metricColumn ?? dataset.columns.find((c) => c.type === 'number')?.name ?? '';
                      let pts = null;
                      try {
                        pts = computeForecast(dataset, dateCol, metricCol, 6).points;
                      } catch {
                        pts = null;
                      }
                      return (
                        <div key={w.id} className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5`}>
                          <p className="text-sm font-medium text-slate-900 mb-3">{w.title}</p>
                          {pts ? (
                            <DataraChart type="forecast" forecastPoints={pts} format={w.format ?? 'compact'} height={200} />
                          ) : (
                            <p className="text-xs text-slate-500">Insufficient sequential points for forecast.</p>
                          )}
                        </div>
                      );
                    }

                    if (w.type === 'scatter' && dataset) {
                      const xCol = w.dimensionColumn ?? dataset.columns.find((c) => c.type === 'number')?.name ?? '';
                      const yCol =
                        w.metricColumn ?? dataset.columns.filter((c) => c.type === 'number')[1]?.name ?? xCol;
                      const pts = dataset.rows
                        .slice(0, 120)
                        .map((r) => ({ x: parseNumeric(r[xCol]), y: parseNumeric(r[yCol]) }))
                        .filter((p): p is { x: number; y: number } => p.x !== null && p.y !== null)
                        .map((p) => ({ label: String(p.x), value: p.y }));
                      return (
                        <div key={w.id} className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5`}>
                          <p className="text-sm font-medium text-slate-900 mb-3">{w.title}</p>
                          <DataraChart type="scatter" data={pts} format={w.format ?? 'compact'} height={200} />
                        </div>
                      );
                    }

                    return (
                      <div key={w.id} className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5`}>
                        <p className="text-sm font-medium text-slate-900">{w.title}</p>
                        <p className="mt-2 text-xs text-slate-600">
                          {w.narrativeContent || w.subtitle || `Widget type: ${w.type}`}
                        </p>
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
