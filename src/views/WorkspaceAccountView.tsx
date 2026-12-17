import React, { useEffect, useState } from 'react';
import { UserPlus, Trash2, CheckCircle2, AlertCircle, KeyRound, Shield } from 'lucide-react';
import type { UserAccount, Workspace, WorkspaceBundle, WorkspaceRole } from '../types/datara';
import { dataraApi } from '../services/apiClient';

interface WorkspaceAccountViewProps {
  initialTab?: 'workspace' | 'account';
  bundle: WorkspaceBundle;
  onBundleUpdate: (bundle: WorkspaceBundle) => void;
}

const PLAN_LIMITS = {
  Free: { datasets: 3, members: 2, aiRequests: 50, dashboards: 2, storageMb: 25 },
  Pro: { datasets: 25, members: 15, aiRequests: 1000, dashboards: 20, storageMb: 500 },
  Business: { datasets: 250, members: 100, aiRequests: 10000, dashboards: 200, storageMb: 5000 },
};

export const WorkspaceAccountView: React.FC<WorkspaceAccountViewProps> = ({
  initialTab = 'workspace',
  bundle,
  onBundleUpdate,
}) => {
  const [tab, setTab] = useState<'workspace' | 'account'>(initialTab);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeWs: Workspace =
    bundle.workspaces.find((w) => w.id === bundle.activeWorkspaceId) ?? bundle.workspaces[0];
  const currentMember = activeWs?.members.find((m) => m.userId === bundle.user.id);
  const currentRole: WorkspaceRole = currentMember?.role ?? 'VIEWER';
  const isAdminOrOwner = currentRole === 'OWNER' || currentRole === 'ADMIN';

  const [newWsName, setNewWsName] = useState('');
  const [editWsName, setEditWsName] = useState(activeWs?.name ?? '');
  const [editWsDesc, setEditWsDesc] = useState(activeWs?.description ?? '');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>('EDITOR');
  const [inviteTokenInput, setInviteTokenInput] = useState('');

  const [authMode, setAuthMode] = useState<'login' | 'register' | 'otp'>('login');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);

  const [profName, setProfName] = useState(bundle.user.name);
  const [profTitle, setProfTitle] = useState(bundle.user.roleTitle);
  const [profTimezone, setProfTimezone] = useState(bundle.user.timezone ?? 'Asia/Kolkata');
  const [ownerClaimKey, setOwnerClaimKey] = useState('');
  const [otpAvailable, setOtpAvailable] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    dataraApi
      .health()
      .then((h) => {
        if (active && typeof h.otpEmailAvailable === 'boolean') {
          setOtpAvailable(h.otpEmailAvailable);
        }
      })
      .catch(() => {
        // non-fatal
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setEditWsName(activeWs?.name ?? '');
    setEditWsDesc(activeWs?.description ?? '');
  }, [activeWs?.id, activeWs?.name, activeWs?.description]);

  useEffect(() => {
    setProfName(bundle.user.name);
    setProfTitle(bundle.user.roleTitle);
    setProfTimezone(bundle.user.timezone ?? 'Asia/Kolkata');
  }, [bundle.user.id, bundle.user.name, bundle.user.roleTitle, bundle.user.timezone]);

  const runAction = async (fn: () => Promise<WorkspaceBundle>, successText: string): Promise<boolean> => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const updated = await fn();
      onBundleUpdate(updated);
      setStatusMsg(successText);
      return true;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Operation failed.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const limits = PLAN_LIMITS[activeWs?.plan ?? 'Pro'];

  return (
    <div className="space-y-5">
      <div className="border-b border-slate-200 pb-4">
        <div className="flex flex-wrap items-center gap-0.5 p-0.5 rounded-md bg-[#F8FAFC] border border-slate-200 w-fit">
          <button
            type="button"
            onClick={() => setTab('workspace')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
              tab === 'workspace' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Workspace, RBAC &amp; Plan
          </button>
          <button
            type="button"
            onClick={() => setTab('account')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
              tab === 'account' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Account, Authentication &amp; Settings
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {tab === 'workspace' && activeWs && (
        <div className="space-y-6">
          {/* Split-Pane Settings & Usage Quota Ribbon */}
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div className="lg:col-span-6 p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-sm font-semibold text-slate-900">Workspace Settings</h3>
                <span className="text-xs text-emerald-700 font-medium">Role: {currentRole}</span>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Active Workspace</label>
                <select
                  value={bundle.activeWorkspaceId}
                  onChange={(e) =>
                    runAction(() => dataraApi.updateProfile({ activeWorkspaceId: e.target.value }), 'Switched active workspace.')
                  }
                  className="w-full rounded-md border border-slate-300 bg-[#F8FAFC] px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
                >
                  {bundle.workspaces.map((ws) => (
                    <option key={ws.id} value={ws.id}>
                      {ws.name} ({ws.plan})
                    </option>
                  ))}
                </select>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!isAdminOrOwner || !editWsName.trim()) return;
                  void runAction(
                    () => dataraApi.updateWorkspace(activeWs.id, { name: editWsName.trim(), description: editWsDesc }),
                    'Workspace details updated.'
                  );
                }}
                className="space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    disabled={!isAdminOrOwner || busy}
                    value={editWsName}
                    onChange={(e) => setEditWsName(e.target.value)}
                    placeholder="Workspace name"
                    className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 disabled:opacity-50 focus:border-emerald-600 focus:outline-none"
                  />
                  <input
                    type="text"
                    disabled={!isAdminOrOwner || busy}
                    value={editWsDesc}
                    onChange={(e) => setEditWsDesc(e.target.value)}
                    placeholder="Workspace description"
                    className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 disabled:opacity-50 focus:border-emerald-600 focus:outline-none"
                  />
                </div>

                {isAdminOrOwner && (
                  <button
                    type="submit"
                    disabled={busy || !editWsName.trim()}
                    className="px-3.5 py-1.5 text-xs font-semibold rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    Update Workspace
                  </button>
                )}
              </form>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newWsName.trim()) return;
                  const ok = await runAction(
                    () => dataraApi.createWorkspace({ name: newWsName.trim() }),
                    'Created new workspace.'
                  );
                  if (ok) setNewWsName('');
                }}
                className="pt-3 border-t border-slate-200 flex gap-2"
              >
                <input
                  type="text"
                  required
                  disabled={busy}
                  placeholder="Create new workspace…"
                  value={newWsName}
                  onChange={(e) => setNewWsName(e.target.value)}
                  className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy || !newWsName.trim()}
                  className="px-3.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:border-emerald-600 hover:text-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  Create
                </button>
              </form>
            </div>

            <div className="lg:col-span-6 bg-[#F8FAFC] p-5 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Plan Entitlements</h3>
                  <p className="text-[11px] text-slate-500">Workspace quota tracking and role governance</p>
                </div>
                <select
                  disabled={!isAdminOrOwner}
                  value={activeWs.plan}
                  onChange={(e) =>
                    runAction(
                      () => dataraApi.updateWorkspace(activeWs.id, { plan: e.target.value as Workspace['plan'] }),
                      `Workspace plan tier set to ${e.target.value}.`
                    )
                  }
                  className="rounded-md border border-emerald-600/35 bg-white px-3 py-1 text-xs font-medium text-emerald-800 focus:outline-none"
                >
                  <option value="Free">Free Plan</option>
                  <option value="Pro">Pro Plan</option>
                  <option value="Business">Business Plan</option>
                </select>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 rounded-md border border-slate-200 bg-white text-xs">
                <div className="p-3">
                  <span className="text-[11px] text-slate-500 block">Datasets</span>
                  <span className="font-mono-tabular text-base font-semibold text-slate-900">
                    {bundle.usage.datasetCount} / {limits.datasets}
                  </span>
                </div>
                <div className="p-3">
                  <span className="text-[11px] text-slate-500 block">Dashboards</span>
                  <span className="font-mono-tabular text-base font-semibold text-slate-900">
                    {bundle.usage.dashboardCount} / {limits.dashboards}
                  </span>
                </div>
                <div className="p-3">
                  <span className="text-[11px] text-slate-500 block">AI Requests</span>
                  <span className="font-mono-tabular text-base font-semibold text-emerald-700">
                    {bundle.usage.aiRequestsCount} / {limits.aiRequests}
                  </span>
                </div>
                <div className="p-3">
                  <span className="text-[11px] text-slate-500 block">Members</span>
                  <span className="font-mono-tabular text-base font-semibold text-slate-900">
                    {activeWs.members.length} / {limits.members}
                  </span>
                </div>
              </div>

              <div className="text-xs text-slate-600">
                Storage Used:{' '}
                <span className="font-mono-tabular font-semibold text-slate-900">
                  {(bundle.usage.storageBytes / 1024).toFixed(1)} KB
                </span>{' '}
                of {limits.storageMb} MB
              </div>
            </div>
          </div>

          {/* Members & RBAC */}
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white divide-y divide-slate-200">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 px-5 py-3.5 bg-[#F8FAFC]">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Workspace Members &amp; Role Enforcement</h3>
                <p className="text-[11px] text-slate-500">
                  Switch persona below to verify Owner, Editor, or Viewer boundaries live.
                </p>
              </div>

              {isAdminOrOwner && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!inviteEmail.trim()) return;
                    const email = inviteEmail.trim();
                    const ok = await runAction(
                      () => dataraApi.inviteMember(activeWs.id, { email, role: inviteRole }),
                      `Invitation issued for ${email}.`
                    );
                    if (ok) setInviteEmail('');
                  }}
                  className="flex flex-wrap items-center gap-2"
                >
                  <input
                    type="email"
                    required
                    disabled={busy}
                    placeholder="colleague@company.com"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                  />
                  <select
                    disabled={busy}
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as WorkspaceRole)}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                  >
                    <option value="ADMIN">ADMIN</option>
                    <option value="EDITOR">EDITOR</option>
                    <option value="VIEWER">VIEWER</option>
                  </select>
                  <button
                    type="submit"
                    disabled={busy || !inviteEmail.trim()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" /> Invite
                  </button>
                </form>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] text-slate-500">
                  <tr>
                    <th className="py-2.5 pl-5 pr-4 font-medium">Member</th>
                    <th className="py-2.5 px-4 font-medium">Email</th>
                    <th className="py-2.5 px-4 font-medium">Role</th>
                    <th className="py-2.5 pl-4 pr-5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {activeWs.members.map((mem) => (
                    <tr key={mem.id} className="hover:bg-slate-50/60">
                      <td className="py-2.5 pl-5 pr-4 text-slate-900 font-medium">
                        {mem.name}
                        {mem.userId === bundle.user.id ? ' (You)' : ''}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{mem.email}</td>
                      <td className="py-2.5 px-4">
                        {isAdminOrOwner && mem.role !== 'OWNER' ? (
                          <select
                            value={mem.role}
                            onChange={(e) =>
                              runAction(
                                () => dataraApi.updateMemberRole(activeWs.id, mem.id, e.target.value as WorkspaceRole),
                                `Updated ${mem.name} role to ${e.target.value}.`
                              )
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                          >
                            <option value="ADMIN">ADMIN</option>
                            <option value="EDITOR">EDITOR</option>
                            <option value="VIEWER">VIEWER</option>
                          </select>
                        ) : (
                          <span className="font-mono-tabular font-semibold text-emerald-700">{mem.role}</span>
                        )}
                      </td>
                      <td className="py-2.5 pl-4 pr-5 text-right space-x-2.5">
                        {mem.userId !== bundle.user.id &&
                          (currentRole === 'OWNER' || bundle.isRolePreview) &&
                          activeWs.members.some((m) => m.userId === bundle.user.id) && (
                            <button
                              type="button"
                              onClick={() =>
                                runAction(
                                  () => dataraApi.switchAccount(mem.userId),
                                  `Signed in as ${mem.name} (${mem.role}) to test role permissions.`
                                )
                              }
                              className="font-medium text-emerald-700 hover:underline cursor-pointer"
                            >
                              {bundle.isRolePreview && mem.role === 'OWNER' ? 'Return To Owner' : 'Switch To Role'}
                            </button>
                          )}
                        {isAdminOrOwner && mem.role !== 'OWNER' && (
                          <button
                            type="button"
                            onClick={() =>
                              runAction(() => dataraApi.removeMember(activeWs.id, mem.id), `Removed ${mem.name}.`)
                            }
                            className="text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5 inline" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {activeWs.invitations.length > 0 && (
              <div className="px-5 py-3.5 bg-[#F8FAFC] space-y-1.5 text-xs">
                <div className="font-semibold text-slate-800">Pending Invitations ({activeWs.invitations.length})</div>
                {activeWs.invitations.map((inv) => (
                  <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 text-slate-600">
                    <span>
                      {inv.email} · {inv.role} · {inv.status}
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="font-mono-tabular">Token: {inv.token}</span>
                      <button
                        type="button"
                        onClick={() => setInviteTokenInput(inv.token)}
                        className="font-medium text-emerald-700 hover:underline cursor-pointer"
                      >
                        Use Token
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {bundle.pendingInvitations && bundle.pendingInvitations.length > 0 && (
              <div className="px-5 py-3.5 bg-emerald-50/50 space-y-2 text-xs">
                <div className="font-semibold text-emerald-900">
                  Invitations Addressed To You ({bundle.pendingInvitations.length})
                </div>
                {bundle.pendingInvitations.map((inv) => (
                  <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 text-emerald-800">
                    <span>
                      Invited as <strong>{inv.role}</strong> ({inv.email})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        runAction(
                          () => dataraApi.acceptInvitation(inv.token),
                          `Accepted workspace invitation as ${inv.role}.`
                        )
                      }
                      className="px-3 py-1 rounded-md bg-emerald-700 text-white font-medium hover:bg-emerald-800 cursor-pointer"
                    >
                      Accept Invitation
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="px-5 py-3.5 bg-white flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="text-slate-600">
                Have a workspace invitation token? Enter it to join as the invited member.
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const token = inviteTokenInput.trim();
                  if (!token) return;
                  const ok = await runAction(
                    () => dataraApi.acceptInvitation(token),
                    'Workspace invitation accepted.'
                  );
                  if (ok) setInviteTokenInput('');
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  required
                  disabled={busy}
                  placeholder="inv_..."
                  value={inviteTokenInput}
                  onChange={(e) => setInviteTokenInput(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono-tabular text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy || !inviteTokenInput.trim()}
                  className="px-3 py-1.5 rounded-md bg-slate-900 text-white font-medium hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  Accept Token
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {tab === 'account' && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="lg:col-span-6 p-6 space-y-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!profName.trim()) return;
              void runAction(
                () =>
                  dataraApi.updateProfile({
                    name: profName.trim(),
                    roleTitle: profTitle.trim(),
                    timezone: profTimezone,
                  }),
                'Profile saved.'
              );
            }}
            className="space-y-4"
          >
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <Shield className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-semibold text-slate-900">Account Profile &amp; Notification Preferences</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-600 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  disabled={busy}
                  value={profName}
                  onChange={(e) => setProfName(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Title</label>
                <input
                  type="text"
                  disabled={busy}
                  value={profTitle}
                  onChange={(e) => setProfTitle(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </div>
            <div className="text-xs">
              <label className="block text-slate-600 mb-1">Greeting &amp; Reporting Timezone</label>
              <select
                disabled={busy}
                value={profTimezone}
                onChange={(e) => setProfTimezone(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                {Array.from(
                  new Set([
                    profTimezone,
                    'Asia/Kolkata',
                    'UTC',
                    'America/New_York',
                    'America/Chicago',
                    'America/Los_Angeles',
                    'Europe/London',
                    'Europe/Berlin',
                    'Asia/Singapore',
                    'Asia/Tokyo',
                    'Australia/Sydney',
                  ])
                ).map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2 text-xs pt-1">
              {(
                [
                  ['goalAlerts', 'KPI Goal Threshold Alerts'],
                  ['anomalyAlerts', 'Statistical Anomaly Notifications'],
                  ['reportUpdates', 'Report Snapshot Notifications'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={bundle.user.notificationPreferences[key]}
                    onChange={(e) =>
                      runAction(
                        () =>
                          dataraApi.updateProfile({
                            notificationPreferences: {
                              ...bundle.user.notificationPreferences,
                              [key]: e.target.checked,
                            } as UserAccount['notificationPreferences'],
                          }),
                        'Notification preferences updated.'
                      )
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
            <button
              type="submit"
              disabled={busy || !profName.trim()}
              className="px-4 py-1.5 text-xs font-semibold rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              Save Profile
            </button>
          </form>

          {bundle.canClaimPlatformOwner && !bundle.user.isPlatformOwner && !bundle.user.isDemoAccount && (
            <div className="border-t border-slate-200 pt-5 space-y-3 text-xs">
              <div className="font-semibold text-slate-900">Platform Owner Provisioning</div>
              <p className="text-slate-600 leading-relaxed">
                No Platform Owner is currently assigned on this instance. Claim the Platform Owner governance role for your account.
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  type="password"
                  name="platform-owner-setup-key"
                  autoComplete="off"
                  disabled={busy}
                  placeholder="Optional setup secret"
                  value={ownerClaimKey}
                  onChange={(e) => setOwnerClaimKey(e.target.value)}
                  className="flex-1 min-w-[160px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAction(
                      () => dataraApi.claimPlatformOwner(ownerClaimKey.trim() || undefined),
                      'Platform Owner role granted. Open Owner Admin Console in the sidebar.'
                    )
                  }
                  className="rounded-md bg-emerald-700 px-3.5 py-1.5 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                >
                  Claim Platform Owner
                </button>
              </div>
            </div>
          )}
          </div>

          <div className="lg:col-span-6 bg-[#F8FAFC] p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-semibold text-slate-900">Authentication &amp; Email OTP</h3>
              </div>
              <div className="flex gap-0.5 p-0.5 rounded-md bg-white border border-slate-200 text-[11px]">
                {(['login', 'register', 'otp'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setAuthMode(m);
                      setAuthPassword('');
                      setPreviewOtp(null);
                      setOtpCode('');
                      setErrorMsg(null);
                      setStatusMsg(null);
                    }}
                    className={`px-2.5 py-1 rounded cursor-pointer ${
                      authMode === m ? 'bg-slate-900 text-white font-medium' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {m.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                if (authMode === 'login') {
                  const ok = await runAction(
                    () => dataraApi.login({ email: authEmail.trim(), password: authPassword }),
                    'Signed in successfully.'
                  );
                  if (ok) setAuthPassword('');
                } else if (authMode === 'register') {
                  const ok = await runAction(
                    () => dataraApi.register({ name: authName.trim(), email: authEmail.trim(), password: authPassword }),
                    'Account registered and workspace initialized.'
                  );
                  if (ok) {
                    setAuthPassword('');
                    setAuthName('');
                  }
                } else {
                  const ok = await runAction(
                    () => dataraApi.verifyOtp(authEmail.trim(), otpCode.trim()),
                    'Verified Email OTP session.'
                  );
                  if (ok) {
                    setPreviewOtp(null);
                    setOtpCode('');
                  }
                }
              }}
              className="space-y-3 text-xs"
            >
              {authMode === 'register' && (
                <input
                  name="name"
                  type="text"
                  required
                  autoComplete="name"
                  disabled={busy}
                  placeholder="Full Name"
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                />
              )}
              <input
                name="email"
                type="email"
                required
                autoComplete="email"
                disabled={busy}
                placeholder="Email address (e.g. elena@datara.io)"
                value={authEmail}
                onChange={(e) => {
                  setAuthEmail(e.target.value);
                  setPreviewOtp(null);
                  setOtpCode('');
                }}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
              />
              {authMode !== 'otp' ? (
                <input
                  key={`ws-auth-password-${authMode}`}
                  name="password"
                  type="password"
                  required
                  minLength={authMode === 'register' ? 6 : 1}
                  autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                  disabled={busy}
                  placeholder={authMode === 'register' ? 'Password (min 6 characters)' : 'Password'}
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                />
              ) : (
                <div className="space-y-2">
                  {!otpAvailable && (
                    <div className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-800">
                      Email OTP is currently unavailable because no external email delivery service is configured. Password authentication works normally.
                    </div>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy || !authEmail.trim() || !otpAvailable}
                      onClick={async () => {
                        setErrorMsg(null);
                        setStatusMsg(null);
                        setBusy(true);
                        try {
                          const r = await dataraApi.requestOtp(authEmail.trim());
                          setPreviewOtp(r.previewCode ?? null);
                          setStatusMsg(r.message || '6-digit OTP issued.');
                        } catch (err) {
                          setErrorMsg(err instanceof Error ? err.message : 'OTP request failed.');
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="px-3 py-2 rounded-md border border-emerald-600/35 bg-white font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      Send OTP
                    </button>
                    <input
                      type="text"
                      required
                      disabled={busy || !otpAvailable}
                      placeholder="6-digit OTP code"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-slate-900 placeholder:text-slate-400 disabled:opacity-50 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                  {previewOtp && (
                    <div className="text-[11px] font-medium text-emerald-700 font-mono-tabular">
                      Preview OTP Code: {previewOtp}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center gap-3 pt-1">
                {authMode === 'login' && (
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 font-semibold rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    Sign In
                  </button>
                )}
                {authMode === 'register' && (
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 font-semibold rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    Create Account
                  </button>
                )}
                {authMode === 'otp' && (
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 font-semibold rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    Verify &amp; Sign In
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
