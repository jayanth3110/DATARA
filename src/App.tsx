import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { motion, MotionConfig } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  Bell,
  BookOpen,
  Calculator,
  CalendarClock,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  FileText,
  GitCompare,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  PanelRightOpen,
  ShieldAlert,
  Sliders,
  Sparkles,
  Target,
  TrendingUp,
  Upload,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { DataraLogo } from './components/DataraLogo';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ProvenanceModal } from './components/ProvenanceModal';
import { DatasetInspectorDrawer } from './components/DatasetInspectorDrawer';
import { DataraChart } from './components/DataraChart';
import { buildPersonalizedGreeting } from './utils/greeting';
import { dataraApi, getAuthToken, registerUnauthorizedHandler, setAuthToken } from './services/apiClient';
import {
  calculateKPI,
  computeAggregation,
  computeForecast,
  evaluateDataQuality,
  formatValue,
  parseNumeric,
  profileDataset,
} from './engine/analyticsEngine';
import type {
  AnomalyRecord,
  Dashboard,
  Dataset,
  KPIDefinition,
  KPIGoal,
  ProvenanceRecord,
  RecommendationRecord,
  WorkspaceBundle,
  WorkspaceRole,
} from './types/datara';
import { MarketingView } from './views/MarketingView';

const DatasetsView = lazy(() =>
  import('./views/DatasetsView').then((m) => ({ default: m.DatasetsView }))
);
const ProfilingQualityView = lazy(() =>
  import('./views/ProfilingQualityView').then((m) => ({ default: m.ProfilingQualityView }))
);
const CleaningView = lazy(() =>
  import('./views/CleaningView').then((m) => ({ default: m.CleaningView }))
);
const KPIEngineView = lazy(() =>
  import('./views/KPIEngineView').then((m) => ({ default: m.KPIEngineView }))
);
const DashboardBuilderView = lazy(() =>
  import('./views/DashboardBuilderView').then((m) => ({ default: m.DashboardBuilderView }))
);
const AIAnalystView = lazy(() =>
  import('./views/AIAnalystView').then((m) => ({ default: m.AIAnalystView }))
);
const AnomaliesRecommendationsView = lazy(() =>
  import('./views/AnomaliesRecommendationsView').then((m) => ({
    default: m.AnomaliesRecommendationsView,
  }))
);
const AdvancedAnalyticsView = lazy(() =>
  import('./views/AdvancedAnalyticsView').then((m) => ({ default: m.AdvancedAnalyticsView }))
);
const StoryReportsView = lazy(() =>
  import('./views/StoryReportsView').then((m) => ({ default: m.StoryReportsView }))
);
const WorkspaceAccountView = lazy(() =>
  import('./views/WorkspaceAccountView').then((m) => ({ default: m.WorkspaceAccountView }))
);
const PlatformAdminView = lazy(() =>
  import('./views/PlatformAdminView').then((m) => ({ default: m.PlatformAdminView }))
);

type AppTab =
  | 'datasets'
  | 'profiling'
  | 'cleaning'
  | 'kpis'
  | 'dashboards'
  | 'ai-analyst'
  | 'anomalies'
  | 'recommendations'
  | 'forecast'
  | 'whatif'
  | 'goals'
  | 'compare'
  | 'story'
  | 'reports'
  | 'scheduled'
  | 'workspace'
  | 'account'
  | 'admin';

interface NavGroup {
  label: string;
  items: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Data Foundation',
    items: [
      { id: 'datasets', label: 'Datasets & Upload', icon: Database },
      { id: 'profiling', label: 'Profiling & Quality', icon: Activity },
      { id: 'cleaning', label: 'Data Cleaning', icon: FileSpreadsheet },
    ],
  },
  {
    label: 'Business Intelligence',
    items: [
      { id: 'kpis', label: 'KPI Engine', icon: Calculator },
      { id: 'dashboards', label: 'Dashboards', icon: LayoutDashboard },
      { id: 'ai-analyst', label: 'AI Data Analyst', icon: MessageSquareText },
    ],
  },
  {
    label: 'Diagnostics & Planning',
    items: [
      { id: 'anomalies', label: 'Anomaly Detection', icon: AlertTriangle },
      { id: 'recommendations', label: 'Recommendations', icon: Sparkles },
      { id: 'forecast', label: 'Forecasting', icon: TrendingUp },
      { id: 'whatif', label: 'What-If Simulator', icon: Sliders },
      { id: 'goals', label: 'KPI Goals', icon: Target },
      { id: 'compare', label: 'Comparisons', icon: GitCompare },
    ],
  },
  {
    label: 'Reporting & Admin',
    items: [
      { id: 'story', label: 'Executive Story', icon: BookOpen },
      { id: 'reports', label: 'PDF & Exports', icon: FileText },
      { id: 'scheduled', label: 'Scheduled Reports', icon: CalendarClock },
      { id: 'workspace', label: 'Workspace & RBAC', icon: Users },
      { id: 'account', label: 'Account & Plan', icon: UserCircle2 },
    ],
  },
];

