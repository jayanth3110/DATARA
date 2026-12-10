import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { AggregationType, Dataset, KPIDefinition, KPIGoal, ProvenanceRecord, ValueFormat, WorkspaceRole } from '../types/datara';
import { calculateKPI, formatValue, makeId } from '../engine/analyticsEngine';
import { KpiTile } from '../components/KpiTile';

interface KPIEngineViewProps {
  datasets: Dataset[];
  activeDatasetId: string;
  kpis: KPIDefinition[];
  goals?: KPIGoal[];
  workspaceId: string;
  userRole: WorkspaceRole;
  onSaveKPIs: (next: KPIDefinition[]) => Promise<void>;
  onInspectProvenance: (prov: ProvenanceRecord) => void;
}

export const KPIEngineView: React.FC<KPIEngineViewProps> = ({
  datasets,
  activeDatasetId,
  kpis,
  goals = [],
  workspaceId,
  userRole,
  onSaveKPIs,
  onInspectProvenance,
}) => {
  const canEdit = userRole !== 'VIEWER';
  const activeDataset = datasets.find((d) => d.id === activeDatasetId) ?? datasets[0] ?? null;

  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [metricCol, setMetricCol] = useState('');
  const [agg, setAgg] = useState<AggregationType>('sum');
  const [dimCol, setDimCol] = useState('');
  const [format, setFormat] = useState<ValueFormat>('number');
  const [filterCol, setFilterCol] = useState('');
  const [filterVal, setFilterVal] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setMetricCol('');
    setDimCol('');
    setFilterCol('');
    setFilterVal('');
    setErrorMsg(null);
    setSaving(false);
  }, [activeDatasetId, workspaceId]);

  if (!activeDataset) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-12 text-center">
        <p className="text-sm text-slate-600">Import a dataset first to define deterministic KPIs.</p>
      </div>
    );
  }

  const numericCols = activeDataset.columns.filter((c) => c.type === 'number');
  const effectiveMetric = metricCol || numericCols[0]?.name || activeDataset.columns[0]?.name || '';
  const dsKpis = kpis.filter((k) => k.datasetId === activeDataset.id);

  const handleCreateKPI = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!name.trim() || !effectiveMetric) {
      setErrorMsg('KPI name and metric column are required.');
      return;
    }
    const metricMeta = activeDataset.columns.find((c) => c.name === effectiveMetric);
    if (metricMeta?.type !== 'number' && !['count', 'distinct_count'].includes(agg)) {
      setErrorMsg(`Aggregation "${agg}" requires a numeric column. Select Count or Distinct Count for ${metricMeta?.type} columns.`);
      return;
    }

    const now = new Date().toISOString();
    const newKpi: KPIDefinition = {
      id: makeId('kpi'),
      workspaceId,
      datasetId: activeDataset.id,
      name: name.trim(),
      description: description.trim() || `${agg.toUpperCase()} of ${effectiveMetric}`,
      metricColumn: effectiveMetric,
      aggregation: agg,
      dimensionColumn: dimCol || undefined,
      filters:
        filterCol && filterVal
          ? [{ id: makeId('flt'), column: filterCol, operator: 'eq', value: filterVal }]
          : [],
      format,
      createdAt: now,
      updatedAt: now,
    };

    setSaving(true);
    try {
      await onSaveKPIs([newKpi, ...kpis]);
      setName('');
      setDescription('');
      setShowForm(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save KPI definition.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <p className="text-xs font-medium text-emerald-700">{activeDataset.name}</p>
          <h2 className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900">
            Deterministic KPI Engine ({dsKpis.length})
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            All metrics execute deterministically with formula provenance and segment breakdowns.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => setShowForm((s) => !s)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {showForm ? 'Close Builder' : 'Define KPI'}
          </button>
        )}
      </div>

      {showForm && (
        <form onSubmit={handleCreateKPI} className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-5 space-y-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700">New KPI Definition</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">KPI Name</label>
              <input
                type="text"
                required
                placeholder="e.g., Enterprise Net Revenue"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Metric Column</label>
              <select
                value={effectiveMetric}
                onChange={(e) => setMetricCol(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                {activeDataset.columns.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} ({c.type})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Aggregation</label>
              <select
                value={agg}
                onChange={(e) => setAgg(e.target.value as AggregationType)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                <option value="sum">Sum</option>
                <option value="avg">Average</option>
                <option value="median">Median</option>
                <option value="count">Count</option>
                <option value="distinct_count">Distinct Count</option>
                <option value="min">Minimum</option>
                <option value="max">Maximum</option>
                <option value="stddev">Standard Deviation</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Breakdown Dimension</label>
              <select
                value={dimCol}
                onChange={(e) => setDimCol(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                <option value="">None</option>
                {activeDataset.columns.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Display Format</label>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as ValueFormat)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                <option value="number">Number</option>
                <option value="currency">Currency ($)</option>
                <option value="percent">Percentage (%)</option>
                <option value="compact">Compact (1.2M)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Filter (Column = Value)</label>
              <div className="flex gap-2">
                <select
                  value={filterCol}
                  onChange={(e) => setFilterCol(e.target.value)}
                  className="w-1/2 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900"
                >
                  <option value="">No Filter</option>
                  {activeDataset.columns.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Value"
                  value={filterVal}
                  onChange={(e) => setFilterVal(e.target.value)}
                  className="w-1/2 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900"
                />
              </div>
            </div>
          </div>

          {errorMsg && <p className="text-xs text-red-700">{errorMsg}</p>}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900 cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="px-3.5 py-1.5 text-xs font-semibold rounded-md bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer">
              {saving ? 'Saving…' : 'Save KPI'}
            </button>
          </div>
        </form>
      )}

      {!showForm && errorMsg && (
        <p className="text-xs text-red-700">{errorMsg}</p>
      )}

      {dsKpis.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white p-12 text-center">
          <p className="text-sm text-slate-900">No KPIs defined for {activeDataset.name} yet.</p>
          <p className="mt-1 text-xs text-slate-500">Create your first KPI above to track verified business metrics.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {dsKpis.map((kpi, idx) => {
            const res = calculateKPI(activeDataset, kpi);
            const matchingGoal = goals.find((g) => g.kpiId === kpi.id && g.datasetId === activeDataset.id);
            return (
              <KpiTile
                key={kpi.id}
                index={idx}
                label={kpi.name}
                subtitle={`${kpi.aggregation.toUpperCase()}(${kpi.metricColumn})${kpi.filters.length > 0 ? ' · Filtered' : ''}`}
                value={res.value}
                format={(n) => formatValue(n, kpi.format)}
                deltaPct={res.growthPct}
                provenance={res.provenance}
                onInspectProvenance={onInspectProvenance}
                footerMeta={`${res.provenance.rowsConsidered} rows`}
                goal={
                  matchingGoal
                    ? {
                        targetLabel: formatValue(matchingGoal.targetValue, kpi.format),
                        achievementPct: matchingGoal.achievementPct,
                        statusLabel: matchingGoal.status,
                      }
                    : undefined
                }
                actions={
                  canEdit ? (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={async () => {
                        setErrorMsg(null);
                        setSaving(true);
                        try {
                          await onSaveKPIs(kpis.filter((k) => k.id !== kpi.id));
                        } catch (err) {
                          setErrorMsg(err instanceof Error ? err.message : 'Unable to delete KPI.');
                        } finally {
                          setSaving(false);
                        }
                      }}
                      className="p-1 rounded text-slate-400 hover:text-red-600 disabled:opacity-40 cursor-pointer"
                      title="Delete KPI"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  ) : undefined
                }
              >
                <p className="mt-2 text-xs text-slate-500">{kpi.description}</p>
                {res.breakdown && res.breakdown.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-1">
                    <div className="text-[11px] font-medium text-slate-500">Top {kpi.dimensionColumn}</div>
                    {res.breakdown.slice(0, 3).map((b) => (
                      <div key={b.label} className="flex justify-between text-xs">
                        <span className="text-slate-700 truncate">{b.label}</span>
                        <span className="font-mono-tabular font-medium text-slate-900">{formatValue(b.value, kpi.format)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </KpiTile>
            );
          })}
        </div>
      )}
    </div>
  );
};
