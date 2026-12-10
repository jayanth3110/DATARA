import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck, Sparkles, RefreshCw, AlertTriangle } from 'lucide-react';
import type {
  AnomalyRecord,
  AnomalyStatus,
  Dataset,
  KPIDefinition,
  KPIGoal,
  ProvenanceRecord,
  RecommendationRecord,
  RecommendationStatus,
  SeverityLevel,
  WorkspaceRole,
} from '../types/datara';
import {
  detectAnomalies,
  evaluateDataQuality,
  formatValue,
  generateDeterministicRecommendations,
  profileDataset,
} from '../engine/analyticsEngine';
import { dataraApi } from '../services/apiClient';

interface AnomaliesRecommendationsViewProps {
  initialTab?: 'anomalies' | 'recommendations';
  workspaceId: string;
  dataset: Dataset | null;
  anomalies: AnomalyRecord[];
  recommendations: RecommendationRecord[];
  kpis: KPIDefinition[];
  goals: KPIGoal[];
  userRole: WorkspaceRole;
  onSaveAnomalies: (next: AnomalyRecord[]) => Promise<void>;
  onSaveRecommendations: (next: RecommendationRecord[]) => Promise<void>;
  onInspectProvenance: (prov: ProvenanceRecord) => void;
  onAiUsageIncrement: () => void;
}

