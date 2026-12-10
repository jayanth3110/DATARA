import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import type { Dataset, ProvenanceRecord, SeverityLevel } from '../types/datara';
import {
  buildProvenance,
  computeCorrelationMatrix,
  evaluateDataQuality,
  formatValue,
  profileDataset,
} from '../engine/analyticsEngine';
import { DataraChart } from '../components/DataraChart';

interface ProfilingQualityViewProps {
  dataset: Dataset | null;
  onNavigateToCleaning: () => void;
  onInspectProvenance: (prov: ProvenanceRecord) => void;
}

export const ProfilingQualityView: React.FC<ProfilingQualityViewProps> = ({
  dataset,
  onNavigateToCleaning,
  onInspectProvenance,
}) => {
  const [severityFilter, setSeverityFilter] = useState<'All' | SeverityLevel>('All');
  const [selectedColName, setSelectedColName] = useState<string>('');
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);

  useEffect(() => {
    setSelectedColName('');
    setDismissedIds([]);
    setSeverityFilter('All');
  }, [dataset?.id]);

  const profile = useMemo(() => (dataset ? profileDataset(dataset) : null), [dataset]);
  const quality = useMemo(() => (dataset && profile ? evaluateDataQuality(dataset, profile) : null), [dataset, profile]);
  const correlation = useMemo(() => (dataset ? computeCorrelationMatrix(dataset) : null), [dataset]);

  if (!dataset || !profile || !quality) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-12 text-center">
        <p className="text-sm text-slate-600">Select or import a dataset to inspect profiling and quality metrics.</p>
      </div>
    );
  }

  const activeCol = profile.columns.find((c) => c.name === selectedColName) ?? profile.columns[0];
  const visibleIssues = quality.issues
    .filter((i) => !dismissedIds.includes(i.id))
    .filter((i) => severityFilter === 'All' || i.severity === severityFilter);

  const scoreColor =
    quality.overallScore >= 90 ? 'text-emerald-700' : quality.overallScore >= 75 ? 'text-emerald-600' : 'text-red-600';

  return (
    <div className="space-y-6">
      {/* Unified Hairline Health & Dimension Strip */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="lg:col-span-4 p-5 flex flex-col justify-between bg-[#F8FAFC]">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-600">Overall Quality Index</span>
              <button
                type="button"
                onClick={() =>
                  onInspectProvenance(
                    buildProvenance({
                      dataset,
                      sourceColumns: dataset.columns.map((c) => c.name),
                      operation: '5-Dimension Quality Evaluation',
                      formula: quality.formulaDescription,
                      rowsConsidered: dataset.rows.length,
                      evidenceSummary: `Score ${quality.overallScore}% across ${quality.issues.length} detected issues`,
                    })
                  )
                }
                className="text-xs font-medium text-emerald-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" /> Trace
              </button>
            </div>
            <div className={`mt-2 text-4xl font-semibold font-mono-tabular ${scoreColor}`}>{quality.overallScore}%</div>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">{quality.formulaDescription}</p>
          </div>
          <div className="mt-5 pt-3 border-t border-slate-200 flex items-center justify-between text-xs">
            <span className="text-slate-500">{visibleIssues.length} active findings</span>
            <button
              type="button"
              onClick={onNavigateToCleaning}
              className="inline-flex items-center gap-1 text-emerald-700 font-semibold hover:underline cursor-pointer"
            >
              Open Cleaning Studio <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="lg:col-span-8 divide-y divide-slate-200">
          <div className="p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3.5">
              5-Dimension Breakdown
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
              {quality.dimensions.map((d) => (
                <div key={d.key} className="space-y-1.5">
                  <div className="text-xs text-slate-600 truncate">{d.label}</div>
                  <div className="text-xl font-semibold font-mono-tabular text-slate-900">{d.score}%</div>
                  <div className="h-1 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-emerald-600"
                      style={{ width: `${Math.min(100, d.score)}%` }}
                    />
                  </div>
                  <div className="text-[11px] font-mono-tabular text-slate-400">wt {Math.round(d.weight * 100)}%</div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-6 divide-x divide-slate-200 text-xs">
            {[
              { label: 'Rows', val: profile.rowCount.toLocaleString(), tone: 'text-slate-900' },
              { label: 'Columns', val: profile.columnCount, tone: 'text-slate-900' },
              { label: 'Missing Cells', val: profile.missingValues.toLocaleString(), tone: 'text-amber-700' },
              { label: 'Duplicates', val: profile.duplicateRows.toLocaleString(), tone: 'text-amber-700' },
              { label: 'Numeric', val: profile.numericColumnCount, tone: 'text-slate-900' },
              { label: 'Date / Text', val: `${profile.dateColumnCount} / ${profile.textColumnCount}`, tone: 'text-slate-900' },
            ].map((item) => (
              <div key={item.label} className="px-4 py-3">
                <span className="text-[11px] text-slate-500 block">{item.label}</span>
                <span className={`font-mono-tabular text-sm font-semibold ${item.tone}`}>{item.val}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Quality Issues */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white divide-y divide-slate-200">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3 bg-[#F8FAFC]">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Detected Quality Issues</h3>
            <p className="text-[11px] text-slate-500">Every finding is calculated directly from dataset cells.</p>
          </div>
          <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-white border border-slate-200">
            {(['All', 'Critical', 'High', 'Medium', 'Low'] as const).map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverityFilter(sev)}
                className={`px-2.5 py-1 text-xs rounded transition-colors cursor-pointer ${
                  severityFilter === sev ? 'bg-slate-900 text-white font-medium' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {sev}
              </button>
            ))}
          </div>
        </div>

        {visibleIssues.length === 0 ? (
          <div className="py-8 text-center text-xs font-medium text-emerald-700">
            No quality issues found for this filter. Dataset health checks passed.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {visibleIssues.map((issue) => (
              <div key={issue.id} className="px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/50">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-xs">
                    <span
                      className={`font-semibold ${
                        issue.severity === 'Critical'
                          ? 'text-red-700'
                          : issue.severity === 'High'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      {issue.severity}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="text-slate-600 capitalize">{issue.dimension}</span>
                    {issue.column && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="font-mono-tabular text-slate-900">{issue.column}</span>
                      </>
                    )}
                  </div>
                  <div className="text-sm font-medium text-slate-900">{issue.title}</div>
                  <div className="text-xs text-slate-600">
                    {issue.description} ({issue.evidence})
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={onNavigateToCleaning}
                    className="px-3 py-1.5 text-xs font-medium rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors cursor-pointer"
                  >
                    Fix in Cleaning
                  </button>
                  <button
                    type="button"
                    onClick={() => setDismissedIds((prev) => [...prev, issue.id])}
                    className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Split-Pane Column Profiler */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="lg:col-span-7">
          <div className="border-b border-slate-200 bg-[#F8FAFC] px-5 py-3 text-xs font-semibold uppercase tracking-wider text-slate-600">
            Column Health Matrix ({profile.columns.length} columns)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[11px] text-slate-500">
                <tr>
                  <th className="py-2.5 pl-5 pr-3 font-medium">Column</th>
                  <th className="py-2.5 px-3 font-medium">Type</th>
                  <th className="py-2.5 px-3 font-medium text-right">Complete</th>
                  <th className="py-2.5 px-3 font-medium text-right">Nulls</th>
                  <th className="py-2.5 pl-3 pr-5 font-medium text-right">Unique</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {profile.columns.map((col) => (
                  <tr
                    key={col.name}
                    onClick={() => setSelectedColName(col.name)}
                    className={`cursor-pointer transition-colors ${
                      activeCol?.name === col.name ? 'bg-emerald-50/60' : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <td className="py-2.5 pl-5 pr-3 font-medium text-slate-900">{col.name}</td>
                    <td className="py-2.5 px-3 font-mono-tabular text-slate-500">{col.type}</td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular font-medium text-emerald-700">
                      {col.completenessPct.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular text-slate-700">{col.nullCount}</td>
                    <td className="py-2.5 pl-3 pr-5 text-right font-mono-tabular text-slate-700">{col.uniqueCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 bg-[#F8FAFC] p-5 space-y-4">
          {activeCol && (
            <>
              <div className="border-b border-slate-200 pb-3">
                <div className="text-[11px] font-medium text-slate-500">
                  Selected Column · {activeCol.type}
                </div>
                <h4 className="text-base font-semibold text-slate-900 mt-0.5">{activeCol.name}</h4>
              </div>

              {activeCol.numeric && (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-3 text-xs rounded-md border border-slate-200 bg-white p-3.5">
                    <div>
                      <span className="text-[11px] text-slate-500 block">Mean</span>
                      <span className="font-mono-tabular font-semibold text-slate-900">
                        {formatValue(activeCol.numeric.mean, 'number')}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block">Median</span>
                      <span className="font-mono-tabular font-semibold text-slate-900">
                        {formatValue(activeCol.numeric.median, 'number')}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block">Std Dev</span>
                      <span className="font-mono-tabular font-semibold text-slate-900">
                        {formatValue(activeCol.numeric.stddev, 'number')}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block">Min</span>
                      <span className="font-mono-tabular font-semibold text-slate-900">
                        {formatValue(activeCol.numeric.min, 'number')}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block">Max</span>
                      <span className="font-mono-tabular font-semibold text-slate-900">
                        {formatValue(activeCol.numeric.max, 'number')}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block">Sum</span>
                      <span className="font-mono-tabular font-semibold text-emerald-700">
                        {formatValue(activeCol.numeric.sum, 'compact')}
                      </span>
                    </div>
                  </div>
                  <div className="rounded-md border border-slate-200 bg-white p-3.5">
                    <div className="text-xs font-medium text-slate-700 mb-2">Value Distribution Histogram</div>
                    <DataraChart
                      type="bar"
                      height={170}
                      data={activeCol.numeric.histogram.map((h) => ({ label: h.bin, value: h.count }))}
                      format="number"
                    />
                  </div>
                </div>
              )}

              {activeCol.categorical && (
                <div className="space-y-3">
                  <div className="text-xs text-slate-500 font-mono-tabular">
                    {activeCol.categorical.uniqueCategories} unique categories
                  </div>
                  <div className="rounded-md border border-slate-200 bg-white p-3.5 space-y-2.5">
                    <div className="text-xs font-semibold text-slate-800">Most Frequent Values</div>
                    {activeCol.categorical.topValues.map((tv) => (
                      <div key={tv.value} className="space-y-1 text-xs">
                        <div className="flex justify-between">
                          <span className="text-slate-900">{tv.value}</span>
                          <span className="font-mono-tabular text-slate-600">
                            {tv.count} ({tv.pct.toFixed(1)}%)
                          </span>
                        </div>
                        <div className="h-1 bg-slate-100 rounded-full overflow-hidden">
                          <div className="h-full bg-emerald-600" style={{ width: `${tv.pct}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeCol.date && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 text-xs rounded-md border border-slate-200 bg-white p-3.5">
                    <div>
                      <span className="text-[11px] text-slate-500 block">Earliest Date</span>
                      <span className="font-mono-tabular font-medium text-slate-900">{activeCol.date.earliest}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block">Latest Date</span>
                      <span className="font-mono-tabular font-medium text-slate-900">{activeCol.date.latest}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block">Span (Days)</span>
                      <span className="font-mono-tabular font-medium text-slate-900">{activeCol.date.rangeDays}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block">Invalid Dates</span>
                      <span className="font-mono-tabular font-medium text-amber-700">{activeCol.date.invalidCount}</span>
                    </div>
                  </div>
                  <div className="rounded-md border border-slate-200 bg-white p-3.5">
                    <DataraChart
                      type="line"
                      height={165}
                      data={activeCol.date.monthlyCounts.map((m) => ({ label: m.period, value: m.count }))}
                      format="number"
                    />
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* Correlation Matrix */}
      {correlation && correlation.pairs.length > 0 && (
        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white divide-y divide-slate-200">
          <div className="flex items-center justify-between px-5 py-3 bg-[#F8FAFC]">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Pearson Correlation Analysis</h3>
              <p className="text-[11px] text-slate-500">Deterministic linear correlation coefficients across numeric columns.</p>
            </div>
            <button
              type="button"
              onClick={() => onInspectProvenance(correlation.provenance)}
              className="text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
            >
              Trace Formula
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[11px] text-slate-500">
                <tr>
                  <th className="py-2.5 pl-5 pr-4 font-medium">Column A</th>
                  <th className="py-2.5 px-4 font-medium">Column B</th>
                  <th className="py-2.5 px-4 font-medium text-right">Pearson r</th>
                  <th className="py-2.5 px-4 font-medium">Strength</th>
                  <th className="py-2.5 pl-4 pr-5 font-medium text-right">Sample Pairs (n)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {correlation.pairs.slice(0, 10).map((p) => (
                  <tr key={`${p.colA}-${p.colB}`} className="hover:bg-slate-50/70">
                    <td className="py-2 pl-5 pr-4 font-medium text-slate-900">{p.colA}</td>
                    <td className="py-2 px-4 text-slate-900">{p.colB}</td>
                    <td
                      className={`py-2 px-4 text-right font-mono-tabular font-medium ${
                        Math.abs(p.r) >= 0.6 ? 'text-emerald-700' : 'text-slate-700'
                      }`}
                    >
                      {p.r.toFixed(3)}
                    </td>
                    <td className="py-2 px-4 text-slate-600">{p.strength}</td>
                    <td className="py-2 pl-4 pr-5 text-right font-mono-tabular text-slate-600">{p.n}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
