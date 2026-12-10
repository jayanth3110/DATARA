import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, ShieldCheck, TrendingUp, TrendingDown, AlertCircle, X } from 'lucide-react';
import type {
  AggregationType,
  ComparisonResult,
  Dataset,
  GoalPeriod,
  GoalType,
  KPIDefinition,
  KPIGoal,
  ProvenanceRecord,
  ScenarioAssumption,
  WhatIfScenario,
  WorkspaceRole,
} from '../types/datara';
import {
  calculateKPI,
  computeAggregation,
  computeComparison,
  computeForecast,
  computeWhatIfScenario,
  evaluateGoalProgress,
  formatValue,
  makeId,
} from '../engine/analyticsEngine';
import { DataraChart } from '../components/DataraChart';

interface AdvancedAnalyticsViewProps {
  initialTab?: 'forecast' | 'whatif' | 'goals' | 'compare';
  workspaceId: string;
  datasets: Dataset[];
  activeDatasetId: string;
  kpis: KPIDefinition[];
  scenarios: WhatIfScenario[];
  goals: KPIGoal[];
  userRole: WorkspaceRole;
  onSaveKPIs?: (next: KPIDefinition[]) => Promise<void>;
  onSaveScenarios: (next: WhatIfScenario[]) => Promise<void>;
  onSaveGoals: (next: KPIGoal[]) => Promise<void>;
  onInspectProvenance: (prov: ProvenanceRecord) => void;
}