function SharedDashboardView({ token }: { token: string }) {
  const [data, setData] = useState<{
    dashboard: Dashboard;
    dataset: Dataset | null;
    kpis: KPIDefinition[];
    anomalies: AnomalyRecord[];
    recommendations: RecommendationRecord[];
    goals: KPIGoal[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    dataraApi
      .fetchSharedDashboard(token)
      .then((res) => setData(res))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load shared dashboard.'));
  }, [token]);

  if (error) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] text-slate-900 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-xl border border-slate-200 bg-white p-8 text-center space-y-4 shadow-sm">
          <DataraLogo />
          <p className="text-sm text-red-700">{error}</p>
          <a
            href="/"
            className="inline-block rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Return to Datara
          </a>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] text-slate-900 flex items-center justify-center p-6">
        <p className="text-sm text-slate-600">Loading shared dashboard…</p>
      </div>
    );
  }

  const { dashboard, dataset, kpis, anomalies, recommendations, goals } = data;

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900">
      <header className="border-b border-slate-200 bg-white px-4 sm:px-6 py-4">
        <div className="mx-auto max-w-7xl flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <DataraLogo />
            <span className="text-xs font-medium text-emerald-700">Read-Only Shared View</span>
          </div>
          <a
            href="/"
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-50"
          >
            Open Datara
          </a>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 sm:px-6 py-8 space-y-6">
        <div>
          <h1 className="font-serif-display text-2xl font-medium text-slate-900">{dashboard.name}</h1>
          <p className="mt-1 text-sm text-slate-600">{dashboard.description}</p>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {dashboard.widgets
            .filter((w) => w.visible)
            .map((w) => {
              const spanClass =
                w.colSpan === 4
                  ? 'md:col-span-2 xl:col-span-4'
                  : w.colSpan === 3
                    ? 'md:col-span-2 xl:col-span-3'
                    : w.colSpan === 2
                      ? 'md:col-span-2'
                      : '';

              if (w.type === 'kpi') {
                const kpiDef = kpis.find((k) => k.id === w.kpiId);
                let displayValue = '—';
                if (dataset && kpiDef) {
                  displayValue = calculateKPI(dataset, kpiDef).formattedValue;
                } else if (dataset) {
                  const metricCol = w.metricColumn ?? dataset.columns[0]?.name;
                  if (metricCol) {
                    const agg = computeAggregation(dataset, {
                      metricColumn: metricCol,
                      aggregation: w.aggregation ?? 'sum',
                      filters: w.filters ?? [],
                    });
                    displayValue = formatValue(agg.value, w.format ?? 'compact');
                  }
                }
                return (
                  <div
                    key={w.id}
                    className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]`}
                  >
                    <p className="text-xs text-slate-500">{w.title}</p>
                    <p className="mt-2 font-mono-tabular text-2xl font-semibold text-slate-900">
                      {displayValue}
                    </p>
                  </div>
                );
              }

              if (w.type === 'quality') {
                if (!dataset) {
                  return (
                    <div key={w.id} className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5`}>
                      <p className="text-sm font-medium text-slate-900">{w.title}</p>
                      <p className="mt-2 text-xs text-slate-500">Linked dataset unavailable.</p>
                    </div>
                  );
                }
                const prof = profileDataset(dataset);
                const qual = evaluateDataQuality(dataset, prof);
                return (
                  <div
                    key={w.id}
                    className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]`}
                  >
                    <p className="text-xs text-slate-500">{w.title}</p>
                    <p className="mt-2 font-mono-tabular text-2xl font-semibold text-emerald-700">
                      {qual.overallScore.toFixed(1)}%
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Completeness {qual.dimensions[0]?.score ?? 0}% · {qual.issues.length} findings
                    </p>
                  </div>
                );
              }

              if (w.type === 'forecast') {
                if (!dataset) {
                  return (
                    <div key={w.id} className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5`}>
                      <p className="text-sm font-medium text-slate-900">{w.title}</p>
                      <p className="mt-2 text-xs text-slate-500">Linked dataset unavailable.</p>
                    </div>
                  );
                }
                const dateCol = w.dimensionColumn ?? dataset.columns.find((c) => c.type === 'date')?.name ?? '';
                const metricCol = w.metricColumn ?? dataset.columns.find((c) => c.type === 'number')?.name ?? '';
                let points = null;
                let fcErr = '';
                try {
                  points = computeForecast(dataset, dateCol, metricCol, 6).points;
                } catch (err) {
                  fcErr = err instanceof Error ? err.message : 'Unable to compute forecast.';
                }
                return (
                  <div
                    key={w.id}
                    className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]`}
                  >
                    <p className="text-sm font-medium text-slate-900 mb-3">{w.title}</p>
                    {points ? (
                      <DataraChart type="forecast" forecastPoints={points} format={w.format ?? 'compact'} height={220} />
                    ) : (
                      <p className="text-xs text-amber-700">{fcErr}</p>
                    )}
                  </div>
                );
              }

              if (w.type === 'scatter') {
                if (!dataset) {
                  return (
                    <div key={w.id} className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5`}>
                      <p className="text-sm font-medium text-slate-900">{w.title}</p>
                      <p className="mt-2 text-xs text-slate-500">Linked dataset unavailable.</p>
                    </div>
                  );
                }
                const xCol = w.dimensionColumn ?? dataset.columns.find((c) => c.type === 'number')?.name ?? '';
                const yCol = w.metricColumn ?? dataset.columns.filter((c) => c.type === 'number')[1]?.name ?? xCol;
                const points = dataset.rows
                  .slice(0, 120)
                  .map((r) => ({ x: parseNumeric(r[xCol]), y: parseNumeric(r[yCol]) }))
                  .filter((p): p is { x: number; y: number } => p.x !== null && p.y !== null)
                  .map((p) => ({ label: String(p.x), value: p.y }));
                return (
                  <div
                    key={w.id}
                    className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]`}
                  >
                    <p className="text-sm font-medium text-slate-900 mb-3">{w.title}</p>
                    <DataraChart type="scatter" data={points} format={w.format ?? 'compact'} height={220} />
                  </div>
                );
              }

              if (w.type === 'table') {
                if (!dataset) {
                  return (
                    <div key={w.id} className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5`}>
                      <p className="text-sm font-medium text-slate-900">{w.title}</p>
                      <p className="mt-2 text-xs text-slate-500">Linked dataset unavailable.</p>
                    </div>
                  );
                }
                const metricCol = w.metricColumn ?? dataset.columns.find((c) => c.type === 'number')?.name ?? dataset.columns[0]?.name;
                const dimCol = w.dimensionColumn ?? dataset.columns.find((c) => c.type === 'string')?.name ?? dataset.columns[0]?.name;
                const agg = computeAggregation(dataset, {
                  metricColumn: metricCol,
                  aggregation: w.aggregation ?? 'sum',
                  dimensionColumn: dimCol,
                  filters: w.filters ?? [],
                  sortOrder: w.sortOrder ?? 'desc',
                  limit: w.limit ?? 14,
                });
                return (
                  <div
                    key={w.id}
                    className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]`}
                  >
                    <p className="text-sm font-medium text-slate-900 mb-3">{w.title}</p>
                    <div className="max-h-52 overflow-auto">
                      <table className="w-full text-xs">
                        <tbody className="divide-y divide-slate-100">
                          {agg.breakdown.map((p) => (
                            <tr key={p.label}>
                              <td className="py-1.5 text-slate-600">{p.label}</td>
                              <td className="py-1.5 text-right font-mono-tabular font-medium text-slate-900">
                                {formatValue(p.value, w.format ?? 'compact')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              }

              if ((w.type === 'bar' || w.type === 'line' || w.type === 'area' || w.type === 'pie')) {
                if (!dataset) {
                  return (
                    <div key={w.id} className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5`}>
                      <p className="text-sm font-medium text-slate-900">{w.title}</p>
                      <p className="mt-2 text-xs text-slate-500">Linked dataset unavailable.</p>
                    </div>
                  );
                }
                const metricCol = w.metricColumn ?? dataset.columns.find((c) => c.type === 'number')?.name ?? dataset.columns[0]?.name;
                const dimCol =
                  w.dimensionColumn ??
                  dataset.columns.find((c) => (w.type === 'line' || w.type === 'area' ? c.type === 'date' : c.type === 'string'))?.name ??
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
                  <div
                    key={w.id}
                    className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]`}
                  >
                    <p className="text-sm font-medium text-slate-900 mb-3">{w.title}</p>
                    <DataraChart
                      type={w.type}
                      data={agg.breakdown.map((p) => ({ label: p.label, value: p.value }))}
                      format={w.format ?? 'number'}
                      height={220}
                    />
                  </div>
                );
              }

              if (w.type === 'anomaly') {
                const dsAnoms = dataset ? anomalies.filter((a) => a.datasetId === dataset.id) : anomalies;
                return (
                  <div key={w.id} className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]`}>
                    <p className="text-sm font-medium text-slate-900 mb-3">{w.title}</p>
                    <div className="space-y-2 text-xs">
                      {dsAnoms.length === 0 ? (
                        <p className="text-slate-500">No anomalies detected.</p>
                      ) : (
                        dsAnoms.slice(0, 3).map((a) => (
                          <div key={a.id} className="flex justify-between gap-2 border-b border-slate-100 pb-1.5">
                            <span className="text-slate-800 truncate">{a.title}</span>
                            <span className="font-mono-tabular font-medium text-amber-700 shrink-0">{a.zScore}σ</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              }

              if (w.type === 'recommendation') {
                const dsRecs = dataset ? recommendations.filter((r) => r.datasetId === dataset.id) : recommendations;
                return (
                  <div key={w.id} className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]`}>
                    <p className="text-sm font-medium text-slate-900 mb-3">{w.title}</p>
                    <div className="space-y-2 text-xs">
                      {dsRecs.length === 0 ? (
                        <p className="text-slate-500">No active recommendations.</p>
                      ) : (
                        dsRecs.slice(0, 3).map((r) => (
                          <div key={r.id} className="border-b border-slate-100 pb-1.5">
                            <div className="text-slate-800 font-medium truncate">{r.title}</div>
                            <div className="text-slate-500">{r.priority} · {r.status}</div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              }

              if (w.type === 'goal') {
                const dsGoals = dataset ? goals.filter((g) => g.datasetId === dataset.id) : goals;
                return (
                  <div key={w.id} className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]`}>
                    <p className="text-sm font-medium text-slate-900 mb-3">{w.title}</p>
                    <div className="space-y-2.5 text-xs">
                      {dsGoals.length === 0 ? (
                        <p className="text-slate-500">No KPI goals configured.</p>
                      ) : (
                        dsGoals.slice(0, 3).map((g) => (
                          <div key={g.id} className="space-y-1">
                            <div className="flex justify-between">
                              <span className="text-slate-800 truncate">{g.name}</span>
                              <span className="font-mono-tabular font-medium text-emerald-700">{g.achievementPct}%</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                              <div className="h-full bg-emerald-600" style={{ width: `${Math.min(100, g.achievementPct)}%` }} />
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={w.id}
                  className={`${spanClass} rounded-xl border border-slate-200 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]`}
                >
                  <p className="text-sm font-medium text-slate-900">{w.title}</p>
                  <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                    {w.narrativeContent || w.subtitle || 'Verified analytical commentary.'}
                  </p>
                </div>
              );
            })}
        </div>
      </main>
    </div>
  );
}

export function App() {
  const shareToken = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const queryToken = params.get('share') ?? params.get('shared');
    if (queryToken) return queryToken;
    const match = window.location.pathname.match(/^\/share\/([^/]+)$/);
    return match?.[1] ?? null;
  }, []);

  const [bundle, setBundle] = useState<WorkspaceBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [showMarketing, setShowMarketing] = useState(true);
  const [marketingAuthTab, setMarketingAuthTab] = useState<'register' | 'login' | 'otp'>('register');
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    const hash = window.location.hash.replace(/^#/, '');
    const allTabs = [...NAV_GROUPS.flatMap((g) => g.items.map((i) => i.id)), 'admin'];
    if (allTabs.includes(hash as AppTab)) return hash as AppTab;
    return 'dashboards';
  });
  const [activeDatasetId, setActiveDatasetId] = useState<string>('');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [schemaDrawerOpen, setSchemaDrawerOpen] = useState(false);
  const [provenanceRecord, setProvenanceRecord] = useState<ProvenanceRecord | null>(null);
  const authOverrideRef = useRef(false);
  const currentUserIdRef = useRef<string | null>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (shareToken || showMarketing) return;
    const nextHash = `#${activeTab}`;
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, '', nextHash);
    }
  }, [activeTab, shareToken, showMarketing]);

  const clearClientWorkspaceState = (notice: string | null = null, nextAuthTab: 'register' | 'login' = 'login') => {
    setAuthToken(null);
    authOverrideRef.current = false;
    currentUserIdRef.current = null;
    setBundle(null);
    setActiveDatasetId('');
    setWorkspaceError(null);
    setErrorMsg(null);
    setProvenanceRecord(null);
    setSchemaDrawerOpen(false);
    setNotificationsOpen(false);
    setMobileNavOpen(false);
    setActiveTab('dashboards');
    setAuthNotice(notice);
    setMarketingAuthTab(nextAuthTab);
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    setShowMarketing(true);
  };

  const applyBundle = (next: WorkspaceBundle) => {
    const userChanged = currentUserIdRef.current !== null && currentUserIdRef.current !== next.user.id;
    currentUserIdRef.current = next.user.id;
    setBundle(next);
    setAuthNotice(null);
    if (userChanged) {
      setWorkspaceError(null);
      setErrorMsg(null);
      setProvenanceRecord(null);
      setSchemaDrawerOpen(false);
      setNotificationsOpen(false);
      setMobileNavOpen(false);
      setActiveTab(next.user.isPlatformOwner ? activeTab : activeTab === 'admin' ? 'dashboards' : activeTab);
      setActiveDatasetId(next.datasets[0]?.id ?? '');
      return;
    }
    if (!next.user.isPlatformOwner) {
      setActiveTab((prev) => (prev === 'admin' ? 'dashboards' : prev));
    }
    setActiveDatasetId((prev) => {
      if (prev && next.datasets.some((d) => d.id === prev)) {
        return prev;
      }
      return next.datasets[0]?.id ?? '';
    });
  };

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      clearClientWorkspaceState('Your session expired or was signed out. Please sign in again.', 'login');
    });
    return () => {
      registerUnauthorizedHandler(null);
    };
  }, []);

  useEffect(() => {
    if (shareToken) return;
    let active = true;
    dataraApi
      .bootstrap()
      .then((res) => {
        if (!active || authOverrideRef.current) return;
        applyBundle(res);
        setShowMarketing(false);
      })
      .catch(() => {
        // No active authenticated session yet; user remains on MarketingView cleanly
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [shareToken]);

  useEffect(() => {
    if (!notificationsOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (notificationsRef.current && !notificationsRef.current.contains(e.target as Node)) {
        setNotificationsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotificationsOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [notificationsOpen]);

  const navGroups = useMemo<NavGroup[]>(() => {
    if (!bundle?.user?.isPlatformOwner) return NAV_GROUPS;
    return [
      ...NAV_GROUPS,
      {
        label: 'Platform Governance',
        items: [{ id: 'admin', label: 'Owner Admin Console', icon: ShieldAlert }],
      },
    ];
  }, [bundle?.user?.isPlatformOwner]);

  const personalizedGreeting = useMemo(
    () =>
      bundle?.user
        ? buildPersonalizedGreeting(bundle.user)
        : buildPersonalizedGreeting({ name: 'there', timezone: 'Asia/Kolkata', isFirstLogin: false }),
    [bundle?.user]
  );

  const handleEnterWorkspace = async (
    authenticatedBundle?: WorkspaceBundle,
    selectedPlan?: 'Free' | 'Pro' | 'Business'
  ) => {
    setErrorMsg(null);
    setWorkspaceError(null);
    if (authenticatedBundle) {
      authOverrideRef.current = true;
      applyBundle(authenticatedBundle);
      setShowMarketing(false);
      return;
    }
    if (bundle) {
      if (selectedPlan) {
        const ws = bundle.workspaces.find((w) => w.id === bundle.activeWorkspaceId) ?? bundle.workspaces[0];
        const member = ws?.members.find((m) => m.userId === bundle.user.id);
        const canManagePlan = member?.role === 'OWNER' || member?.role === 'ADMIN';
        if (ws && canManagePlan && ws.plan !== selectedPlan) {
          try {
            const updated = await dataraApi.updateWorkspace(ws.id, { plan: selectedPlan });
            applyBundle(updated);
          } catch (err) {
            setWorkspaceError(err instanceof Error ? err.message : 'Unable to switch workspace plan.');
          }
        }
      }
      setShowMarketing(false);
      return;
    }
    setLoading(true);
    setShowMarketing(false);
    try {
      const demoBundle = await dataraApi.enterDemo(selectedPlan);
      authOverrideRef.current = true;
      applyBundle(demoBundle);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to enter Datara workspace.');
    } finally {
      setLoading(false);
    }
  };

  const handleBundleUpdate = (next: WorkspaceBundle) => {
    authOverrideRef.current = true;
    applyBundle(next);
  };

  const handleLogout = async () => {
    try {
      await dataraApi.logout();
    } catch {
      // clear local state even if network fails
    }
    clearClientWorkspaceState(null, 'login');
  };

  const hasWorkspaceRouteHint = useMemo(() => {
    if (getAuthToken()) return true;
    const hash = window.location.hash.replace(/^#/, '');
    return [...NAV_GROUPS.flatMap((g) => g.items.map((i) => i.id)), 'admin'].includes(hash as AppTab);
  }, []);

  if (shareToken) {
    return <SharedDashboardView token={shareToken} />;
  }

  if (loading && !bundle && (!showMarketing || hasWorkspaceRouteHint)) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] text-slate-900 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <DataraLogo />
          <p className="text-xs text-slate-600">Connecting to Datara Deterministic Engine…</p>
        </div>
      </div>
    );
  }

  if (showMarketing) {
    return (
      <MarketingView
        initialAuthTab={marketingAuthTab}
        authNotice={authNotice}
        onEnterWorkspace={handleEnterWorkspace}
      />
    );
  }

  if (!bundle) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] text-slate-900 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-xl border border-slate-200 bg-white p-8 text-center space-y-4 shadow-sm">
          <DataraLogo />
          <p className="text-sm text-red-700">{errorMsg ?? 'Your workspace session could not be restored.'}</p>
          <div className="flex justify-center gap-3">
            <button
              type="button"
              onClick={() => clearClientWorkspaceState(null, 'login')}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={async () => {
                setLoading(true);
                setErrorMsg(null);
                try {
                  const res = await dataraApi.bootstrap();
                  applyBundle(res);
                } catch (err) {
                  setErrorMsg(err instanceof Error ? err.message : 'No active session found.');
                } finally {
                  setLoading(false);
                }
              }}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Retry Session Check
            </button>
          </div>
        </div>
      </div>
    );
  }

  const activeWorkspace =
    bundle.workspaces.find((w) => w.id === bundle.activeWorkspaceId) ?? bundle.workspaces[0];
  const currentMember = activeWorkspace?.members.find((m) => m.userId === bundle.user.id);
  const userRole: WorkspaceRole = currentMember?.role ?? 'VIEWER';
  const activeDataset =
    bundle.datasets.find((d) => d.id === activeDatasetId) ?? bundle.datasets[0] ?? null;

  const syncWorkspaceEntities = async (payload: Partial<WorkspaceBundle>) => {
    setWorkspaceError(null);
    try {
      const updated = await dataraApi.syncWorkspace(bundle.activeWorkspaceId, {...payload, syncVersions:bundle.syncVersions});
      applyBundle(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save workspace changes.';
      setWorkspaceError(msg);
      throw err;
    }
  };

  const unreadCount = bundle.notifications.filter((n) => !n.read).length;
  const validTabIds = navGroups.flatMap((g) => g.items.map((i) => i.id));

  const markAllNotificationsRead = async () => {
    try {
      await syncWorkspaceEntities({
        notifications: bundle.notifications.map((n) => ({ ...n, read: true })),
      });
    } catch {
      // workspaceError surfaced globally
    }
  };

  const handleOpenNotification = async (notifId: string, targetView?: string) => {
    setNotificationsOpen(false);
    if (targetView && validTabIds.includes(targetView as AppTab)) {
      setActiveTab(targetView as AppTab);
    }
    const target = bundle.notifications.find((n) => n.id === notifId);
    if (target && !target.read) {
      try {
        await syncWorkspaceEntities({
          notifications: bundle.notifications.map((n) => (n.id === notifId ? { ...n, read: true } : n)),
        });
      } catch {
        // workspaceError surfaced globally
      }
    }
  };

  const currentNavItem = navGroups.flatMap((g) => g.items).find((i) => i.id === activeTab);

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-white text-slate-900 flex flex-col lg:flex-row">
        {/* Studio Left Rail */}
        <aside
          className={`fixed inset-y-0 left-0 z-40 w-56 shrink-0 border-r border-slate-200 bg-[#F8FAFC] flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
            mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="h-12 px-4 border-b border-slate-200 flex items-center justify-between bg-[#F8FAFC]">
            <button
              type="button"
              onClick={() => setActiveTab('dashboards')}
              className="text-left cursor-pointer"
              aria-label="Datara Dashboard Home"
            >
              <DataraLogo compact />
            </button>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="lg:hidden p-1.5 rounded-md text-slate-500 hover:text-slate-900"
              aria-label="Close navigation"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5">
            {navGroups.map((group) => (
              <div key={group.label}>
                <p className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {group.label}
                </p>
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(item.id);
                          setMobileNavOpen(false);
                        }}
                        className={`relative w-full flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'text-slate-900'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="sidebar-active-pill"
                            transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                            className="absolute inset-0 rounded-md bg-white border border-slate-200 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                          />
                        )}
                        <Icon
                          className={`relative w-3.5 h-3.5 shrink-0 ${
                            active ? 'text-emerald-600' : 'text-slate-500'
                          }`}
                        />
                        <span className="relative truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="p-2.5 border-t border-slate-200 space-y-2 bg-[#F8FAFC]">
            <button
              type="button"
              onClick={() => {
                setShowMarketing(true);
                setMobileNavOpen(false);
              }}
              className="w-full flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 hover:border-slate-300 transition-colors cursor-pointer"
            >
              <Home className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="truncate">Product Home &amp; Pricing</span>
            </button>
            <div className="px-1.5 py-0.5 text-[11px] text-slate-500 flex items-center justify-between gap-2">
              <span className="truncate font-medium text-slate-700">{bundle.user.name}</span>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono-tabular text-[10px] font-semibold text-emerald-700">
                  {userRole}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Sign out"
                  aria-label="Sign out"
                  className="text-slate-400 hover:text-red-600 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </aside>

        {mobileNavOpen && (
          <div
            className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
            onClick={() => setMobileNavOpen(false)}
          />
        )}

        {/* Full-Bleed Analytical Studio Canvas */}
        <div className="flex-1 min-w-0 flex flex-col bg-white">
          <header className="sticky top-0 z-20 h-12 border-b border-slate-200 bg-white/95 backdrop-blur-sm px-4 sm:px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                className="lg:hidden p-1.5 rounded-md border border-slate-200 text-slate-600 hover:text-slate-900"
                aria-label="Open navigation"
              >
                <Menu className="w-4 h-4" />
              </button>
              <nav aria-label="Workspace breadcrumb" className="flex items-center gap-2 text-xs min-w-0">
                <span className="hidden sm:inline truncate text-slate-500 font-medium">
                  {activeWorkspace?.name ?? 'Workspace'}
                </span>
                <span className="hidden sm:inline text-slate-300">/</span>
                <h1 className="font-semibold text-slate-900 truncate">
                  {currentNavItem?.label ?? 'Datara Workspace'}
                </h1>
              </nav>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {bundle.datasets.length > 0 && (
                <select
                  aria-label="Active dataset"
                  value={activeDataset?.id ?? ''}
                  onChange={(e) => setActiveDatasetId(e.target.value)}
                  className="max-w-[135px] sm:max-w-[220px] rounded-md border border-slate-200 bg-[#F8FAFC] px-2 sm:px-2.5 py-1 text-xs text-slate-800 focus:border-emerald-600 focus:bg-white focus:outline-none"
                >
                  {bundle.datasets.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.rows.length.toLocaleString()})
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => setSchemaDrawerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-emerald-600 hover:text-emerald-700 transition-colors whitespace-nowrap cursor-pointer"
                title="Inspect active dataset schema"
              >
                <PanelRightOpen className="w-3.5 h-3.5 text-slate-500" />
                <span className="hidden md:inline">Schema</span>
                {activeDataset && (
                  <span className="font-mono-tabular text-[11px] text-slate-400">
                    {activeDataset.columns.length}c
                  </span>
                )}
              </button>

              <div className="relative" ref={notificationsRef}>
                <button
                  type="button"
                  onClick={() => setNotificationsOpen((v) => !v)}
                  className="relative rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-50 cursor-pointer"
                  aria-label="Notifications"
                >
                  <Bell className="w-3.5 h-3.5" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-emerald-600 px-1 text-[9px] font-bold text-white">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {notificationsOpen && (
                  <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-slate-200 bg-white p-4 shadow-xl z-50 space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                      <span className="text-xs font-semibold text-slate-900">Notifications</span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={markAllNotificationsRead}
                          className="text-[11px] text-emerald-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                      {bundle.notifications.length === 0 ? (
                        <p className="py-2 text-xs text-slate-500">No notifications yet.</p>
                      ) : (
                        bundle.notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => handleOpenNotification(n.id, n.targetView)}
                            className="w-full text-left py-2.5 text-xs hover:bg-slate-50 rounded px-1.5 -mx-1.5 transition-colors cursor-pointer"
                          >
                            <div className={`flex items-center justify-between gap-2 font-medium ${n.read ? 'text-slate-600' : 'text-slate-900'}`}>
                              <span className="truncate">{n.title}</span>
                              {!n.read && <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 shrink-0" />}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-500">{n.message}</div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </header>

          <main className="flex-1 bg-white px-4 sm:px-6 lg:px-8 py-5 w-full">
            {activeTab !== 'admin' && (
              <div
                className={`mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border px-4 py-3.5 ${
                  personalizedGreeting.isDemoAccount
                    ? 'border-amber-200 bg-amber-50/70'
                    : 'border-slate-200 bg-[#F8FAFC]'
                }`}
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold text-slate-900">
                      {personalizedGreeting.headline}
                    </h2>
                    {personalizedGreeting.isDemoAccount ? (
                      <span className="rounded bg-amber-100 border border-amber-300 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-800">
                        Sample Demo Data
                      </span>
                    ) : (
                      <span className="text-[11px] font-mono-tabular text-slate-500">
                        {personalizedGreeting.timezone}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600">{personalizedGreeting.subtitle}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {!personalizedGreeting.isDemoAccount && bundle.datasets.length === 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('datasets')}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload First Dataset
                    </button>
                  )}
                  {bundle.user.isPlatformOwner && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('admin')}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-emerald-600 hover:text-emerald-700 cursor-pointer"
                    >
                      <ShieldAlert className="w-3.5 h-3.5 text-emerald-600" />
                      Owner Console
                    </button>
                  )}
                </div>
              </div>
            )}
            {workspaceError && (
              <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
                <span className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{workspaceError}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setWorkspaceError(null)}
                  className="rounded p-1 text-red-500 hover:bg-red-100 hover:text-red-800 cursor-pointer"
                  aria-label="Dismiss error"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <ErrorBoundary
              key={`${bundle.user.id}:${bundle.activeWorkspaceId}`}
              scope="view"
              onResetHome={() => setActiveTab('dashboards')}
            >
            <Suspense
              fallback={
                <div className="py-12 text-center text-xs text-slate-500">Loading workspace view…</div>
              }
            >
              <motion.div
                key={`${bundle.user.id}:${bundle.activeWorkspaceId}:${activeTab}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                {activeTab === 'datasets' && (
                  <DatasetsView
                    datasets={bundle.datasets}
                    activeDatasetId={activeDataset?.id ?? ''}
                    userRole={userRole}
                    userId={bundle.user.id}
                    userName={bundle.user.name}
                    workspaceId={bundle.activeWorkspaceId}
                    sharedDashboardCount={bundle.dashboards.filter((d) => Boolean(d.shareToken && d.isPublicReadOnly)).length}
                    onNavigateTab={(tab) => setActiveTab(tab)}
                    onSelectDataset={(id) => setActiveDatasetId(id)}
                    onCreateDataset={async (ds) => {
                      const next = await dataraApi.createDataset(ds);
                      applyBundle(next);
                      setActiveDatasetId(ds.id);
                    }}
                    onUpdateDataset={async (ds) => {
                      const next = await dataraApi.updateDataset(ds);
                      applyBundle(next);
                    }}
                    onDeleteDataset={async (id) => {
                      const next = await dataraApi.deleteDataset(id);
                      applyBundle(next);
                    }}
                  />
                )}

                {activeTab === 'profiling' && (
                  <ProfilingQualityView
                    dataset={activeDataset}
                    onNavigateToCleaning={() => setActiveTab('cleaning')}
                    onInspectProvenance={setProvenanceRecord}
                  />
                )}

                {activeTab === 'cleaning' && (
                  <CleaningView
                    dataset={activeDataset}
                    userRole={userRole}
                    userName={bundle.user.name}
                    onUpdateDataset={async (ds) => {
                      const next = await dataraApi.updateDataset(ds);
                      applyBundle(next);
                    }}
                  />
                )}

                {activeTab === 'kpis' && (
                  <KPIEngineView
                    datasets={bundle.datasets}
                    activeDatasetId={activeDataset?.id ?? ''}
                    kpis={bundle.kpis}
                    goals={bundle.goals}
                    workspaceId={bundle.activeWorkspaceId}
                    userRole={userRole}
                    onSaveKPIs={async (next) => syncWorkspaceEntities({ kpis: next })}
                    onInspectProvenance={setProvenanceRecord}
                  />
                )}

                {activeTab === 'dashboards' && (
                  <DashboardBuilderView
                    dashboards={bundle.dashboards}
                    datasets={bundle.datasets}
                    activeDatasetId={activeDataset?.id ?? ''}
                    kpis={bundle.kpis}
                    anomalies={bundle.anomalies}
                    recommendations={bundle.recommendations}
                    goals={bundle.goals}
                    workspaceId={bundle.activeWorkspaceId}
                    userRole={userRole}
                    userName={bundle.user.name}
                    onSaveDashboards={async (next) => syncWorkspaceEntities({ dashboards: next })}
                    onInspectProvenance={setProvenanceRecord}
                    onNavigateToDatasets={() => setActiveTab('datasets')}
                  />
                )}

                {activeTab === 'ai-analyst' && (
                  <AIAnalystView
                    workspaceId={bundle.activeWorkspaceId}
                    datasets={bundle.datasets}
                    activeDatasetId={activeDataset?.id ?? ''}
                    onSelectDataset={(id) => setActiveDatasetId(id)}
                    onInspectProvenance={setProvenanceRecord}
                    onAiUsageIncrement={() =>
                      setBundle((prev) =>
                        prev
                          ? {
                              ...prev,
                              usage: { ...prev.usage, aiRequestsCount: prev.usage.aiRequestsCount + 1 },
                            }
                          : prev
                      )
                    }
                  />
                )}

                {(activeTab === 'anomalies' || activeTab === 'recommendations') && (
                  <AnomaliesRecommendationsView
                    key={activeTab}
                    initialTab={activeTab}
                    workspaceId={bundle.activeWorkspaceId}
                    dataset={activeDataset}
                    anomalies={bundle.anomalies}
                    recommendations={bundle.recommendations}
                    kpis={bundle.kpis}
                    goals={bundle.goals}
                    userRole={userRole}
                    onSaveAnomalies={async (next) => syncWorkspaceEntities({ anomalies: next })}
                    onSaveRecommendations={async (next) => syncWorkspaceEntities({ recommendations: next })}
                    onInspectProvenance={setProvenanceRecord}
                    onAiUsageIncrement={() =>
                      setBundle((prev) =>
                        prev
                          ? {
                              ...prev,
                              usage: { ...prev.usage, aiRequestsCount: prev.usage.aiRequestsCount + 1 },
                            }
                          : prev
                      )
                    }
                  />
                )}

                {(activeTab === 'forecast' ||
                  activeTab === 'whatif' ||
                  activeTab === 'goals' ||
                  activeTab === 'compare') && (
                  <AdvancedAnalyticsView
                    key={activeTab}
                    initialTab={activeTab}
                    workspaceId={bundle.activeWorkspaceId}
                    datasets={bundle.datasets}
                    activeDatasetId={activeDataset?.id ?? ''}
                    kpis={bundle.kpis}
                    scenarios={bundle.scenarios}
                    goals={bundle.goals}
                    userRole={userRole}
                    onSaveKPIs={async (next) => syncWorkspaceEntities({ kpis: next })}
                    onSaveScenarios={async (next) => syncWorkspaceEntities({ scenarios: next })}
                    onSaveGoals={async (next) => syncWorkspaceEntities({ goals: next })}
                    onInspectProvenance={setProvenanceRecord}
                  />
                )}

                {(activeTab === 'story' || activeTab === 'reports' || activeTab === 'scheduled') && (
                  <StoryReportsView
                    key={activeTab}
                    initialTab={activeTab}
                    workspaceId={bundle.activeWorkspaceId}
                    dataset={activeDataset}
                    dashboards={bundle.dashboards}
                    kpis={bundle.kpis}
                    anomalies={bundle.anomalies}
                    recommendations={bundle.recommendations}
                    goals={bundle.goals}
                    stories={bundle.stories}
                    reports={bundle.reports}
                    scheduledReports={bundle.scheduledReports}
                    userName={bundle.user.name}
                    userRole={userRole}
                    onSaveStories={async (next) => syncWorkspaceEntities({ stories: next })}
                    onSaveReports={async (next) => syncWorkspaceEntities({ reports: next })}
                    onSaveScheduled={async (next) => syncWorkspaceEntities({ scheduledReports: next })}
                    onBundleSync={applyBundle}
                    onInspectProvenance={setProvenanceRecord}
                  />
                )}

                {(activeTab === 'workspace' || activeTab === 'account') && (
                  <WorkspaceAccountView
                    key={activeTab}
                    initialTab={activeTab}
                    bundle={bundle}
                    onBundleUpdate={handleBundleUpdate}
                  />
                )}

                {activeTab === 'admin' && bundle.user.isPlatformOwner && (
                  <PlatformAdminView
                    currentUserId={bundle.user.id}
                    onRefreshWorkspace={async () => {
                      const refreshed = await dataraApi.bootstrap();
                      applyBundle(refreshed);
                    }}
                  />
                )}
              </motion.div>
            </Suspense>
            </ErrorBoundary>
          </main>
        </div>

        <DatasetInspectorDrawer
          open={schemaDrawerOpen}
          dataset={activeDataset}
          onClose={() => setSchemaDrawerOpen(false)}
          onNavigate={(tab) => setActiveTab(tab)}
        />

        <ProvenanceModal provenance={provenanceRecord} onClose={() => setProvenanceRecord(null)} />
      </div>
    </MotionConfig>
  );
}

export default App;
