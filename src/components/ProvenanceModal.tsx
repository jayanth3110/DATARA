import React, { useEffect } from 'react';
import { X, ShieldCheck, ArrowRight } from 'lucide-react';
import type { ProvenanceRecord } from '../types/datara';

interface ProvenanceModalProps {
  provenance: ProvenanceRecord | null;
  onClose: () => void;
}

export const ProvenanceModal: React.FC<ProvenanceModalProps> = ({ provenance, onClose }) => {
  useEffect(() => {
    if (!provenance) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [provenance, onClose]);

  if (!provenance) return null;

  const coveragePct =
    provenance.totalRows > 0
      ? Math.min(100, Math.round((provenance.rowsConsidered / provenance.totalRows) * 100))
      : 100;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/25 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="provenance-title"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-700">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>{provenance.label}</span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="truncate text-slate-500 font-normal">{provenance.engine}</span>
            </div>
            <h2 id="provenance-title" className="mt-1 text-base font-semibold text-slate-900">
              Calculation Lineage &amp; Trace
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
            aria-label="Close provenance details"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
          {/* Flow Chain */}
          <div className="bg-[#F8FAFC] px-6 py-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Lineage Path
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-700">
              <span className="font-medium text-emerald-700">{provenance.datasetName}</span>
              <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
              <span className="font-mono-tabular">
                {provenance.sourceColumns.length ? provenance.sourceColumns.join(', ') : 'All Columns'}
              </span>
              <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
              <span>{provenance.operation}</span>
            </div>
          </div>

          {/* Formula */}
          <div className="px-6 py-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Formula / Method
            </div>
            <pre className="mt-2 overflow-x-auto rounded-md border border-slate-200 bg-[#F8FAFC] p-3 font-mono-tabular text-xs text-slate-900 whitespace-pre-wrap break-words">
              {provenance.formula}
            </pre>
          </div>

          {/* Row Coverage */}
          <div className="px-6 py-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Row Coverage
              </span>
              <span className="font-mono-tabular font-semibold text-slate-900">
                {provenance.rowsConsidered.toLocaleString()} / {provenance.totalRows.toLocaleString()} ({coveragePct}%)
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div className="h-full bg-emerald-600" style={{ width: `${coveragePct}%` }} />
            </div>
          </div>

          {/* Metadata Pairs */}
          <dl className="divide-y divide-slate-200 text-xs">
            <div className="px-6 py-3.5 flex items-start justify-between gap-4">
              <dt className="text-slate-500 shrink-0">Applied Filters</dt>
              <dd className="text-right font-mono-tabular text-slate-800">
                {provenance.appliedFilters.length > 0
                  ? provenance.appliedFilters.join('; ')
                  : 'None (full dataset)'}
              </dd>
            </div>
            <div className="px-6 py-3.5 flex items-start justify-between gap-4">
              <dt className="text-slate-500 shrink-0">Computed At</dt>
              <dd className="text-right font-mono-tabular text-slate-800">
                {provenance.dateRange ? `${provenance.dateRange} · ` : ''}
                {new Date(provenance.calculatedAt).toLocaleString()}
              </dd>
            </div>
            <div className="px-6 py-3.5 space-y-1">
              <dt className="text-slate-500">AI Involvement</dt>
              <dd className="text-slate-800 leading-relaxed">{provenance.aiInvolvement}</dd>
            </div>
            <div className="px-6 py-4 space-y-1">
              <dt className="text-slate-500">Verified Evidence Summary</dt>
              <dd className="text-slate-800 leading-relaxed">{provenance.evidenceSummary}</dd>
            </div>
          </dl>
        </div>

        <footer className="border-t border-slate-200 bg-[#F8FAFC] px-6 py-3.5 flex items-center justify-between">
          <span className="text-[11px] font-mono-tabular text-slate-500">
            Press Esc to close
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Done
          </button>
        </footer>
      </aside>
    </div>
  );
};
