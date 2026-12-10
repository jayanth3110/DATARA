import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Save,
  History,
  Share2,
  Trash2,
  Copy,
  ArrowUp,
  ArrowDown,
  Settings,
  RotateCcw,
  Eye,
  X,
  Check,
  AlertCircle,
  Upload,
  Database,
  LayoutDashboard,
} from 'lucide-react';
import type {
  AggregationType,
  AnomalyRecord,
  Dashboard,
  DashboardWidget,
  Dataset,
  KPIDefinition,
  KPIGoal,
  ProvenanceRecord,
  RecommendationRecord,
  ValueFormat,
  WidgetType,
  WorkspaceRole,
} from '../types/datara';
import {
  buildProvenance,
  calculateKPI,
  computeAggregation,
  computeForecast,
  evaluateDataQuality,
  formatValue,
  makeId,
  parseNumeric,
  profileDataset,
} from '../engine/analyticsEngine';
import { DataraChart } from '../components/DataraChart';
import { ChartContainer } from '../components/ChartContainer';
import { DashboardLayout } from '../components/DashboardLayout';
import { KpiTile } from '../components/KpiTile';

interface DashboardBuilderViewProps {
  dashboards: Dashboard[];
  datasets: Dataset[];
  activeDatasetId: string;
  kpis: KPIDefinition[];
  anomalies: AnomalyRecord[];
  recommendations: RecommendationRecord[];
  goals: KPIGoal[];
  workspaceId: string;
  userRole: WorkspaceRole;
  userName: string;
  onSaveDashboards: (next: Dashboard[]) => Promise<void>;
  onInspectProvenance: (prov: ProvenanceRecord) => void;
  onNavigateToDatasets?: () => void;
}

function generateClientShareToken(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `shr_${Date.now().toString(36)}`;
}