export const AdvancedAnalyticsView: React.FC<AdvancedAnalyticsViewProps> = ({
  initialTab = 'forecast',
  workspaceId,
  datasets,
  activeDatasetId,
  kpis,
  scenarios,
  goals,
  userRole,
  onSaveKPIs,
  onSaveScenarios,
  onSaveGoals,
  onInspectProvenance,
}) => {
  const canEdit = userRole !== 'VIEWER';
  const dataset = datasets.find((d) => d.id === activeDatasetId) ?? datasets[0] ?? null;
  const [tab, setTab] = useState<'forecast' | 'whatif' | 'goals' | 'compare'>(initialTab);

  // Forecast state
  const dateCols = dataset?.columns.filter((c) => c.type === 'date').map((c) => c.name) ?? [];
  const numCols = dataset?.columns.filter((c) => c.type === 'number').map((c) => c.name) ?? [];
  const catCols = dataset?.columns.filter((c) => c.type === 'string').map((c) => c.name) ?? [];
  const [fcDateCol, setFcDateCol] = useState('');
  const [fcMetricCol, setFcMetricCol] = useState('');
  const [fcHorizon, setFcHorizon] = useState(6);

  // What-If state
  type AssumptionDraft = ScenarioAssumption & { filterText?: string };
  const [scenName, setScenName] = useState('');
  const [scenDesc, setScenDesc] = useState('');
  const [assumptions, setAssumptions] = useState<AssumptionDraft[]>([
    { id: makeId('asm'), column: numCols[0] ?? '', adjustmentType: 'percent_change', value: 12, filterText: '' },
  ]);
  const [selectedScenarioId, setSelectedScenarioId] = useState(scenarios[0]?.id ?? '');

  // Goals state
  const [goalName, setGoalName] = useState('');
  const [goalKpiId, setGoalKpiId] = useState('');
  const [goalColAgg, setGoalColAgg] = useState<AggregationType>('sum');
  const [goalType, setGoalType] = useState<GoalType>('target');
  const [goalPeriod, setGoalPeriod] = useState<GoalPeriod>('Quarterly');
  const [goalTarget, setGoalTarget] = useState('');

  // Comparison state
  const [compType, setCompType] = useState<ComparisonResult['type']>('category');
  const [compMetric, setCompMetric] = useState('');
  const [compAgg, setCompAgg] = useState<AggregationType>('sum');
  const [compCol, setCompCol] = useState('');
  const [compValA, setCompValA] = useState('');
  const [compValB, setCompValB] = useState('');
  const [compDatasetB, setCompDatasetB] = useState('');
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    const firstNumCol = dataset?.columns.find((c) => c.type === 'number')?.name ?? '';
    setFcDateCol('');
    setFcMetricCol('');
    setCompMetric('');
    setCompCol('');
    setCompValA('');
    setCompValB('');
    setCompDatasetB('');
    setGoalKpiId('');
    setGoalName('');
    setGoalTarget('');
    setSelectedScenarioId('');
    setActionError(null);
    setAssumptions([
      { id: makeId('asm'), column: firstNumCol, adjustmentType: 'percent_change', value: 12, filterText: '' },
    ]);
  }, [dataset?.id]);

  const forecastOut = useMemo(() => {
    if (!dataset) return { error: 'No dataset selected.' };
    const dCol = fcDateCol || dateCols[0];
    const mCol = fcMetricCol || numCols[0];
    if (!dCol || !mCol) {
      return { error: 'Dataset requires at least one date column and one numeric column for time-series forecasting.' };
    }
    try {
      return { result: computeForecast(dataset, dCol, mCol, fcHorizon) };
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'Unable to generate forecast.' };
    }
  }, [dataset, fcDateCol, fcMetricCol, fcHorizon, dateCols, numCols]);

  const otherDataset = useMemo(
    () => datasets.find((d) => d.id !== dataset?.id) ?? null,
    [datasets, dataset?.id]
  );

  const comparisonOut = useMemo(() => {
    if (!dataset) return null;
    const mCol = compMetric || numCols[0];
    if (!mCol) return null;

    if (compType === 'dataset') {
      const fallbackB = otherDataset?.id ?? '';
      const dsB = datasets.find((d) => d.id === (compDatasetB || fallbackB));
      if (!dsB || dsB.id === dataset.id) return null;
      const metricBExists = dsB.columns.some((c) => c.name === mCol);
      if (!metricBExists) return null;
      return computeComparison({
        datasetA: dataset,
        datasetB: dsB,
        type: 'dataset',
        metricColumn: mCol,
        aggregation: compAgg,
        labelA: dataset.name,
        labelB: dsB.name,
        filtersA: [],
        filtersB: [],
      });
    }

    if (compType === 'actual_vs_forecast' && 'result' in forecastOut && forecastOut.result) {
      const pts = forecastOut.result.points;
      const lastActual = [...pts].reverse().find((p) => !p.isForecast);
      const lastFc = pts[pts.length - 1];
      return computeComparison({
        datasetA: dataset,
        type: 'actual_vs_forecast',
        metricColumn: forecastOut.result.metricColumn,
        aggregation: 'sum',
        labelA: `Actual (${lastActual?.period ?? 'Latest'})`,
        labelB: `Forecast (${lastFc?.period ?? 'Horizon'})`,
        filtersA: [],
        filtersB: [],
        overrideValueB: lastFc?.forecast ?? null,
      });
    }

    const col = compCol || (compType === 'period' ? dateCols[0] : catCols[0]) || dataset.columns[0]?.name;
    const distinctVals = Array.from(
      new Set(dataset.rows.map((r) => String(r[col] ?? '')).filter(Boolean))
    ).sort();
    const valA = compValA || distinctVals[0] || '';
    const valB = compValB || distinctVals[distinctVals.length - 1] || '';

    return computeComparison({
      datasetA: dataset,
      type: compType,
      metricColumn: mCol,
      aggregation: compAgg,
      labelA: `${col}: ${valA}`,
      labelB: `${col}: ${valB}`,
      filtersA: valA ? [{ id: 'fa', column: col, operator: 'eq', value: valA }] : [],
      filtersB: valB ? [{ id: 'fb', column: col, operator: 'eq', value: valB }] : [],
    });
  }, [dataset, datasets, compType, compMetric, compAgg, compCol, compValA, compValB, compDatasetB, numCols, dateCols, catCols, forecastOut]);

  if (!dataset) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-12 text-center shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <p className="text-sm text-slate-700">Select a dataset to access Forecasting, What-If Simulation, Goals, and Comparison Mode.</p>
      </div>
    );
  }

  const dsKpis = kpis.filter((k) => k.datasetId === dataset.id);
  const dsScenarios = scenarios.filter((s) => s.datasetId === dataset.id);
  const activeScenario = dsScenarios.find((s) => s.id === selectedScenarioId) ?? dsScenarios[0] ?? null;
  const dsGoals = goals.filter((g) => g.datasetId === dataset.id);
  const goalColumnCandidates = numCols.length > 0 ? numCols : dataset.columns.map((c) => c.name);
  const defaultGoalSelector =
    dsKpis[0]?.id ?? (goalColumnCandidates[0] ? `col:${goalColumnCandidates[0]}` : '');
  const resolvedGoalSelector =
    goalKpiId &&
    (dsKpis.some((k) => k.id === goalKpiId) ||
      (goalKpiId.startsWith('col:') && dataset.columns.some((c) => `col:${c.name}` === goalKpiId)))
      ? goalKpiId
      : defaultGoalSelector;

  const currentGoalBaseline = (() => {
    if (!resolvedGoalSelector) return null;
    if (resolvedGoalSelector.startsWith('col:')) {
      const colName = resolvedGoalSelector.slice(4);
      const colMeta = dataset.columns.find((c) => c.name === colName);
      const effectiveAgg = colMeta?.type === 'number' ? goalColAgg : 'count';
      return computeAggregation(dataset, { metricColumn: colName, aggregation: effectiveAgg }).value;
    }
    const existing = dsKpis.find((k) => k.id === resolvedGoalSelector);
    return existing ? calculateKPI(dataset, existing).value : null;
  })();

  const handleRunScenario = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scenName.trim() || assumptions.length === 0) return;
    setActionError(null);
    setSaving(true);
    try {
      const validAssumptions: ScenarioAssumption[] = assumptions.map((a) => {
        const rawFilter = (a.filterText ?? '').trim();
        let filterColumn = a.filterColumn;
        let filterValue = a.filterValue;
        if (rawFilter) {
          const eqIdx = rawFilter.indexOf('=');
          if (eqIdx > 0) {
            filterColumn = rawFilter.slice(0, eqIdx).trim();
            filterValue = rawFilter.slice(eqIdx + 1).trim();
          } else {
            filterColumn = undefined;
            filterValue = undefined;
          }
        } else {
          filterColumn = undefined;
          filterValue = undefined;
        }
        return {
          id: a.id,
          column: a.column || numCols[0] || dataset.columns[0].name,
          adjustmentType: a.adjustmentType,
          value: Number.isFinite(a.value) ? a.value : 0,
          filterColumn,
          filterValue,
        };
      });
      const created = computeWhatIfScenario(
        dataset,
        kpis,
        scenName.trim(),
        scenDesc.trim() || 'Hypothetical executive scenario simulation',
        validAssumptions
      );
      await onSaveScenarios([created, ...scenarios]);
      setSelectedScenarioId(created.id);
      setScenName('');
      setScenDesc('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to save scenario.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetNum = Number(goalTarget);
    if (!goalName.trim() || !resolvedGoalSelector || !Number.isFinite(targetNum)) return;
    setActionError(null);
    setSaving(true);
    try {
      let chosenKpi = dsKpis.find((k) => k.id === resolvedGoalSelector);
      if (!chosenKpi && resolvedGoalSelector.startsWith('col:')) {
        const colName = resolvedGoalSelector.slice(4);
        const colMeta = dataset.columns.find((c) => c.name === colName);
        const effectiveAgg: AggregationType = colMeta?.type === 'number' ? goalColAgg : 'count';
        const now = new Date().toISOString();
        chosenKpi = {
          id: makeId('kpi'),
          workspaceId,
          datasetId: dataset.id,
          name: `${effectiveAgg === 'avg' ? 'Average' : effectiveAgg === 'sum' ? 'Total' : effectiveAgg.toUpperCase()} ${colName}`,
          description: `${effectiveAgg.toUpperCase()} of ${colName}`,
          metricColumn: colName,
          aggregation: effectiveAgg,
          filters: [],
          format: /revenue|sales|cost|price|profit|amount/i.test(colName)
            ? 'currency'
            : /pct|rate|margin|percent|churn/i.test(colName)
              ? 'percent'
              : 'number',
          createdAt: now,
          updatedAt: now,
        };
        if (onSaveKPIs) {
          await onSaveKPIs([chosenKpi, ...kpis]);
        }
      }
      if (!chosenKpi) return;

      const evaluated = evaluateGoalProgress(dataset, chosenKpi, {
        id: makeId('goal'),
        workspaceId,
        datasetId: dataset.id,
        kpiId: chosenKpi.id,
        name: goalName.trim(),
        goalType,
        period: goalPeriod,
        targetValue: targetNum,
        createdAt: new Date().toISOString(),
      });
      await onSaveGoals([evaluated, ...goals]);
      setGoalName('');
      setGoalTarget('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to create KPI goal.');
    } finally {
      setSaving(false);
    }
  };

  const distinctCompOptions = (() => {
    const col = compCol || (compType === 'period' ? dateCols[0] : catCols[0]) || dataset.columns[0]?.name;
    return Array.from(new Set(dataset.rows.map((r) => String(r[col] ?? '')).filter(Boolean))).sort();
  })();

  return (
    <div className="space-y-6">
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
      <div className="border-b border-slate-200 pb-4">
        <div className="flex flex-wrap items-center gap-0.5 p-0.5 rounded-md bg-[#F8FAFC] border border-slate-200 w-fit">
          {(
            [
              ['forecast', 'Forecasting'],
              ['whatif', 'What-If Simulator'],
              ['goals', 'KPI Goals & Alerts'],
              ['compare', 'Comparison Mode'],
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
      </div>

      {/* FORECASTING */}
      {tab === 'forecast' && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white divide-y divide-slate-200">
          <div className="bg-[#F8FAFC] p-5 grid grid-cols-1 sm:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Time Dimension</label>
              <select
                value={fcDateCol || dateCols[0] || ''}
                onChange={(e) => setFcDateCol(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                {dateCols.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Numeric Metric</label>
              <select
                value={fcMetricCol || numCols[0] || ''}
                onChange={(e) => setFcMetricCol(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                {numCols.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Horizon</label>
              <select
                value={fcHorizon}
                onChange={(e) => setFcHorizon(Number(e.target.value))}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                <option value={3}>3 Periods</option>
                <option value={6}>6 Periods</option>
                <option value={9}>9 Periods</option>
                <option value={12}>12 Periods</option>
              </select>
            </div>
            <div className="flex items-end justify-end">
              {'result' in forecastOut && forecastOut.result && (
                <button
                  type="button"
                  onClick={() => onInspectProvenance(forecastOut.result.provenance)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" /> Trace Method
                </button>
              )}
            </div>
          </div>

          {'error' in forecastOut ? (
            <div className="p-6 text-xs text-amber-800 bg-amber-50">{forecastOut.error}</div>
          ) : (
            <div className="divide-y divide-slate-200">
              <div className="p-5 sm:p-6 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-medium text-emerald-700">{forecastOut.result.method}</span>
                    <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                      {forecastOut.result.metricColumn} Projection ({forecastOut.result.horizon} Periods)
                    </h3>
                  </div>
                  <div className="flex items-center gap-5 text-xs font-mono-tabular text-slate-600">
                    <span>R² Fit: {forecastOut.result.rSquared}</span>
                    <span>
                      Slope: {forecastOut.result.slope >= 0 ? '+' : ''}
                      {forecastOut.result.slope}/period
                    </span>
                  </div>
                </div>

                <DataraChart type="forecast" forecastPoints={forecastOut.result.points} format="compact" height={270} />

                <p className="text-xs text-slate-600">{forecastOut.result.summaryText}</p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] text-slate-500 border-b border-slate-200 text-[11px]">
                    <tr>
                      <th className="px-5 py-2.5 font-medium">Period</th>
                      <th className="px-3 py-2.5 font-medium">Series</th>
                      <th className="px-3 py-2.5 text-right font-medium">Value</th>
                      <th className="px-3 py-2.5 text-right font-medium">Lower 95%</th>
                      <th className="px-5 py-2.5 text-right font-medium">Upper 95%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 font-mono-tabular">
                    {forecastOut.result.points.slice(-10).map((pt) => (
                      <tr key={pt.period} className={pt.isForecast ? 'bg-emerald-50/40' : 'hover:bg-slate-50/70'}>
                        <td className="px-5 py-2 text-slate-900">{pt.period}</td>
                        <td className={`px-3 py-2 font-sans ${pt.isForecast ? 'text-emerald-700 font-medium' : 'text-slate-600'}`}>
                          {pt.isForecast ? 'Forecast' : 'Historical Actual'}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-900">
                          {formatValue(pt.actual ?? pt.forecast, 'compact')}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-600">
                          {pt.lowerBound !== null ? formatValue(pt.lowerBound, 'compact') : '—'}
                        </td>
                        <td className="px-5 py-2 text-right text-slate-600">
                          {pt.upperBound !== null ? formatValue(pt.upperBound, 'compact') : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* WHAT-IF SIMULATOR */}
      {tab === 'whatif' && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <form onSubmit={handleRunScenario} className="lg:col-span-5 bg-[#F8FAFC] p-5 space-y-4">
            <div>
              <span className="text-xs font-medium text-emerald-700">Hypothetical Scenario Builder</span>
              <h3 className="text-base font-semibold text-slate-900 mt-0.5">Configure Assumptions</h3>
              <p className="text-xs text-slate-600 mt-1">
                Simulations evaluate deterministic KPI changes without altering your source dataset.
              </p>
            </div>

            <div>
              <label className="block text-xs text-slate-600 mb-1">Scenario Name</label>
              <input
                type="text"
                required
                placeholder="e.g., Q4 Pricing +10% & Churn -15%"
                value={scenName}
                onChange={(e) => setScenName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-800">Input Variable Adjustments</span>
                <button
                  type="button"
                  onClick={() =>
                    setAssumptions((prev) => [
                      ...prev,
                      { id: makeId('asm'), column: numCols[0] ?? '', adjustmentType: 'percent_change', value: 5, filterText: '' },
                    ])
                  }
                  className="text-xs font-medium text-emerald-700 hover:underline"
                >
                  + Add Variable
                </button>
              </div>
              {assumptions.map((asm, idx) => (
                <div key={asm.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={asm.column || numCols[0] || ''}
                      onChange={(e) =>
                        setAssumptions((prev) =>
                          prev.map((a, i) => (i === idx ? { ...a, column: e.target.value } : a))
                        )
                      }
                      className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                    >
                      {numCols.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <select
                      value={asm.adjustmentType}
                      onChange={(e) =>
                        setAssumptions((prev) =>
                          prev.map((a, i) =>
                            i === idx ? { ...a, adjustmentType: e.target.value as ScenarioAssumption['adjustmentType'] } : a
                          )
                        )
                      }
                      className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                    >
                      <option value="percent_change">% Change</option>
                      <option value="fixed_delta">Fixed Delta (+/-)</option>
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      step="0.5"
                      value={asm.value}
                      onChange={(e) =>
                        setAssumptions((prev) =>
                          prev.map((a, i) => (i === idx ? { ...a, value: Number(e.target.value) } : a))
                        )
                      }
                      className="w-24 rounded border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono-tabular text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                    <input
                      type="text"
                      placeholder="Optional segment filter (col=val)"
                      value={asm.filterText ?? (asm.filterColumn && asm.filterValue ? `${asm.filterColumn}=${asm.filterValue}` : '')}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setAssumptions((prev) =>
                          prev.map((a, i) => (i === idx ? { ...a, filterText: raw } : a))
                        );
                      }}
                      className="flex-1 rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                    />
                    {assumptions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setAssumptions((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <button
              type="submit"
              disabled={!canEdit || saving}
              className="w-full px-4 py-2.5 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              {saving ? 'Running Scenario…' : 'Run & Save Hypothetical Scenario'}
            </button>
          </form>

          <div className="lg:col-span-7 divide-y divide-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-3 p-5 bg-white">
              <div>
                <span className="text-xs font-medium text-emerald-700">Saved Scenarios ({dsScenarios.length})</span>
                <h3 className="text-base font-semibold text-slate-900">
                  {activeScenario ? activeScenario.name : 'No Saved Scenarios'}
                </h3>
              </div>
              {dsScenarios.length > 0 && (
                <div className="flex items-center gap-2">
                  <select
                    value={activeScenario?.id ?? ''}
                    onChange={(e) => setSelectedScenarioId(e.target.value)}
                    className="rounded-md border border-slate-200 bg-[#F8FAFC] px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                  >
                    {dsScenarios.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  {canEdit && activeScenario && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={async () => {
                        setActionError(null);
                        setSaving(true);
                        try {
                          await onSaveScenarios(scenarios.filter((s) => s.id !== activeScenario.id));
                        } catch (err) {
                          setActionError(err instanceof Error ? err.message : 'Unable to delete scenario.');
                        } finally {
                          setSaving(false);
                        }
                      }}
                      className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-40 cursor-pointer"
                      title="Delete scenario"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {activeScenario ? (
              <div>
                <div className="px-5 py-2.5 bg-[#F8FAFC] text-xs text-slate-600 flex items-center justify-between border-b border-slate-200">
                  <span>Hypothetical scenario · Source data untouched</span>
                  <button
                    type="button"
                    onClick={() => onInspectProvenance(activeScenario.provenance)}
                    className="font-medium text-emerald-700 hover:underline cursor-pointer"
                  >
                    Trace
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-white text-slate-500 border-b border-slate-200 text-[11px]">
                      <tr>
                        <th className="px-5 py-2.5 font-medium">KPI</th>
                        <th className="px-3 py-2.5 text-right font-medium">Actual</th>
                        <th className="px-3 py-2.5 text-right font-medium">Scenario</th>
                        <th className="px-3 py-2.5 text-right font-medium">Abs. Change</th>
                        <th className="px-5 py-2.5 text-right font-medium">% Change</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-mono-tabular">
                      {activeScenario.results.map((r) => (
                        <tr key={r.kpiId} className="hover:bg-slate-50/70">
                          <td className="px-5 py-2.5 font-sans font-medium text-slate-900">{r.kpiName}</td>
                          <td className="px-3 py-2.5 text-right text-slate-700">
                            {formatValue(r.actualValue, r.format)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-medium text-emerald-700">
                            {formatValue(r.scenarioValue, r.format)}
                          </td>
                          <td className="px-3 py-2.5 text-right text-slate-900">
                            {r.absoluteChange >= 0 ? '+' : ''}
                            {formatValue(r.absoluteChange, r.format)}
                          </td>
                          <td
                            className={`px-5 py-2.5 text-right font-medium ${
                              r.percentageChange >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {r.percentageChange >= 0 ? '+' : ''}
                            {r.percentageChange.toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <p className="p-6 text-xs text-slate-500">Create a scenario on the left to compare hypothetical outcomes.</p>
            )}
          </div>
        </div>
      )}

      {/* KPI GOALS & ALERTS */}
      {tab === 'goals' && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <form onSubmit={handleCreateGoal} className="lg:col-span-4 bg-[#F8FAFC] p-5 space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">Create KPI Goal</h3>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Goal Title</label>
              <input
                type="text"
                required
                placeholder="e.g., Q4 Revenue Target"
                value={goalName}
                onChange={(e) => setGoalName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">KPI / Metric Column</label>
              <select
                value={resolvedGoalSelector}
                onChange={(e) => setGoalKpiId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
              >
                {dsKpis.length > 0 && (
                  <optgroup label="Defined KPIs">
                    {dsKpis.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name} ({k.metricColumn})
                      </option>
                    ))}
                  </optgroup>
                )}
                {goalColumnCandidates.length > 0 && (
                  <optgroup label="Dataset Columns">
                    {goalColumnCandidates.map((col) => (
                      <option key={`col:${col}`} value={`col:${col}`}>
                        {col} (Column)
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
            {resolvedGoalSelector.startsWith('col:') && (
              <div>
                <label className="block text-xs text-slate-600 mb-1">Column Aggregation</label>
                <select
                  value={goalColAgg}
                  onChange={(e) => setGoalColAgg(e.target.value as AggregationType)}
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
                >
                  <option value="sum">Sum</option>
                  <option value="avg">Average</option>
                  <option value="median">Median</option>
                  <option value="count">Count</option>
                  <option value="min">Minimum</option>
                  <option value="max">Maximum</option>
                </select>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Goal Type</label>
                <select
                  value={goalType}
                  onChange={(e) => setGoalType(e.target.value as GoalType)}
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
                >
                  <option value="target">Target</option>
                  <option value="minimum">Minimum Floor</option>
                  <option value="maximum">Maximum Cap</option>
                  <option value="growth">Growth</option>
                  <option value="percentage">Percentage</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Period</label>
                <select
                  value={goalPeriod}
                  onChange={(e) => setGoalPeriod(e.target.value as GoalPeriod)}
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
                >
                  <option value="Daily">Daily</option>
                  <option value="Weekly">Weekly</option>
                  <option value="Monthly">Monthly</option>
                  <option value="Quarterly">Quarterly</option>
                  <option value="Yearly">Yearly</option>
                </select>
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs text-slate-600">Target Numeric Value</label>
                {currentGoalBaseline !== null && (
                  <span className="text-[11px] font-mono-tabular font-medium text-emerald-700">
                    Current: {formatValue(currentGoalBaseline, 'compact')}
                  </span>
                )}
              </div>
              <input
                type="number"
                step="any"
                required
                placeholder="e.g., 12000000"
                value={goalTarget}
                onChange={(e) => setGoalTarget(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-mono-tabular text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={!canEdit || !resolvedGoalSelector || saving}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> {saving ? 'Saving…' : 'Add Goal'}
            </button>
          </form>

          <div className="lg:col-span-8 divide-y divide-slate-200">
            {dsGoals.length === 0 ? (
              <div className="p-12 text-center text-xs text-slate-500">
                No KPI goals configured for {dataset.name}.
              </div>
            ) : (
              dsGoals.map((g) => (
                <div key={g.id} className="p-5 space-y-3 hover:bg-slate-50/40">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="text-xs text-slate-500">
                        {g.period} · {g.goalType} ·{' '}
                        <span
                          className={
                            g.status === 'Achieved' || g.status === 'On Track'
                              ? 'text-emerald-700 font-semibold'
                              : g.status === 'At Risk'
                                ? 'text-red-700 font-semibold'
                                : 'text-amber-700 font-semibold'
                          }
                        >
                          {g.status}
                        </span>
                      </div>
                      <h4 className="text-sm font-semibold text-slate-900 mt-0.5">{g.name}</h4>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onInspectProvenance(g.provenance)}
                        className="text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
                      >
                        Trace
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={async () => {
                            setActionError(null);
                            setSaving(true);
                            try {
                              await onSaveGoals(goals.filter((item) => item.id !== g.id));
                            } catch (err) {
                              setActionError(err instanceof Error ? err.message : 'Unable to delete KPI goal.');
                            } finally {
                              setSaving(false);
                            }
                          }}
                          className="text-slate-400 hover:text-red-600 disabled:opacity-40 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${g.status === 'At Risk' ? 'bg-red-500' : 'bg-emerald-600'}`}
                      style={{ width: `${Math.min(100, g.achievementPct)}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap justify-between text-xs font-mono-tabular text-slate-700">
                    <span>Actual: {formatValue(g.currentValue, 'compact')}</span>
                    <span>Target: {formatValue(g.targetValue, 'compact')}</span>
                    <span>
                      Variance: {g.variance >= 0 ? '+' : ''}
                      {formatValue(g.variance, 'compact')}
                    </span>
                    <span className="font-semibold text-emerald-700">Achievement: {g.achievementPct}%</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* COMPARISON MODE */}
      {tab === 'compare' && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white divide-y divide-slate-200">
          <div className="bg-[#F8FAFC] p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Comparison Type</label>
              <select
                value={compType}
                onChange={(e) => setCompType(e.target.value as ComparisonResult['type'])}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                <option value="category">Category vs Category</option>
                <option value="period">Period vs Period</option>
                <option value="segment">Segment vs Segment</option>
                <option value="dataset">Dataset vs Dataset</option>
                <option value="actual_vs_forecast">Actual vs Forecast</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Metric Column</label>
              <select
                value={compMetric || numCols[0] || ''}
                onChange={(e) => setCompMetric(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                {numCols.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Aggregation</label>
              <select
                value={compAgg}
                onChange={(e) => setCompAgg(e.target.value as AggregationType)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                <option value="sum">Sum</option>
                <option value="avg">Average</option>
                <option value="median">Median</option>
                <option value="count">Count</option>
              </select>
            </div>

            {compType === 'dataset' ? (
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Compare Against Dataset</label>
                <select
                  value={compDatasetB || otherDataset?.id || ''}
                  onChange={(e) => setCompDatasetB(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                >
                  {datasets.filter((d) => d.id !== dataset.id).length === 0 ? (
                    <option value="">No other datasets in workspace</option>
                  ) : (
                    datasets
                      .filter((d) => d.id !== dataset.id)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))
                  )}
                </select>
              </div>
            ) : compType !== 'actual_vs_forecast' ? (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Dimension &amp; Group A</label>
                  <div className="flex gap-1.5">
                    <select
                      value={compCol || (compType === 'period' ? dateCols[0] : catCols[0]) || ''}
                      onChange={(e) => {
                        setCompCol(e.target.value);
                        setCompValA('');
                        setCompValB('');
                      }}
                      className="w-1/2 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                    >
                      {dataset.columns.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={compValA || distinctCompOptions[0] || ''}
                      onChange={(e) => setCompValA(e.target.value)}
                      className="w-1/2 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                    >
                      {distinctCompOptions.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Group B</label>
                  <select
                    value={compValB || distinctCompOptions[distinctCompOptions.length - 1] || ''}
                    onChange={(e) => setCompValB(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                  >
                    {distinctCompOptions.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            ) : null}
          </div>

          {comparisonOut ? (
            <div className="divide-y divide-slate-200">
              <div className="flex items-center justify-between px-5 py-3.5">
                <h3 className="text-sm font-semibold text-slate-900">{comparisonOut.title}</h3>
                <button
                  type="button"
                  onClick={() => onInspectProvenance(comparisonOut.provenance)}
                  className="text-xs font-medium text-emerald-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" /> Trace
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
                <div className="p-5">
                  <div className="text-xs text-slate-500">{comparisonOut.labelA}</div>
                  <div className="mt-1.5 text-2xl font-semibold font-mono-tabular text-slate-900">
                    {formatValue(comparisonOut.valueA, 'compact')}
                  </div>
                </div>
                <div className="p-5">
                  <div className="text-xs text-slate-500">{comparisonOut.labelB}</div>
                  <div className="mt-1.5 text-2xl font-semibold font-mono-tabular text-emerald-700">
                    {formatValue(comparisonOut.valueB, 'compact')}
                  </div>
                </div>
                <div className="p-5">
                  <div className="text-xs text-slate-500">Absolute Change (B − A)</div>
                  <div className="mt-1.5 text-2xl font-semibold font-mono-tabular text-slate-900">
                    {comparisonOut.absoluteChange !== null
                      ? `${comparisonOut.absoluteChange >= 0 ? '+' : ''}${formatValue(comparisonOut.absoluteChange, 'compact')}`
                      : '—'}
                  </div>
                </div>
                <div className="p-5">
                  <div className="text-xs text-slate-500">Percentage Change</div>
                  <div
                    className={`mt-1.5 text-2xl font-semibold font-mono-tabular inline-flex items-center gap-1.5 ${
                      (comparisonOut.percentageChange ?? 0) >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {comparisonOut.direction === 'up' && <TrendingUp className="w-5 h-5" />}
                    {comparisonOut.direction === 'down' && <TrendingDown className="w-5 h-5" />}
                    {comparisonOut.percentageChange !== null
                      ? `${comparisonOut.percentageChange >= 0 ? '+' : ''}${comparisonOut.percentageChange.toFixed(1)}%`
                      : 'N/A'}
                  </div>
                </div>
              </div>
              <p className="px-5 py-3 text-xs text-slate-600 bg-[#F8FAFC]">{comparisonOut.context}</p>
            </div>
          ) : (
            <div className="p-8 text-xs text-amber-800 bg-amber-50">
              {compType === 'dataset' && datasets.length < 2
                ? 'Import or select a second dataset to run cross-dataset comparisons.'
                : 'Selected datasets or columns are incompatible for comparison. Ensure both share the selected numeric metric.'}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
