import React, { useEffect, useMemo } from 'react';
import { X, Database, Activity, FileSpreadsheet, MessageSquareText } from 'lucide-react';
import type { Dataset } from '../types/datara';
import { profileDataset } from '../engine/analyticsEngine';

interface DatasetInspectorDrawerProps {
  open: boolean;
  dataset: Dataset | null;
  onClose: () => void;
  onNavigate: (tab: 'profiling' | 'cleaning' | 'ai-analyst') => void;
}

export const DatasetInspectorDrawer: React.FC<DatasetInspectorDrawerProps> = ({
  open,
  dataset,
  onClose,
  onNavigate,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const profile = useMemo(() => (dataset ? profileDataset(dataset) : null), [dataset]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/25 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="schema-inspector-title"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-700">
              <Database className="w-3.5 h-3.5 shrink-0" />
              <span>Schema &amp; Field Inspector</span>
            </div>
            <h2 id="schema-inspector-title" className="mt-1 truncate text-base font-semibold text-slate-900">
              {dataset ? dataset.name : 'No active dataset'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
            aria-label="Close schema inspector"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {dataset && profile ? (
          <>
            <div className="grid grid-cols-3 divide-x divide-slate-200 border-b border-slate-200 bg-[#F8FAFC] text-xs">
              <div className="px-4 py-3">
                <div className="text-[11px] text-slate-500">Rows</div>
                <div className="mt-0.5 font-mono-tabular text-sm font-semibold text-slate-900">
                  {profile.rowCount.toLocaleString()}
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] text-slate-500">Columns</div>
                <div className="mt-0.5 font-mono-tabular text-sm font-semibold text-slate-900">
                  {profile.columnCount}
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] text-slate-500">Missing Cells</div>
                <div className="mt-0.5 font-mono-tabular text-sm font-semibold text-slate-900">
                  {profile.missingValues.toLocaleString()}
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-slate-200 bg-white text-[11px] font-semibold text-slate-500">
                  <tr>
                    <th className="px-6 py-2.5">Column</th>
                    <th className="px-3 py-2.5">Type</th>
                    <th className="px-3 py-2.5 text-right">Unique</th>
                    <th className="px-6 py-2.5 text-right">Fill</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {profile.columns.map((col) => (
                    <tr key={col.name} className="hover:bg-slate-50/70">
                      <td className="px-6 py-2.5">
                        <div className="font-medium text-slate-900">{col.name}</div>
                        {col.sampleValues.length > 0 && (
                          <div className="mt-0.5 truncate max-w-[180px] font-mono-tabular text-[11px] text-slate-400">
                            {col.sampleValues.slice(0, 2).join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono-tabular text-[11px] text-slate-600">
                        {col.type}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-tabular text-slate-700">
                        {col.uniqueCount.toLocaleString()}
                      </td>
                      <td className="px-6 py-2.5 text-right font-mono-tabular text-slate-900">
                        {col.completenessPct.toFixed(0)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <footer className="border-t border-slate-200 bg-[#F8FAFC] px-6 py-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onNavigate('profiling');
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-emerald-600 hover:text-emerald-700 cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5" />
                Quality
              </button>
              <button
                type="button"
                onClick={() => {
                  onNavigate('cleaning');
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-emerald-600 hover:text-emerald-700 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Clean
              </button>
              <button
                type="button"
                onClick={() => {
                  onNavigate('ai-analyst');
                  onClose();
                }}
                className="ml-auto inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                <MessageSquareText className="w-3.5 h-3.5" />
                Ask AI
              </button>
            </footer>
          </>
        ) : (
          <div className="p-6 text-xs text-slate-500">
            Import or select a dataset to inspect its columns and statistics.
          </div>
        )}
      </aside>
    </div>
  );
};