export const AnomaliesRecommendationsView: React.FC<AnomaliesRecommendationsViewProps> = ({
  initialTab = 'anomalies',
  workspaceId,
  dataset,
  anomalies,
  recommendations,
  kpis,
  goals,
  userRole,
  onSaveAnomalies,
  onSaveRecommendations,
  onInspectProvenance,
  onAiUsageIncrement,
}) => {
  const canEdit = userRole !== 'VIEWER';
  const [tab, setTab] = useState<'anomalies' | 'recommendations'>(initialTab);
  const [sevFilter, setSevFilter] = useState<'All' | SeverityLevel>('All');
  const [anomStatusFilter, setAnomStatusFilter] = useState<'All' | AnomalyStatus>('All');
  const [recStatusFilter, setRecStatusFilter] = useState<'All' | RecommendationStatus>('All');
  const [explainingId, setExplainingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const anomaliesRef = useRef(anomalies);
  anomaliesRef.current = anomalies;

  useEffect(() => {
    setSevFilter('All');
    setAnomStatusFilter('All');
    setRecStatusFilter('All');
    setErrorMsg(null);
  }, [dataset?.id]);

  if (!dataset) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-12 text-center">
        <p className="text-sm text-slate-700">Select a dataset to view anomalies and recommendations.</p>
      </div>
    );
  }

  const dsAnomalies = anomalies
    .filter((a) => a.datasetId === dataset.id)
    .filter((a) => sevFilter === 'All' || a.severity === sevFilter)
    .filter((a) => anomStatusFilter === 'All' || a.status === anomStatusFilter);

  const dsRecs = recommendations
    .filter((r) => r.datasetId === dataset.id)
    .filter((r) => sevFilter === 'All' || r.priority === sevFilter)
    .filter((r) => recStatusFilter === 'All' || r.status === recStatusFilter);

  const handleRescanAnomalies = async () => {
    setErrorMsg(null);
    setSaving(true);
    try {
      const prof = profileDataset(dataset);
      const fresh = detectAnomalies(dataset, prof);
      const others = anomalies.filter((a) => a.datasetId !== dataset.id);
      await onSaveAnomalies([...fresh, ...others]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to re-scan anomalies.');
    } finally {
      setSaving(false);
    }
  };

  const handleRefreshRecommendations = async () => {
    setErrorMsg(null);
    setSaving(true);
    try {
      const prof = profileDataset(dataset);
      const qual = evaluateDataQuality(dataset, prof);
      const fresh = generateDeterministicRecommendations(
        dataset,
        qual,
        kpis,
        anomalies.filter((a) => a.datasetId === dataset.id),
        goals
      );
      const others = recommendations.filter((r) => r.datasetId !== dataset.id);
      await onSaveRecommendations([...fresh, ...others]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate recommendations.');
    } finally {
      setSaving(false);
    }
  };

  const handleExplainAnomaly = async (anom: AnomalyRecord) => {
    setErrorMsg(null);
    setExplainingId(anom.id);
    try {
      const res = await dataraApi.explainAnomaly(workspaceId, anom.id);
      const latestAnomalies = anomaliesRef.current;
      await onSaveAnomalies(
        latestAnomalies.map((a) => (a.id === anom.id ? { ...a, aiExplanation: res.explanation } : a))
      );
      onAiUsageIncrement();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to explain anomaly.');
    } finally {
      setExplainingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Studio Action Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#F8FAFC] border border-slate-200 w-fit">
          <button
            type="button"
            onClick={() => setTab('anomalies')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
              tab === 'anomalies' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Anomaly Detection ({anomalies.filter((a) => a.datasetId === dataset.id).length})
          </button>
          <button
            type="button"
            onClick={() => setTab('recommendations')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
              tab === 'recommendations' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Recommendations ({recommendations.filter((r) => r.datasetId === dataset.id).length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={sevFilter}
            onChange={(e) => setSevFilter(e.target.value as 'All' | SeverityLevel)}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
          >
            <option value="All">All Severities</option>
            <option value="Critical">Critical</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>

          {tab === 'anomalies' ? (
            <>
              <select
                value={anomStatusFilter}
                onChange={(e) => setAnomStatusFilter(e.target.value as 'All' | AnomalyStatus)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                <option value="All">All Statuses</option>
                <option value="New">New</option>
                <option value="In Progress">In Progress</option>
                <option value="Resolved">Resolved</option>
                <option value="Dismissed">Dismissed</option>
              </select>
              {canEdit && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleRescanAnomalies}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Re-Scan Dataset
                </button>
              )}
            </>
          ) : (
            <>
              <select
                value={recStatusFilter}
                onChange={(e) => setRecStatusFilter(e.target.value as 'All' | RecommendationStatus)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                <option value="All">All Statuses</option>
                <option value="New">New</option>
                <option value="In Progress">In Progress</option>
                <option value="Completed">Completed</option>
                <option value="Dismissed">Dismissed</option>
              </select>
              {canEdit && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleRefreshRecommendations}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Generate From Evidence
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {errorMsg && <p className="text-xs text-red-700">{errorMsg}</p>}

      {tab === 'anomalies' ? (
        dsAnomalies.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white p-12 text-center">
            <AlertTriangle className="w-7 h-7 text-slate-400 mx-auto mb-2" />
            <p className="text-sm text-slate-700">No anomalies match the selected filters.</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white divide-y divide-slate-200">
            {dsAnomalies.map((anom) => (
              <div key={anom.id} className="p-5 space-y-3 hover:bg-slate-50/40">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          anom.severity === 'Critical'
                            ? 'text-red-700'
                            : anom.severity === 'High'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        {anom.severity}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="font-mono-tabular text-slate-800">{anom.metricColumn}</span>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-600">{anom.dimensionLabel}</span>
                      <span className="text-slate-300">·</span>
                      <span className="font-mono-tabular font-semibold text-emerald-700">z = {anom.zScore}</span>
                    </div>
                    <h3 className="mt-1 text-sm font-semibold text-slate-900">{anom.title}</h3>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      disabled={!canEdit}
                      value={anom.status}
                      onChange={async (e) => {
                        const nextStatus = e.target.value as AnomalyStatus;
                        setErrorMsg(null);
                        try {
                          await onSaveAnomalies(
                            anomalies.map((a) => (a.id === anom.id ? { ...a, status: nextStatus } : a))
                          );
                        } catch (err) {
                          setErrorMsg(err instanceof Error ? err.message : 'Unable to update anomaly status.');
                        }
                      }}
                      className="rounded-md border border-slate-200 bg-[#F8FAFC] px-2.5 py-1 text-xs text-slate-900 disabled:opacity-50 focus:border-emerald-600 focus:outline-none"
                    >
                      <option value="New">New</option>
                      <option value="In Progress">In Progress</option>
                      <option value="Resolved">Resolved</option>
                      <option value="Dismissed">Dismissed</option>
                    </select>
                    <button
                      type="button"
                      disabled={explainingId === anom.id}
                      onClick={() => handleExplainAnomaly(anom)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 whitespace-nowrap cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      {explainingId === anom.id ? 'Analyzing…' : 'Explain with AI'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onInspectProvenance(anom.provenance)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-emerald-700 cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" /> Trace
                    </button>
                  </div>
                </div>

                <p className="text-xs text-slate-600">{anom.evidence}</p>
                <div className="flex flex-wrap gap-6 text-xs font-mono-tabular text-slate-700">
                  <span>Observed: {formatValue(anom.observedValue, 'number')}</span>
                  <span>Baseline: {formatValue(anom.baselineMean, 'number')}</span>
                  <span>
                    Deviation: {anom.deviationPct >= 0 ? '+' : ''}
                    {anom.deviationPct}%
                  </span>
                  <span>Row #{anom.rowIndex}</span>
                </div>

                {anom.aiExplanation && (
                  <div className="border-t border-slate-200 pt-3 text-xs text-slate-700 leading-relaxed">
                    <span className="text-emerald-700 font-semibold mr-2">AI Interpretation:</span>
                    {anom.aiExplanation}
                  </div>
                )}
              </div>
            ))}
          </div>
        )
      ) : dsRecs.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white p-12 text-center">
          <p className="text-sm text-slate-700">No recommendations match the selected filters.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white divide-y divide-slate-200">
          {dsRecs.map((rec) => (
            <div key={rec.id} className="p-5 space-y-2.5 hover:bg-slate-50/40">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-emerald-700">{rec.priority} Priority</span>
                    <span className="text-slate-300">·</span>
                    <span className="text-slate-600 capitalize">{rec.sourceType}</span>
                    <span className="text-slate-300">·</span>
                    <span className="font-mono-tabular text-slate-800">{rec.relatedMetric}</span>
                  </div>
                  <h3 className="mt-1 text-sm font-semibold text-slate-900">{rec.title}</h3>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <select
                    disabled={!canEdit}
                    value={rec.status}
                    onChange={async (e) => {
                      const nextStatus = e.target.value as RecommendationStatus;
                      setErrorMsg(null);
                      try {
                        await onSaveRecommendations(
                          recommendations.map((r) => (r.id === rec.id ? { ...r, status: nextStatus } : r))
                        );
                      } catch (err) {
                        setErrorMsg(err instanceof Error ? err.message : 'Unable to update recommendation status.');
                      }
                    }}
                    className="rounded-md border border-slate-200 bg-[#F8FAFC] px-2.5 py-1 text-xs text-slate-900 disabled:opacity-50 focus:border-emerald-600 focus:outline-none"
                  >
                    <option value="New">New</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Completed">Completed</option>
                    <option value="Dismissed">Dismissed</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => onInspectProvenance(rec.provenance)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" /> Trace
                  </button>
                </div>
              </div>
              <p className="text-xs text-slate-600">{rec.description}</p>
              <div className="text-xs text-slate-700 pt-1">
                <span className="text-emerald-700 font-semibold">Suggested Action: </span>
                <span>{rec.suggestedAction}</span>
                <span className="mx-2 text-slate-300">·</span>
                <span className="text-slate-500">Evidence: {rec.supportingEvidence}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
