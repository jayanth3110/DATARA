import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileText,
  Download,
  Sparkles,
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  Play,
  ShieldCheck,
  Plus,
  Trash2,
  AlertCircle,
  X,
} from 'lucide-react';
import type {
  AnomalyRecord,
  Dashboard,
  DashboardStory,
  Dataset,
  KPIDefinition,
  KPIGoal,
  ProvenanceRecord,
  RecommendationRecord,
  SavedReport,
  ScheduledReportConfig,
  WorkspaceRole,
} from '../types/datara';
import { buildProvenance, evaluateDataQuality, makeId, profileDataset } from '../engine/analyticsEngine';
import { exportDatasetCSV, exportDatasetXLSX, exportExecutivePDF } from '../utils/exportHelpers';
import { dataraApi } from '../services/apiClient';

interface StoryReportsViewProps {
  initialTab?: 'story' | 'reports' | 'scheduled';
  workspaceId: string;
  dataset: Dataset | null;
  dashboards: Dashboard[];
  kpis: KPIDefinition[];
  anomalies: AnomalyRecord[];
  recommendations: RecommendationRecord[];
  goals: KPIGoal[];
  stories: DashboardStory[];
  reports: SavedReport[];
  scheduledReports: ScheduledReportConfig[];
  userName: string;
  userRole: WorkspaceRole;
  onSaveStories: (next: DashboardStory[]) => Promise<void>;
  onSaveReports: (next: SavedReport[]) => Promise<void>;
  onSaveScheduled: (next: ScheduledReportConfig[]) => Promise<void>;
  onBundleSync: (bundle: Awaited<ReturnType<typeof dataraApi.generateStory>>) => void;
  onInspectProvenance: (prov: ProvenanceRecord) => void;
}