export const DashboardBuilderView: React.FC<DashboardBuilderViewProps> = ({
  dashboards,
  datasets,
  activeDatasetId,
  kpis,
  anomalies,
  recommendations,
  goals,
  workspaceId,
  userRole,
  userName,
  onSaveDashboards,
  onInspectProvenance,
  onNavigateToDatasets,
}) => {
  const canEdit = userRole !== 'VIEWER';
  const [selectedDashId, setSelectedDashId] = useState<string>(dashboards[0]?.id ?? '');
  const [draftDash, setDraftDash] = useState<Dashboard | null>(null);
  const [previewMode, setPreviewMode] = useState(false);
  const [editingWidgetId, setEditingWidgetId] = useState<string | null>(null);
  const [showAddWidget, setShowAddWidget] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showNewDashModal, setShowNewDashModal] = useState(false);
  const [newDashName, setNewDashName] = useState('');
  const [versionNote, setVersionNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [dragWidgetId, setDragWidgetId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);

  const [wType, setWType] = useState<WidgetType>('bar');
  const [wTitle, setWTitle] = useState('');
  const [wMetric, setWMetric] = useState('');
  const [wDim, setWDim] = useState('');
  const [wAgg, setWAgg] = useState<AggregationType>('sum');
  const [wFormat, setWFormat] = useState<ValueFormat>('compact');
  const [wColSpan, setWColSpan] = useState<1 | 2 | 3 | 4>(2);
  const [wNarrative, setWNarrative] = useState('');

  useEffect(() => {
    setSelectedDashId(dashboards[0]?.id ?? '');
    setDraftDash(null);
    setEditingWidgetId(null);
    setShowAddWidget(false);
    setWMetric('');
    setWDim('');
    setActionError(null);
  }, [workspaceId]);

  useEffect(() => {
    if (selectedDashId && dashboards.some((d) => d.id === selectedDashId)) return;
    setSelectedDashId(dashboards[0]?.id ?? '');
    setDraftDash(null);
    setEditingWidgetId(null);
  }, [dashboards, selectedDashId]);

  const storedDash = dashboards.find((d) => d.id === selectedDashId) ?? dashboards[0] ?? null;
  const activeDash = draftDash && draftDash.id === storedDash?.id ? draftDash : storedDash;
  const hasUnsavedChanges = Boolean(draftDash && storedDash && draftDash.id === storedDash.id);

  useEffect(() => {
    if (!editingWidgetId && !showAddWidget && !showVersions && !showShareModal && !showNewDashModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEditingWidgetId(null);
        setShowAddWidget(false);
        setShowVersions(false);
        setShowShareModal(false);
        setShowNewDashModal(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [editingWidgetId, showAddWidget, showVersions, showShareModal, showNewDashModal]);

  useEffect(() => {
    if (!showShareModal) setCopiedShare(false);
  }, [showShareModal]);

  const selectedGlobalDataset = useMemo(
    () => datasets.find((d) => d.id === activeDatasetId) ?? datasets[0] ?? null,
    [activeDatasetId, datasets]
  );

  const primaryDataset = useMemo(() => {
    const targetId = activeDash?.datasetId ?? activeDatasetId;
    return datasets.find((d) => d.id === targetId) ?? datasets[0] ?? null;
  }, [activeDash, activeDatasetId, datasets]);

  const mutateDraft = (updater: (d: Dashboard) => Dashboard) => {
    if (!activeDash || !canEdit) return;
    setActionError(null);
    setDraftDash(updater(structuredClone(activeDash)));
  };

  const handleSaveDashboard = async () => {
    if (!activeDash || !canEdit) return;
    setSaving(true);
    setActionError(null);
    try {
      const now = new Date().toISOString();
      const nextVersionNum = (activeDash.versions[0]?.versionNumber ?? 0) + 1;
      const versionEntry = {
        id: makeId('ver'),
        versionNumber: nextVersionNum,
        createdAt: now,
        createdBy: userName,
        note: versionNote.trim() || `Saved dashboard layout (${activeDash.widgets.length} widgets)`,
        widgets: structuredClone(activeDash.widgets),
        name: activeDash.name,
      };
      const updatedDash: Dashboard = {
        ...activeDash,
        updatedAt: now,
        versions: [versionEntry, ...activeDash.versions].slice(0, 15),
      };
      await onSaveDashboards(dashboards.map((d) => (d.id === updatedDash.id ? updatedDash : d)));
      setDraftDash(null);
      setVersionNote('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save dashboard version.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateDashboard = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetDs = selectedGlobalDataset ?? primaryDataset;
    if (!newDashName.trim() || !targetDs) return;
    setSaving(true);
    setActionError(null);
    try {
      const now = new Date().toISOString();
      const numCol = targetDs.columns.find((c) => c.type === 'number')?.name ?? targetDs.columns[0]?.name;
      const dimCol = targetDs.columns.find((c) => c.type === 'string')?.name ?? targetDs.columns[0]?.name;
      const starterWidgets: DashboardWidget[] = [
        {
          id: makeId('w'),
          type: 'bar',
          title: `${numCol} by ${dimCol}`,
          datasetId: targetDs.id,
          metricColumn: numCol,
          dimensionColumn: dimCol,
          aggregation: 'sum',
          format: 'compact',
          colSpan: 2,
          visible: true,
        },
        {
          id: makeId('w'),
          type: 'quality',
          title: 'Dataset Health Score',
          datasetId: targetDs.id,
          colSpan: 2,
          visible: true,
        },
      ];
      const created: Dashboard = {
        id: makeId('dash'),
        workspaceId,
        name: newDashName.trim(),
        description: `Custom interactive dashboard for ${targetDs.name}`,
        datasetId: targetDs.id,
        widgets: starterWidgets,
        versions: [
          {
            id: makeId('ver'),
            versionNumber: 1,
            createdAt: now,
            createdBy: userName,
            note: 'Initial dashboard creation',
            widgets: starterWidgets,
            name: newDashName.trim(),
          },
        ],
        isPublicReadOnly: false,
        createdAt: now,
        updatedAt: now,
      };
      await onSaveDashboards([created, ...dashboards]);
      setSelectedDashId(created.id);
      setDraftDash(null);
      setNewDashName('');
      setShowNewDashModal(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create dashboard.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddWidget = (e: React.FormEvent) => {
    e.preventDefault();
    if (!primaryDataset || !activeDash) return;
    const numCol = primaryDataset.columns.find((c) => c.type === 'number')?.name ?? primaryDataset.columns[0]?.name;
    const catCol = primaryDataset.columns.find((c) => c.type === 'string')?.name ?? primaryDataset.columns[0]?.name;
    const dateCol = primaryDataset.columns.find((c) => c.type === 'date')?.name ?? catCol;
    const metric = wMetric || numCol;
    const dim = wDim || (wType === 'line' || wType === 'area' || wType === 'forecast' ? dateCol : catCol);

    const newW: DashboardWidget = {
      id: makeId('w'),
      type: wType,
      title: wTitle.trim() || `${wType.toUpperCase()} · ${metric}`,
      datasetId: primaryDataset.id,
      metricColumn: metric,
      dimensionColumn: dim,
      aggregation: wAgg,
      format: wFormat,
      colSpan: wColSpan,
      narrativeContent: wType === 'narrative' ? wNarrative || 'Executive note anchored to workspace telemetry.' : undefined,
      visible: true,
    };
    mutateDraft((d) => ({ ...d, widgets: [...d.widgets, newW] }));
    setWTitle('');
    setWNarrative('');
    setShowAddWidget(false);
  };

  const moveWidgetInGroup = (widgetId: string, groupIds: string[], dir: -1 | 1) => {
    const pos = groupIds.indexOf(widgetId);
    const neighborIdx = pos + dir;
    if (pos === -1 || neighborIdx < 0 || neighborIdx >= groupIds.length) return;
    const neighborId = groupIds[neighborIdx];
    mutateDraft((d) => {
      const idxA = d.widgets.findIndex((w) => w.id === widgetId);
      const idxB = d.widgets.findIndex((w) => w.id === neighborId);
      if (idxA === -1 || idxB === -1) return d;
      const arr = [...d.widgets];
      const temp = arr[idxA];
      arr[idxA] = arr[idxB];
      arr[idxB] = temp;
      return { ...d, widgets: arr };
    });
  };

  const handleDropWidget = (targetId: string) => {
    if (!dragWidgetId || dragWidgetId === targetId) {
      setDragWidgetId(null);
      return;
    }
    mutateDraft((d) => {
      const fromIdx = d.widgets.findIndex((w) => w.id === dragWidgetId);
      const toIdx = d.widgets.findIndex((w) => w.id === targetId);
      if (fromIdx === -1 || toIdx === -1) return d;
      const arr = [...d.widgets];
      const [moved] = arr.splice(fromIdx, 1);
      arr.splice(toIdx, 0, moved);
      return { ...d, widgets: arr };
    });
    setDragWidgetId(null);
  };

  const handleToggleShare = async (enable: boolean) => {
    if (!storedDash || !canEdit) return;
    setActionError(null);
    const token = enable ? storedDash.shareToken || generateClientShareToken() : undefined;
    const updatedStored: Dashboard = {
      ...storedDash,
      isPublicReadOnly: enable,
      shareToken: token,
      updatedAt: new Date().toISOString(),
    };
    try {
      await onSaveDashboards(dashboards.map((d) => (d.id === updatedStored.id ? updatedStored : d)));
      setDraftDash((prev) =>
        prev && prev.id === updatedStored.id
          ? { ...prev, isPublicReadOnly: enable, shareToken: token }
          : prev
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update sharing settings.');
    }
  };

  const handleRestoreVersion = async (verId: string) => {
    if (!activeDash || !canEdit) return;
    const ver = activeDash.versions.find((v) => v.id === verId);
    if (!ver) return;
    setActionError(null);
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const nextNum = (activeDash.versions[0]?.versionNumber ?? 0) + 1;
      const restoredVersion = {
        id: makeId('ver'),
        versionNumber: nextNum,
        createdAt: now,
        createdBy: userName,
        note: `Restored from v${ver.versionNumber}`,
        widgets: structuredClone(ver.widgets),
        name: ver.name,
      };
      const updated: Dashboard = {
        ...activeDash,
        name: ver.name,
        widgets: structuredClone(ver.widgets),
        updatedAt: now,
        versions: [restoredVersion, ...activeDash.versions],
      };
      await onSaveDashboards(dashboards.map((d) => (d.id === updated.id ? updated : d)));
      setDraftDash(null);
      setShowVersions(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to restore dashboard version.');
    } finally {
      setSaving(false);
    }
  };

  const editingWidget = activeDash?.widgets.find((w) => w.id === editingWidgetId) ?? null;
  const visibleWidgets = activeDash ? activeDash.widgets.filter((w) => w.visible) : [];
  const topRowTiles = visibleWidgets.filter((w) => w.colSpan === 1 && (w.type === 'kpi' || w.type === 'quality'));
  const mainWidgets = visibleWidgets.filter((w) => !topRowTiles.includes(w));
  const topRowIds = topRowTiles.map((w) => w.id);
  const mainWidgetIds = mainWidgets.map((w) => w.id);

  return (
    <div className="space-y-5">
      {actionError && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{actionError}</span>
          </span>
          <button type="button" onClick={() => setActionError(null)} className="text-red-500 hover:text-red-800 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {!activeDash || !primaryDataset ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 sm:p-12 text-center space-y-6">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700">
            {datasets.length === 0 ? <Database className="w-5 h-5" /> : <LayoutDashboard className="w-5 h-5" />}
          </div>
          <div className="mx-auto max-w-lg space-y-2">
            <h3 className="font-serif-display text-2xl font-medium text-slate-900">
              {datasets.length === 0 ? 'Welcome to Datara!' : 'Ready to Build Your First Dashboard'}
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              {datasets.length === 0
                ? 'Your workspace is ready. Upload your first Excel or CSV file to begin analyzing your data.'
                : 'Your dataset is loaded cleanly. Create a dashboard to arrange interactive charts, KPIs, forecasts, and narrative briefs.'}
            </p>
          </div>

          {datasets.length === 0 ? (
            <div className="space-y-6">
              {onNavigateToDatasets && (
                <button
                  type="button"
                  onClick={onNavigateToDatasets}
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload Dataset
                </button>
              )}
              <div className="mx-auto max-w-3xl grid grid-cols-1 sm:grid-cols-3 gap-3 text-left text-xs pt-2">
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-4 space-y-1">
                  <div className="font-mono-tabular text-[11px] font-semibold text-emerald-700">Step 1</div>
                  <div className="font-semibold text-slate-900">Upload Excel or CSV</div>
                  <p className="text-slate-600 leading-relaxed">
                    Import .xlsx, .xls, .csv, or .json files privately into your encrypted workspace.
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-4 space-y-1">
                  <div className="font-mono-tabular text-[11px] font-semibold text-emerald-700">Step 2</div>
                  <div className="font-semibold text-slate-900">Profile &amp; Clean Safely</div>
                  <p className="text-slate-600 leading-relaxed">
                    Datara scores data quality automatically while preserving your original snapshot.
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-4 space-y-1">
                  <div className="font-mono-tabular text-[11px] font-semibold text-emerald-700">Step 3</div>
                  <div className="font-semibold text-slate-900">Create KPIs &amp; Charts</div>
                  <p className="text-slate-600 leading-relaxed">
                    Build custom dashboards, run forecasts, and share revocable executive views.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            canEdit &&
            (selectedGlobalDataset ?? primaryDataset) && (
              <button
                type="button"
                onClick={() => setShowNewDashModal(true)}
                className="px-5 py-2.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 cursor-pointer"
              >
                Create First Dashboard
              </button>
            )
          )}
        </div>
      ) : (
        <>
      {/* Linear-style Studio Action Strip */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={activeDash.id}
            onChange={(e) => {
              setSelectedDashId(e.target.value);
              setDraftDash(null);
            }}
            className="max-w-full rounded-md border border-slate-200 bg-[#F8FAFC] px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
          >
            {dashboards.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>

          {canEdit && (
            <button
              type="button"
              onClick={() => setShowNewDashModal(true)}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:border-emerald-600 hover:text-slate-900 whitespace-nowrap cursor-pointer"
            >
              + New Dashboard
            </button>
          )}

          {hasUnsavedChanges && (
            <span className="text-xs text-amber-700 font-medium">Unsaved layout changes</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPreviewMode((p) => !p)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
              previewMode
                ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:text-slate-900'
            }`}
          >
            <Eye className="w-3.5 h-3.5" /> {previewMode ? 'Exit Preview' : 'Preview'}
          </button>

          {canEdit && !previewMode && (
            <button
              type="button"
              onClick={() => setShowAddWidget((s) => !s)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Widget
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowVersions(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:text-slate-900 whitespace-nowrap cursor-pointer"
          >
            <History className="w-3.5 h-3.5" /> Versions ({activeDash.versions.length})
          </button>

          <button
            type="button"
            onClick={() => setShowShareModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:text-slate-900 whitespace-nowrap cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" /> Share
          </button>

          {canEdit && (
            <button
              type="button"
              disabled={!hasUnsavedChanges || saving}
              onClick={handleSaveDashboard}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" /> {saving ? 'Saving…' : 'Save Version'}
            </button>
          )}
        </div>
      </div>

      {/* Add Widget Panel */}
      {showAddWidget && canEdit && (
        <form onSubmit={handleAddWidget} className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">Add Dashboard Widget</h3>
            <button type="button" onClick={() => setShowAddWidget(false)} className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer">
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Widget Type</label>
              <select
                value={wType}
                onChange={(e) => setWType(e.target.value as WidgetType)}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              >
                <option value="kpi">KPI Card</option>
                <option value="bar">Bar Chart</option>
                <option value="line">Line Chart</option>
                <option value="area">Area Chart</option>
                <option value="pie">Donut / Pie Chart</option>
                <option value="scatter">Scatter Plot</option>
                <option value="table">Summary Table</option>
                <option value="forecast">Forecast Widget</option>
                <option value="goal">Goals Progress Widget</option>
                <option value="anomaly">Anomalies Widget</option>
                <option value="recommendation">Recommendations Widget</option>
                <option value="quality">Data Quality Widget</option>
                <option value="narrative">Text / Narrative Block</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Widget Title</label>
              <input
                type="text"
                placeholder="e.g., Revenue by Region"
                value={wTitle}
                onChange={(e) => setWTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Metric Column</label>
              <select
                value={wMetric}
                onChange={(e) => setWMetric(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              >
                <option value="">Auto Select</option>
                {primaryDataset.columns.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} ({c.type})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Dimension / X-Axis</label>
              <select
                value={wDim}
                onChange={(e) => setWDim(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              >
                <option value="">Auto Select</option>
                {primaryDataset.columns.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Aggregation</label>
              <select
                value={wAgg}
                onChange={(e) => setWAgg(e.target.value as AggregationType)}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              >
                <option value="sum">Sum</option>
                <option value="avg">Average</option>
                <option value="count">Count</option>
                <option value="median">Median</option>
                <option value="min">Minimum</option>
                <option value="max">Maximum</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Format</label>
              <select
                value={wFormat}
                onChange={(e) => setWFormat(e.target.value as ValueFormat)}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              >
                <option value="compact">Compact</option>
                <option value="currency">Currency ($)</option>
                <option value="number">Number</option>
                <option value="percent">Percent (%)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Width (Columns 1–4)</label>
              <select
                value={wColSpan}
                onChange={(e) => setWColSpan(Number(e.target.value) as 1 | 2 | 3 | 4)}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
              >
                <option value={1}>1 Column (Quarter)</option>
                <option value={2}>2 Columns (Half)</option>
                <option value={3}>3 Columns (Three-Quarter)</option>
                <option value={4}>4 Columns (Full Width)</option>
              </select>
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                className="w-full px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
              >
                Insert Widget
              </button>
            </div>
          </div>
          {wType === 'narrative' && (
            <textarea
              rows={2}
              placeholder="Enter executive narrative commentary…"
              value={wNarrative}
              onChange={(e) => setWNarrative(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900"
            />
          )}
        </form>
      )}

      {/* Unified DashboardLayout with KpiTile top row + ChartContainer analytical grid */}
      <DashboardLayout
        kpis={
          topRowTiles.length > 0
            ? topRowTiles.map((widget, tileIdx) => {
                const ds = datasets.find((d) => d.id === widget.datasetId) ?? primaryDataset;
                return (
                  <WidgetCard
                    key={widget.id}
                    index={tileIdx}
                    widget={widget}
                    dataset={ds}
                    kpis={kpis}
                    anomalies={anomalies}
                    recommendations={recommendations}
                    goals={goals}
                    spanClass=""
                    editable={canEdit && !previewMode}
                    onMoveUp={() => moveWidgetInGroup(widget.id, topRowIds, -1)}
                    onMoveDown={() => moveWidgetInGroup(widget.id, topRowIds, 1)}
                    onResize={(colSpan) =>
                      mutateDraft((d) => ({
                        ...d,
                        widgets: d.widgets.map((w) => (w.id === widget.id ? { ...w, colSpan } : w)),
                      }))
                    }
                    onDuplicate={() =>
                      mutateDraft((d) => ({
                        ...d,
                        widgets: [...d.widgets, { ...widget, id: makeId('w'), title: `${widget.title} (Copy)` }],
                      }))
                    }
                    onRemove={() =>
                      mutateDraft((d) => ({
                        ...d,
                        widgets: d.widgets.filter((w) => w.id !== widget.id),
                      }))
                    }
                    onConfigure={() => setEditingWidgetId(widget.id)}
                    onDragStart={() => setDragWidgetId(widget.id)}
                    onDragEnd={() => setDragWidgetId(null)}
                    onDrop={() => handleDropWidget(widget.id)}
                    onInspectProvenance={onInspectProvenance}
                  />
                );
              })
            : undefined
        }
      >
        {mainWidgets.map((widget) => {
          const ds = datasets.find((d) => d.id === widget.datasetId) ?? primaryDataset;
          const spanClass =
            widget.colSpan === 4
              ? 'md:col-span-2 xl:col-span-4'
              : widget.colSpan === 3
                ? 'md:col-span-2 xl:col-span-3'
                : widget.colSpan === 2
                  ? 'md:col-span-2 xl:col-span-2'
                  : 'col-span-1';

          return (
            <WidgetCard
              key={widget.id}
              widget={widget}
              dataset={ds}
              kpis={kpis}
              anomalies={anomalies}
              recommendations={recommendations}
              goals={goals}
              spanClass={spanClass}
              editable={canEdit && !previewMode}
              onMoveUp={() => moveWidgetInGroup(widget.id, mainWidgetIds, -1)}
              onMoveDown={() => moveWidgetInGroup(widget.id, mainWidgetIds, 1)}
              onResize={(colSpan) =>
                mutateDraft((d) => ({
                  ...d,
                  widgets: d.widgets.map((w) => (w.id === widget.id ? { ...w, colSpan } : w)),
                }))
              }
              onDuplicate={() =>
                mutateDraft((d) => ({
                  ...d,
                  widgets: [...d.widgets, { ...widget, id: makeId('w'), title: `${widget.title} (Copy)` }],
                }))
              }
              onRemove={() =>
                mutateDraft((d) => ({
                  ...d,
                  widgets: d.widgets.filter((w) => w.id !== widget.id),
                }))
              }
              onConfigure={() => setEditingWidgetId(widget.id)}
              onDragStart={() => setDragWidgetId(widget.id)}
              onDragEnd={() => setDragWidgetId(null)}
              onDrop={() => handleDropWidget(widget.id)}
              onInspectProvenance={onInspectProvenance}
            />
          );
        })}
      </DashboardLayout>

      {/* Widget Editor Slide-over Drawer */}
      {editingWidget && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/25 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setEditingWidgetId(null)}
        >
          <aside
            className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h4 className="text-sm font-semibold text-slate-900">Configure Widget</h4>
              <button type="button" onClick={() => setEditingWidgetId(null)} className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              <div>
                <label className="block font-medium text-slate-600 mb-1">Title</label>
                <input
                  type="text"
                  value={editingWidget.title}
                  onChange={(e) =>
                    mutateDraft((d) => ({
                      ...d,
                      widgets: d.widgets.map((w) => (w.id === editingWidget.id ? { ...w, title: e.target.value } : w)),
                    }))
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">Subtitle</label>
                <input
                  type="text"
                  value={editingWidget.subtitle ?? ''}
                  onChange={(e) =>
                    mutateDraft((d) => ({
                      ...d,
                      widgets: d.widgets.map((w) => (w.id === editingWidget.id ? { ...w, subtitle: e.target.value } : w)),
                    }))
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Metric Column</label>
                  <select
                    value={editingWidget.metricColumn ?? ''}
                    onChange={(e) =>
                      mutateDraft((d) => ({
                        ...d,
                        widgets: d.widgets.map((w) =>
                          w.id === editingWidget.id ? { ...w, metricColumn: e.target.value } : w
                        ),
                      }))
                    }
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900"
                  >
                    {primaryDataset.columns.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Dimension Column</label>
                  <select
                    value={editingWidget.dimensionColumn ?? ''}
                    onChange={(e) =>
                      mutateDraft((d) => ({
                        ...d,
                        widgets: d.widgets.map((w) =>
                          w.id === editingWidget.id ? { ...w, dimensionColumn: e.target.value } : w
                        ),
                      }))
                    }
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900"
                  >
                    {primaryDataset.columns.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Aggregation</label>
                  <select
                    value={editingWidget.aggregation ?? 'sum'}
                    onChange={(e) =>
                      mutateDraft((d) => ({
                        ...d,
                        widgets: d.widgets.map((w) =>
                          w.id === editingWidget.id
                            ? { ...w, aggregation: e.target.value as AggregationType }
                            : w
                        ),
                      }))
                    }
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-slate-900"
                  >
                    <option value="sum">Sum</option>
                    <option value="avg">Average</option>
                    <option value="count">Count</option>
                    <option value="median">Median</option>
                    <option value="min">Minimum</option>
                    <option value="max">Maximum</option>
                    <option value="distinct_count">Distinct</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Format</label>
                  <select
                    value={editingWidget.format ?? 'compact'}
                    onChange={(e) =>
                      mutateDraft((d) => ({
                        ...d,
                        widgets: d.widgets.map((w) =>
                          w.id === editingWidget.id ? { ...w, format: e.target.value as ValueFormat } : w
                        ),
                      }))
                    }
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-slate-900"
                  >
                    <option value="compact">Compact</option>
                    <option value="currency">Currency ($)</option>
                    <option value="number">Number</option>
                    <option value="percent">Percent (%)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Width</label>
                  <select
                    value={editingWidget.colSpan}
                    onChange={(e) =>
                      mutateDraft((d) => ({
                        ...d,
                        widgets: d.widgets.map((w) =>
                          w.id === editingWidget.id
                            ? { ...w, colSpan: Number(e.target.value) as 1 | 2 | 3 | 4 }
                            : w
                        ),
                      }))
                    }
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-slate-900"
                  >
                    <option value={1}>1 Column</option>
                    <option value={2}>2 Columns</option>
                    <option value={3}>3 Columns</option>
                    <option value={4}>4 Columns</option>
                  </select>
                </div>
              </div>
              {editingWidget.type === 'narrative' && (
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Narrative Commentary</label>
                  <textarea
                    rows={4}
                    value={editingWidget.narrativeContent ?? ''}
                    onChange={(e) =>
                      mutateDraft((d) => ({
                        ...d,
                        widgets: d.widgets.map((w) =>
                          w.id === editingWidget.id ? { ...w, narrativeContent: e.target.value } : w
                        ),
                      }))
                    }
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900"
                  />
                </div>
              )}
            </div>
            <div className="border-t border-slate-200 bg-[#F8FAFC] px-6 py-3.5 flex justify-end">
              <button
                type="button"
                onClick={() => setEditingWidgetId(null)}
                className="px-4 py-1.5 text-xs font-semibold rounded-md bg-slate-900 text-white hover:bg-slate-800 cursor-pointer"
              >
                Done
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Version History Slide-over Drawer */}
      {showVersions && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/25 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowVersions(false)}
        >
          <aside
            className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h4 className="text-sm font-semibold text-slate-900">Dashboard Version History</h4>
              <button type="button" onClick={() => setShowVersions(false)} className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-200 px-6">
              {activeDash.versions.map((ver) => (
                <div key={ver.id} className="py-3.5 flex items-center justify-between gap-4 text-xs">
                  <div>
                    <div className="text-slate-900 font-semibold">
                      Version {ver.versionNumber} · {ver.widgets.length} widgets
                    </div>
                    <div className="text-slate-600 mt-0.5">{ver.note}</div>
                    <div className="text-slate-400 mt-0.5 font-mono-tabular">
                      {ver.createdBy} · {new Date(ver.createdAt).toLocaleString()}
                    </div>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => handleRestoreVersion(ver.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 shrink-0 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" /> Restore
                    </button>
                  )}
                </div>
              ))}
            </div>
          </aside>
        </div>
      )}

      {/* Share Modal */}
      {showShareModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowShareModal(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h4 className="text-base font-semibold text-slate-900">Share Dashboard</h4>
              <button type="button" onClick={() => setShowShareModal(false)} className="text-slate-500 hover:text-slate-900 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Generate a read-only share link for stakeholders or revoke external access immediately.
            </p>
            {storedDash?.isPublicReadOnly && storedDash?.shareToken ? (
              <div className="space-y-3">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 font-mono-tabular text-xs text-emerald-700 break-all">
                  {`${window.location.origin}/?share=${storedDash.shareToken}`}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const url = `${window.location.origin}/?share=${storedDash.shareToken}`;
                    try {
                      await navigator.clipboard.writeText(url);
                      setCopiedShare(true);
                      window.setTimeout(() => setCopiedShare(false), 2000);
                    } catch {
                      setActionError('Unable to copy share link to clipboard.');
                    }
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 cursor-pointer"
                >
                  {copiedShare ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedShare ? 'Link Copied' : 'Copy Share Link'}
                </button>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => handleToggleShare(false)}
                    className="w-full px-4 py-2 text-xs font-medium rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 cursor-pointer"
                  >
                    Revoke Share Link
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => handleToggleShare(true)}
                className="w-full px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                Enable Read-Only Share Link
              </button>
            )}
          </div>
        </div>
      )}
        </>
      )}

      {/* New Dashboard Modal */}
      {showNewDashModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowNewDashModal(false)}
        >
          <form
            onSubmit={handleCreateDashboard}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h4 className="text-base font-semibold text-slate-900">Create Dashboard</h4>
              {(selectedGlobalDataset ?? primaryDataset) && (
                <p className="mt-0.5 text-xs text-slate-500">
                  Bound to dataset: <span className="font-medium text-slate-700">{(selectedGlobalDataset ?? primaryDataset)?.name}</span>
                </p>
              )}
            </div>
            <input
              type="text"
              required
              placeholder="Dashboard name…"
              value={newDashName}
              onChange={(e) => setNewDashName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
            />
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => setShowNewDashModal(false)} className="px-3 py-2 text-xs text-slate-600 hover:text-slate-900 cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer">
                {saving ? 'Creating…' : 'Create'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

interface WidgetCardProps {
  index?: number;
  widget: DashboardWidget;
  dataset: Dataset;
  kpis: KPIDefinition[];
  anomalies: AnomalyRecord[];
  recommendations: RecommendationRecord[];
  goals: KPIGoal[];
  spanClass: string;
  editable: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onResize: (colSpan: 1 | 2 | 3 | 4) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onConfigure: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDrop: () => void;
  onInspectProvenance: (prov: ProvenanceRecord) => void;
}

const WidgetCard: React.FC<WidgetCardProps> = ({
  index = 0,
  widget,
  dataset,
  kpis,
  anomalies,
  recommendations,
  goals,
  spanClass,
  editable,
  onMoveUp,
  onMoveDown,
  onResize,
  onDuplicate,
  onRemove,
  onConfigure,
  onDragStart,
  onDragEnd,
  onDrop,
  onInspectProvenance,
}) => {
  const rendered = useMemo(() => {
    if (widget.type === 'kpi') {
      const kpi = kpis.find((k) => k.id === widget.kpiId);
      if (kpi) {
        const res = calculateKPI(dataset, kpi);
        return {
          kind: 'kpi' as const,
          rawValue: res.value,
          valueFormat: kpi.format,
          growth: res.growthPct,
          provenance: res.provenance,
        };
      }
      const agg = computeAggregation(dataset, {
        metricColumn: widget.metricColumn ?? dataset.columns[0]?.name,
        aggregation: widget.aggregation ?? 'sum',
        filters: widget.filters,
      });
      return {
        kind: 'kpi' as const,
        rawValue: agg.value,
        valueFormat: widget.format ?? 'compact',
        growth: null,
        provenance: agg.provenance,
      };
    }

    if (widget.type === 'quality') {
      const prof = profileDataset(dataset);
      const qual = evaluateDataQuality(dataset, prof);
      return {
        kind: 'quality' as const,
        qual,
        provenance: buildProvenance({
          dataset,
          sourceColumns: dataset.columns.map((c) => c.name),
          operation: 'Dataset Health Evaluation',
          formula: qual.formulaDescription,
          rowsConsidered: dataset.rows.length,
          evidenceSummary: `Quality score ${qual.overallScore}% (${qual.issues.length} findings)`,
        }),
      };
    }

    if (widget.type === 'forecast') {
      const dateCol = widget.dimensionColumn ?? dataset.columns.find((c) => c.type === 'date')?.name ?? '';
      const metricCol = widget.metricColumn ?? dataset.columns.find((c) => c.type === 'number')?.name ?? '';
      try {
        const fc = computeForecast(dataset, dateCol, metricCol, 6);
        return { kind: 'forecast' as const, fc, provenance: fc.provenance };
      } catch (err) {
        return {
          kind: 'error' as const,
          message: err instanceof Error ? err.message : 'Unable to compute forecast.',
        };
      }
    }

    if (widget.type === 'scatter') {
      const xCol = widget.dimensionColumn ?? dataset.columns.find((c) => c.type === 'number')?.name ?? '';
      const yCol = widget.metricColumn ?? dataset.columns.filter((c) => c.type === 'number')[1]?.name ?? xCol;
      const points = dataset.rows
        .slice(0, 120)
        .map((r) => ({ x: parseNumeric(r[xCol]), y: parseNumeric(r[yCol]) }))
        .filter((p): p is { x: number; y: number } => p.x !== null && p.y !== null)
        .map((p) => ({ label: String(p.x), value: p.y }));
      return {
        kind: 'chart' as const,
        points,
        provenance: buildProvenance({
          dataset,
          sourceColumns: [xCol, yCol],
          operation: 'Scatter Pair Sampling',
          formula: `(${xCol}, ${yCol}) pairs`,
          rowsConsidered: points.length,
          evidenceSummary: `${points.length} coordinate pairs`,
        }),
      };
    }

    if (['bar', 'line', 'area', 'pie', 'table'].includes(widget.type)) {
      const metricCol = widget.metricColumn ?? dataset.columns.find((c) => c.type === 'number')?.name ?? dataset.columns[0]?.name;
      const dimCol =
        widget.dimensionColumn ??
        dataset.columns.find((c) => (widget.type === 'line' || widget.type === 'area' ? c.type === 'date' : c.type === 'string'))?.name ??
        dataset.columns[0]?.name;

      const agg = computeAggregation(dataset, {
        metricColumn: metricCol,
        aggregation: widget.aggregation ?? 'sum',
        dimensionColumn: dimCol,
        filters: widget.filters,
        sortOrder: widget.sortOrder ?? (widget.type === 'line' || widget.type === 'area' ? 'asc' : 'desc'),
        limit: widget.limit ?? 14,
      });
      return {
        kind: widget.type === 'table' ? ('table' as const) : ('chart' as const),
        points: agg.breakdown.map((b) => ({ label: b.label, value: b.value })),
        provenance: agg.provenance,
      };
    }

    return { kind: 'static' as const };
  }, [widget, dataset, kpis]);

  const widgetActions = editable ? (
    <div className="flex items-center gap-1 shrink-0">
      <button type="button" onClick={onMoveUp} className="p-1 text-slate-400 hover:text-slate-900 cursor-pointer" title="Move up">
        <ArrowUp className="w-3.5 h-3.5" />
      </button>
      <button type="button" onClick={onMoveDown} className="p-1 text-slate-400 hover:text-slate-900 cursor-pointer" title="Move down">
        <ArrowDown className="w-3.5 h-3.5" />
      </button>
      <select
        aria-label="Widget width"
        value={widget.colSpan}
        onChange={(e) => onResize(Number(e.target.value) as 1 | 2 | 3 | 4)}
        className="bg-slate-50 border border-slate-200 rounded text-[10px] text-slate-700 px-1 py-0.5"
      >
        <option value={1}>1c</option>
        <option value={2}>2c</option>
        <option value={3}>3c</option>
        <option value={4}>4c</option>
      </select>
      <button type="button" onClick={onConfigure} className="p-1 text-slate-400 hover:text-emerald-700 cursor-pointer" title="Configure">
        <Settings className="w-3.5 h-3.5" />
      </button>
      <button type="button" onClick={onDuplicate} className="p-1 text-slate-400 hover:text-emerald-700 cursor-pointer" title="Duplicate">
        <Copy className="w-3.5 h-3.5" />
      </button>
      <button type="button" onClick={onRemove} className="p-1 text-slate-400 hover:text-red-600 cursor-pointer" title="Remove">
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  ) : undefined;

  if (rendered.kind === 'kpi') {
    const matchingGoal = goals.find(
      (g) => (widget.kpiId && g.kpiId === widget.kpiId) || (widget.goalId && g.id === widget.goalId),
    );
    return (
      <div
        draggable={editable}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragOver={(e) => e.preventDefault()}
        onDrop={onDrop}
        className={spanClass}
      >
        <KpiTile
          index={index}
          label={widget.title}
          subtitle={widget.subtitle}
          value={rendered.rawValue}
          format={(n) => formatValue(n, rendered.valueFormat)}
          deltaPct={rendered.growth}
          actions={widgetActions}
          provenance={rendered.provenance}
          onInspectProvenance={onInspectProvenance}
          goal={
            matchingGoal
              ? {
                  targetLabel: formatValue(matchingGoal.targetValue, rendered.valueFormat),
                  achievementPct: matchingGoal.achievementPct,
                  statusLabel: matchingGoal.status,
                }
              : undefined
          }
        />
      </div>
    );
  }

  if (rendered.kind === 'quality') {
    return (
      <div
        draggable={editable}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragOver={(e) => e.preventDefault()}
        onDrop={onDrop}
        className={spanClass}
      >
        <KpiTile
          index={index}
          label={widget.title}
          subtitle={widget.subtitle ?? `${rendered.qual.issues.length} open findings`}
          value={rendered.qual.overallScore}
          format={(n) => `${n.toFixed(1)}%`}
          actions={widgetActions}
          provenance={rendered.provenance}
          onInspectProvenance={onInspectProvenance}
          footerMeta={`Completeness ${rendered.qual.dimensions[0].score}%`}
        />
      </div>
    );
  }

  const chartExportData =
    rendered.kind === 'chart' || rendered.kind === 'table'
      ? rendered.points
      : rendered.kind === 'forecast'
        ? rendered.fc.points.map((p) => ({ label: p.period, value: p.actual ?? p.forecast ?? 0 }))
        : undefined;

  return (
    <div
      draggable={editable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
      className={`${spanClass} ${editable ? 'cursor-grab active:cursor-grabbing' : ''}`}
    >
      <ChartContainer
        title={widget.title}
        subtitle={widget.subtitle}
        actions={widgetActions}
        provenance={'provenance' in rendered ? rendered.provenance : undefined}
        onInspectProvenance={onInspectProvenance}
        exportData={chartExportData}
        className="h-full"
      >
        {rendered.kind === 'chart' && (
          <DataraChart
            type={widget.type as 'bar' | 'line' | 'area' | 'pie' | 'scatter'}
            data={rendered.points}
            format={widget.format ?? 'compact'}
            height={210}
          />
        )}

        {rendered.kind === 'forecast' && (
          <DataraChart type="forecast" forecastPoints={rendered.fc.points} format={widget.format ?? 'compact'} height={210} />
        )}

        {rendered.kind === 'table' && (
          <div className="max-h-52 overflow-auto">
            <table className="w-full text-xs">
              <tbody className="divide-y divide-slate-100">
                {rendered.points.map((p) => (
                  <tr key={p.label}>
                    <td className="py-1.5 text-slate-600">{p.label}</td>
                    <td className="py-1.5 text-right font-mono-tabular font-medium text-slate-900">
                      {formatValue(p.value, widget.format ?? 'compact')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {rendered.kind === 'error' && <p className="text-xs text-amber-700 py-4">{rendered.message}</p>}

        {widget.type === 'narrative' && (
          <p className="text-xs text-slate-600 leading-relaxed">{widget.narrativeContent}</p>
        )}

        {widget.type === 'anomaly' && (() => {
          const dsAnomalies = anomalies.filter((a) => a.datasetId === dataset.id);
          return dsAnomalies.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">No anomalies detected for {dataset.name}.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {dsAnomalies.slice(0, 3).map((a) => (
                <div key={a.id} className="flex justify-between gap-2 border-b border-slate-100 pb-1.5">
                  <span className="text-slate-800 truncate">{a.title}</span>
                  <span className="font-mono-tabular font-medium text-amber-700 shrink-0">{a.zScore}σ</span>
                </div>
              ))}
            </div>
          );
        })()}

        {widget.type === 'recommendation' && (() => {
          const dsRecs = recommendations.filter((r) => r.datasetId === dataset.id);
          return dsRecs.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">No recommendations available for {dataset.name}.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {dsRecs.slice(0, 3).map((r) => (
                <div key={r.id} className="border-b border-slate-100 pb-1.5">
                  <div className="text-slate-800 font-medium truncate">{r.title}</div>
                  <div className="text-slate-500">{r.priority} · {r.status}</div>
                </div>
              ))}
            </div>
          );
        })()}

        {widget.type === 'goal' && (() => {
          const dsGoals = goals.filter((g) => g.datasetId === dataset.id);
          return dsGoals.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">No KPI goals configured for {dataset.name}.</p>
          ) : (
            <div className="space-y-2.5 text-xs">
              {dsGoals.slice(0, 3).map((g) => (
                <div key={g.id} className="space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-800 truncate">{g.name}</span>
                    <span className="font-mono-tabular font-medium text-emerald-700">{g.achievementPct}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full bg-emerald-600" style={{ width: `${Math.min(100, g.achievementPct)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          );
        })()}
      </ChartContainer>
    </div>
  );
};
