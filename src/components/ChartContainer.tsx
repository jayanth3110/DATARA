import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { Download, ShieldCheck } from 'lucide-react';
import type { ProvenanceRecord } from '../types/datara';
import { exportChartPointsCSV } from '../utils/exportHelpers';

export interface ChartContainerProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  provenance?: ProvenanceRecord;
  onInspectProvenance?: (prov: ProvenanceRecord) => void;
  exportData?: { label: string; value: number }[];
  onExportCsv?: () => void;
  children: ReactNode;
  className?: string;
}

export function ChartContainer({
  title,
  subtitle,
  actions,
  provenance,
  onInspectProvenance,
  exportData,
  onExportCsv,
  children,
  className = '',
}: ChartContainerProps) {
  const canExport = Boolean(onExportCsv || (exportData && exportData.length > 0));

  const handleExport = () => {
    if (onExportCsv) {
      onExportCsv();
      return;
    }
    if (exportData && exportData.length > 0) {
      exportChartPointsCSV(title, exportData);
    }
  };

  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      className={`flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5 ${className}`}
    >
      <div>
        <header className="mb-4 flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 truncate" title={title}>
              {title}
            </h3>
            {subtitle && (
              <p className="mt-0.5 text-xs text-slate-500 truncate" title={subtitle}>
                {subtitle}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {canExport && (
              <button
                type="button"
                onClick={handleExport}
                aria-label={`Export CSV for ${title}`}
                title="Export chart data (CSV)"
                className="p-1.5 rounded-md text-slate-400 hover:bg-slate-100 hover:text-emerald-700 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            )}
            {actions}
          </div>
        </header>
        <div className="min-h-48 min-w-0">{children}</div>
      </div>

      {provenance && (
        <footer className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
          <span className="truncate">{provenance.label}</span>
          {onInspectProvenance && (
            <button
              type="button"
              onClick={() => onInspectProvenance(provenance)}
              className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline shrink-0 whitespace-nowrap cursor-pointer"
            >
              <ShieldCheck className="w-3 h-3" /> Trace
            </button>
          )}
        </footer>
      )}
    </motion.section>
  );
}
