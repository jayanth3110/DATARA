import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { ShieldCheck, TrendingDown, TrendingUp } from 'lucide-react';
import { useCountUp } from '../hooks/useCountUp';
import type { ProvenanceRecord } from '../types/datara';

export interface KpiTileGoal {
  targetLabel: string;
  achievementPct: number | null;
  statusLabel: string;
}

export interface KpiTileProps {
  label: string;
  subtitle?: string;
  value: number | null;
  format?: (n: number) => string;
  deltaPct?: number | null;
  deltaContext?: string;
  actions?: ReactNode;
  provenance?: ProvenanceRecord;
  onInspectProvenance?: (prov: ProvenanceRecord) => void;
  footerMeta?: string;
  goal?: KpiTileGoal;
  index?: number;
  children?: ReactNode;
}

export function KpiTile({
  label,
  subtitle,
  value,
  format = (n) => Math.round(n).toLocaleString(),
  deltaPct,
  deltaContext = 'vs prior period',
  actions,
  provenance,
  onInspectProvenance,
  footerMeta,
  goal,
  index = 0,
  children,
}: KpiTileProps) {
  const numericTarget = value !== null && Number.isFinite(value) ? value : 0;
  const shown = useCountUp(numericTarget);
  const hasDelta = deltaPct !== undefined && deltaPct !== null && Number.isFinite(deltaPct);
  const up = (deltaPct ?? 0) >= 0;
  const pct = goal?.achievementPct ?? null;
  const clampedRatio = pct !== null && Number.isFinite(pct) ? Math.max(0, Math.min(1, pct / 100)) : 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1], delay: Math.min(index, 8) * 0.04 }}
      className="flex h-full flex-col justify-between rounded-lg border border-slate-200 bg-white p-4 sm:p-5 transition-colors hover:bg-slate-50/40"
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-600 truncate" title={label}>
              {label}
            </p>
            {subtitle && (
              <p className="mt-0.5 text-[11px] text-slate-400 truncate" title={subtitle}>
                {subtitle}
              </p>
            )}
          </div>
          {actions}
        </div>

        <p className="mt-2.5 text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums font-mono-tabular text-slate-900">
          {value === null || !Number.isFinite(value) ? '—' : format(shown)}
        </p>

        {hasDelta && (
          <p
            className={`mt-1.5 inline-flex items-center gap-1 text-xs font-mono-tabular ${
              up ? 'text-emerald-700' : 'text-rose-600'
            }`}
          >
            {up ? <TrendingUp className="w-3.5 h-3.5 shrink-0" /> : <TrendingDown className="w-3.5 h-3.5 shrink-0" />}
            <span>
              {up ? '+' : ''}
              {deltaPct!.toFixed(1)}%
            </span>
            <span className="text-slate-500 font-sans ml-1">{deltaContext}</span>
          </p>
        )}

        {goal && (
          <div className="mt-3 pt-2.5 border-t border-slate-200/80">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="truncate text-slate-600">
                Goal {goal.targetLabel} · {pct === null ? '—' : `${Math.round(pct)}%`}
              </span>
              <span className="shrink-0 text-slate-500">{goal.statusLabel}</span>
            </div>
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-100">
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{ scaleX: clampedRatio }}
                transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1], delay: 0.1 + Math.min(index, 8) * 0.04 }}
                className={`h-full w-full origin-left ${
                  pct === null
                    ? 'bg-slate-300'
                    : pct >= 100
                      ? 'bg-emerald-600'
                      : pct >= 85
                        ? 'bg-emerald-500'
                        : pct >= 65
                          ? 'bg-amber-500'
                          : 'bg-rose-500'
                }`}
              />
            </div>
          </div>
        )}

        {children}
      </div>

      {(provenance || footerMeta) && (
        <div className="mt-3.5 pt-2.5 border-t border-slate-200/80 flex items-center justify-between gap-2 text-[11px] text-slate-500">
          <span className="truncate font-mono-tabular">{footerMeta ?? provenance?.label ?? ''}</span>
          {provenance && onInspectProvenance && (
            <button
              type="button"
              onClick={() => onInspectProvenance(provenance)}
              className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline shrink-0 whitespace-nowrap cursor-pointer"
            >
              <ShieldCheck className="w-3 h-3" /> Trace
            </button>
          )}
        </div>
      )}
    </motion.div>
  );
}