export const StoryReportsView: React.FC<StoryReportsViewProps> = ({
  initialTab = 'story',
  workspaceId,
  dataset,
  dashboards,
  kpis,
  anomalies,
  recommendations,
  goals,
  stories,
  reports,
  scheduledReports,
  userName,
  userRole,
  onSaveStories,
  onSaveReports,
  onSaveScheduled,
  onBundleSync,
  onInspectProvenance,
}) => {
  const canEdit = userRole !== 'VIEWER';
  const [tab, setTab] = useState<'story' | 'reports' | 'scheduled'>(initialTab);
  const [generatingStory, setGeneratingStory] = useState(false);
  const [storyError, setStoryError] = useState<string | null>(null);

  const [repTitle, setRepTitle] = useState('');
  const [repPeriod, setRepPeriod] = useState('Current Period');
  const [repSummary, setRepSummary] = useState('');

  const [schedTitle, setSchedTitle] = useState('');
  const [schedFreq, setSchedFreq] = useState<'Daily' | 'Weekly' | 'Monthly'>('Weekly');
  const [draftSections, setDraftSections] = useState<Record<string, string>>({});
  const draftSectionsRef = useRef<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const saveTimerRef = useRef<number | null>(null);

  const profile = useMemo(() => (dataset ? profileDataset(dataset) : null), [dataset]);
  const quality = useMemo(() => (dataset && profile ? evaluateDataQuality(dataset, profile) : null), [dataset, profile]);

  const activeStory = dataset ? stories.find((s) => s.datasetId === dataset.id) ?? null : null;

  useEffect(() => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const nextDrafts: Record<string, string> = {};
    if (activeStory) {
      for (const sec of activeStory.sections) {
        nextDrafts[sec.id] = sec.content;
      }
    }
    draftSectionsRef.current = nextDrafts;
    setDraftSections(nextDrafts);
    setStoryError(null);
  }, [dataset?.id, activeStory?.id, activeStory?.generatedAt]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  if (!dataset || !profile || !quality) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-12 text-center">
        <p className="text-sm text-slate-700">Select a dataset to generate Dashboard Stories, Executive Reports, and PDFs.</p>
      </div>
    );
  }

  const dsReports = reports.filter((r) => r.datasetId === dataset.id);
  const dsSchedules = scheduledReports.filter((s) => s.datasetId === dataset.id);

  const handleGenerateAIStory = async () => {
    setStoryError(null);
    setGeneratingStory(true);
    try {
      const dashId = dashboards[0]?.id ?? 'default';
      const updatedBundle = await dataraApi.generateStory(workspaceId, dashId, dataset.id);
      onBundleSync(updatedBundle);
    } catch (err) {
      setStoryError(err instanceof Error ? err.message : 'Unable to generate AI story.');
    } finally {
      setGeneratingStory(false);
    }
  };

  const persistStorySections = async (nextSections: DashboardStory['sections']) => {
    if (!activeStory || !canEdit) return;
    setStoryError(null);
    setSaving(true);
    try {
      const nextStory: DashboardStory = {
        ...activeStory,
        sections: nextSections,
      };
      await onSaveStories(stories.map((st) => (st.id === nextStory.id ? nextStory : st)));
    } catch (err) {
      setStoryError(err instanceof Error ? err.message : 'Unable to save story changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleStoryContentChange = (secId: string, value: string) => {
    const nextDrafts = { ...draftSectionsRef.current, [secId]: value };
    draftSectionsRef.current = nextDrafts;
    setDraftSections(nextDrafts);
    if (!activeStory || !canEdit) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      const latest = draftSectionsRef.current;
      const merged = activeStory.sections.map((s) => ({
        ...s,
        content: latest[s.id] ?? s.content,
      }));
      void persistStorySections(merged);
    }, 600);
  };

  const flushStoryContent = (secId: string) => {
    if (!activeStory || !canEdit) return;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const latest = draftSectionsRef.current;
    const existing = activeStory.sections.find((s) => s.id === secId);
    const drafted = latest[secId];
    if (existing && drafted !== undefined && drafted !== existing.content) {
      const merged = activeStory.sections.map((s) => ({
        ...s,
        content: latest[s.id] ?? s.content,
      }));
      void persistStorySections(merged);
    }
  };

  const updateStorySection = async (secId: string, patch: Partial<DashboardStory['sections'][0]>) => {
    if (!activeStory || !canEdit) return;
    const nextSections = activeStory.sections.map((s) =>
      s.id === secId ? { ...s, content: draftSections[s.id] ?? s.content, ...patch } : { ...s, content: draftSections[s.id] ?? s.content }
    );
    await persistStorySections(nextSections);
  };

  const moveStorySection = async (idx: number, dir: -1 | 1) => {
    if (!activeStory || !canEdit) return;
    const target = idx + dir;
    if (target < 0 || target >= activeStory.sections.length) return;
    const arr = activeStory.sections.map((s) => ({ ...s, content: draftSections[s.id] ?? s.content }));
    const [moved] = arr.splice(idx, 1);
    arr.splice(target, 0, moved);
    await persistStorySections(arr);
  };

  const handleCreateReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repTitle.trim()) return;
    setStoryError(null);
    setSaving(true);
    try {
      const created: SavedReport = {
        id: makeId('rep'),
        workspaceId,
        datasetId: dataset.id,
        dashboardId: dashboards[0]?.id,
        title: repTitle.trim(),
        reportingPeriod: repPeriod.trim() || 'Current Period',
        executiveSummary:
          repSummary.trim() ||
          activeStory?.sections[0]?.content ||
          `Executive analytical brief for ${dataset.name} (${dataset.rows.length} rows, Data Quality ${quality.overallScore}%).`,
        includedSections: ['Executive Summary', 'KPIs', 'Data Quality', 'Anomalies', 'Recommendations', 'Goals'],
        generatedAt: new Date().toISOString(),
        generatedBy: userName,
        provenance: buildProvenance({
          dataset,
          sourceColumns: dataset.columns.slice(0, 5).map((c) => c.name),
          operation: 'Executive Report Snapshot',
          formula: 'Deterministic KPIs + Quality + Anomalies + Goals',
          rowsConsidered: dataset.rows.length,
          evidenceSummary: `Compiled report for ${dataset.name}`,
        }),
      };
      await onSaveReports([created, ...reports]);
      setRepTitle('');
      setRepSummary('');
    } catch (err) {
      setStoryError(err instanceof Error ? err.message : 'Unable to save report.');
    } finally {
      setSaving(false);
    }
  };

  const handleRunScheduleNow = async (cfg: ScheduledReportConfig) => {
    setStoryError(null);
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const snap: SavedReport = {
        id: makeId('rep'),
        workspaceId,
        datasetId: dataset.id,
        dashboardId: cfg.dashboardId,
        title: `${cfg.reportTitle} (${now.slice(0, 10)})`,
        reportingPeriod: `${cfg.frequency} Run`,
        executiveSummary:
          activeStory?.sections[0]?.content ??
          `Snapshot compiled on ${new Date(now).toLocaleDateString()} for ${dataset.name}.`,
        includedSections: ['Executive Summary', 'KPIs', 'Data Quality'],
        generatedAt: now,
        generatedBy: userName,
        provenance: buildProvenance({
          dataset,
          sourceColumns: [],
          operation: 'Manual Run-Now Report Evaluation',
          formula: 'On-demand snapshot compiler',
          rowsConsidered: dataset.rows.length,
          evidenceSummary: `Manual run of "${cfg.reportTitle}"`,
        }),
      };
      await onSaveReports([snap, ...reports]);
      await onSaveScheduled(
        scheduledReports.map((s) =>
          s.id === cfg.id
            ? {
                ...s,
                lastRunAt: now,
                lastRunStatus: 'Success',
                executionHistory: [
                  { id: makeId('exec'), runAt: now, status: 'Success' as const, note: `Compiled report "${snap.title}"` },
                  ...s.executionHistory,
                ].slice(0, 10),
              }
            : s
        )
      );
    } catch (err) {
      setStoryError(err instanceof Error ? err.message : 'Unable to run scheduled report.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schedTitle.trim()) return;
    setStoryError(null);
    setSaving(true);
    try {
      const created: ScheduledReportConfig = {
        id: makeId('sched'),
        workspaceId,
        reportTitle: schedTitle.trim(),
        datasetId: dataset.id,
        dashboardId: dashboards[0]?.id,
        frequency: schedFreq,
        deliveryNote: 'In-app Run-Now Evaluator',
        enabled: true,
        executionHistory: [],
      };
      await onSaveScheduled([created, ...scheduledReports]);
      setSchedTitle('');
    } catch (err) {
      setStoryError(err instanceof Error ? err.message : 'Unable to save schedule.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex flex-wrap items-center gap-0.5 p-0.5 rounded-md bg-[#F8FAFC] border border-slate-200 w-fit">
          {(
            [
              ['story', 'Dashboard Story Mode'],
              ['reports', 'Reports & PDF Export'],
              ['scheduled', 'Scheduled Reports'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                tab === key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'story' && canEdit && (
          <button
            type="button"
            disabled={generatingStory}
            onClick={handleGenerateAIStory}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {generatingStory ? 'Generating Story…' : 'Regenerate Story with AI'}
          </button>
        )}
      </div>

      {storyError && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{storyError}</span>
          </span>
          <button type="button" onClick={() => setStoryError(null)} className="text-red-500 hover:text-red-800 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* STORY MODE */}
      {tab === 'story' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                {activeStory?.title ?? `${dataset.name} — Executive Story`}
              </h2>
              <p className="text-xs text-slate-500">
                6-section boardroom narrative anchored strictly in verified KPIs, quality audits, anomalies, and forecasts.
                {saving ? ' · Saving…' : ''}
              </p>
            </div>
          </div>

          {activeStory ? (
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white divide-y divide-slate-200">
              {activeStory.sections.map((sec, idx) => (
                <div key={sec.id} className={`p-5 space-y-3 ${!sec.visible ? 'opacity-50' : ''}`}>
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <span className="font-mono-tabular text-[11px] font-medium text-emerald-700">
                        0{idx + 1}. {sec.evidenceRef}
                      </span>
                      <h3 className="text-sm font-semibold text-slate-900 mt-0.5">{sec.title}</h3>
                    </div>
                    {canEdit && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveStorySection(idx, -1)}
                          className="p-1.5 text-slate-400 hover:text-slate-900 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveStorySection(idx, 1)}
                          className="p-1.5 text-slate-400 hover:text-slate-900 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateStorySection(sec.id, { visible: !sec.visible })}
                          className="p-1.5 text-slate-400 hover:text-emerald-700 cursor-pointer"
                          title={sec.visible ? 'Hide section' : 'Show section'}
                        >
                          {sec.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    )}
                  </div>
                  <textarea
                    rows={3}
                    disabled={!canEdit}
                    value={draftSections[sec.id] ?? sec.content}
                    onChange={(e) => handleStoryContentChange(sec.id, e.target.value)}
                    onBlur={() => flushStoryContent(sec.id)}
                    className="w-full rounded-md border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-slate-800 leading-relaxed disabled:opacity-80 focus:border-emerald-600 focus:bg-white focus:outline-none"
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-white p-12 text-center text-xs text-slate-500">
              Click &ldquo;Regenerate Story with AI&rdquo; to compile an executive story for {dataset.name}.
            </div>
          )}
        </div>
      )}

      {/* REPORTS & PDF EXPORT */}
      {tab === 'reports' && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <form onSubmit={handleCreateReport} className="lg:col-span-4 bg-[#F8FAFC] p-5 space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">Create Executive Report</h3>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Report Title</label>
              <input
                type="text"
                required
                placeholder="e.g., Monthly Board Intelligence Brief"
                value={repTitle}
                onChange={(e) => setRepTitle(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Reporting Period</label>
              <input
                type="text"
                value={repPeriod}
                onChange={(e) => setRepPeriod(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Executive Summary (Optional)</label>
              <textarea
                rows={4}
                placeholder="Leave blank to auto-populate from verified story & KPIs…"
                value={repSummary}
                onChange={(e) => setRepSummary(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={!canEdit || saving}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> {saving ? 'Saving…' : 'Save Report'}
            </button>
          </form>

          <div className="lg:col-span-8 divide-y divide-slate-200">
            {dsReports.length === 0 ? (
              <div className="p-12 text-center text-xs text-slate-500">No saved reports for {dataset.name} yet.</div>
            ) : (
              dsReports.map((rep) => (
                <div key={rep.id} className="p-5 space-y-2.5 hover:bg-slate-50/40">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] text-slate-500">
                        {rep.reportingPeriod} · {new Date(rep.generatedAt).toLocaleDateString()} · {rep.generatedBy}
                      </div>
                      <h4 className="text-sm font-semibold text-slate-900 mt-0.5">{rep.title}</h4>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          exportExecutivePDF({
                            report: rep,
                            dataset,
                            quality,
                            kpis,
                            anomalies,
                            recommendations,
                            goals,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-emerald-700 text-white hover:bg-emerald-800 cursor-pointer"
                      >
                        <Download className="w-3 h-3" /> PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => exportDatasetCSV(dataset, undefined, rep.title)}
                        className="px-2 py-1 text-xs rounded-md border border-slate-200 bg-white text-slate-700 hover:border-slate-400 cursor-pointer"
                      >
                        CSV
                      </button>
                      <button
                        type="button"
                        onClick={() => exportDatasetXLSX(dataset, undefined, rep.title)}
                        className="px-2 py-1 text-xs rounded-md border border-slate-200 bg-white text-slate-700 hover:border-slate-400 cursor-pointer"
                      >
                        XLSX
                      </button>
                      <button
                        type="button"
                        onClick={() => onInspectProvenance(rep.provenance)}
                        className="p-1 text-emerald-700 hover:underline cursor-pointer"
                        title="Inspect provenance"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={async () => {
                            setStoryError(null);
                            setSaving(true);
                            try {
                              await onSaveReports(reports.filter((r) => r.id !== rep.id));
                            } catch (err) {
                              setStoryError(err instanceof Error ? err.message : 'Unable to delete report.');
                            } finally {
                              setSaving(false);
                            }
                          }}
                          className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-40 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{rep.executiveSummary}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SCHEDULED REPORTS */}
      {tab === 'scheduled' && (
        <div className="space-y-4">
          <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            <strong className="text-emerald-800">Evaluator Mode:</strong> Scheduled report configurations execute via an interactive{' '}
            <strong>Run Now</strong> trigger inside the studio.
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <form onSubmit={handleCreateSchedule} className="lg:col-span-4 bg-[#F8FAFC] p-5 space-y-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">Configure Schedule</h3>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Report Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Weekly KPI & Health Snapshot"
                  value={schedTitle}
                  onChange={(e) => setSchedTitle(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Frequency</label>
                <select
                  value={schedFreq}
                  onChange={(e) => setSchedFreq(e.target.value as 'Daily' | 'Weekly' | 'Monthly')}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                >
                  <option value="Daily">Daily</option>
                  <option value="Weekly">Weekly</option>
                  <option value="Monthly">Monthly</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={!canEdit || saving}
                className="w-full px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                {saving ? 'Saving…' : 'Save Schedule Config'}
              </button>
            </form>

            <div className="lg:col-span-8 divide-y divide-slate-200">
              {dsSchedules.length === 0 ? (
                <div className="p-12 text-center text-xs text-slate-500">
                  No scheduled reports configured for {dataset.name} yet.
                </div>
              ) : (
                dsSchedules.map((cfg) => (
                <div key={cfg.id} className="p-5 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] text-slate-500">
                        {cfg.frequency} · {cfg.enabled ? 'Enabled' : 'Paused'}
                        {cfg.lastRunAt ? ` · Last run: ${new Date(cfg.lastRunAt).toLocaleString()}` : ''}
                      </div>
                      <h4 className="text-sm font-semibold text-slate-900 mt-0.5 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{cfg.reportTitle}</span>
                      </h4>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!canEdit || saving}
                        onClick={() => handleRunScheduleNow(cfg)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-40 cursor-pointer"
                      >
                        <Play className="w-3 h-3" /> Run Now
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={async () => {
                            setStoryError(null);
                            setSaving(true);
                            try {
                              await onSaveScheduled(scheduledReports.filter((s) => s.id !== cfg.id));
                            } catch (err) {
                              setStoryError(err instanceof Error ? err.message : 'Unable to delete schedule.');
                            } finally {
                              setSaving(false);
                            }
                          }}
                          className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-40 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  {cfg.executionHistory.length > 0 && (
                    <div className="border-t border-slate-100 pt-2 space-y-1 text-xs text-slate-500">
                      {cfg.executionHistory.slice(0, 3).map((ex) => (
                        <div key={ex.id} className="flex justify-between">
                          <span>
                            {ex.status}: {ex.note}
                          </span>
                          <span className="font-mono-tabular">{new Date(ex.runAt).toLocaleTimeString()}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
