import React, { useId, useState } from 'react';
import type { ForecastPoint, ValueFormat } from '../types/datara';
import { formatValue } from '../engine/analyticsEngine';

export interface ChartDatum {
  label: string;
  value: number;
  secondaryValue?: number;
}

interface DataraChartProps {
  type: 'bar' | 'line' | 'area' | 'pie' | 'scatter' | 'forecast';
  data?: ChartDatum[];
  forecastPoints?: ForecastPoint[];
  format?: ValueFormat;
  height?: number;
  xLabel?: string;
  yLabel?: string;
  emptyMessage?: string;
}

const PALETTE = ['#0F172A', '#059669', '#0EA5E9', '#6366F1', '#14B8A6', '#F59E0B'];

export const DataraChart: React.FC<DataraChartProps> = ({
  type,
  data = [],
  forecastPoints = [],
  format = 'compact',
  height = 240,
  emptyMessage = 'No data available for the selected configuration.',
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const areaGradId = `dataraEmeraldGrad-${useId().replace(/:/g, '')}`;

  if (type === 'forecast') {
    if (!forecastPoints.length) {
      return <div className="flex items-center justify-center text-xs text-slate-500" style={{ height }}>{emptyMessage}</div>;
    }
    const W = 620;
    const H = height;
    const padL = 56;
    const padR = 20;
    const padT = 18;
    const padB = 34;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;

    const allVals = forecastPoints.flatMap((p) =>
      [p.actual, p.forecast, p.lowerBound, p.upperBound].filter((v): v is number => v !== null)
    );
    const minVal = Math.min(...allVals);
    const maxVal = Math.max(...allVals);
    const span = maxVal - minVal || 1;
    const yMin = minVal - span * 0.1;
    const yMax = maxVal + span * 0.1;

    const xPos = (i: number) =>
      forecastPoints.length === 1 ? padL + innerW / 2 : padL + (i / (forecastPoints.length - 1)) * innerW;
    const yPos = (v: number) => padT + innerH - ((v - yMin) / (yMax - yMin)) * innerH;

    const actualPts = forecastPoints
      .map((p, i) => (p.actual !== null ? `${xPos(i)},${yPos(p.actual)}` : null))
      .filter(Boolean) as string[];

    const lastActualIdx = forecastPoints.reduce((acc, p, i) => (p.actual !== null ? i : acc), -1);
    const forecastLinePts: string[] = [];
    if (lastActualIdx >= 0 && forecastPoints[lastActualIdx].actual !== null) {
      forecastLinePts.push(`${xPos(lastActualIdx)},${yPos(forecastPoints[lastActualIdx].actual!)}`);
    }
    forecastPoints.forEach((p, i) => {
      if (p.forecast !== null) forecastLinePts.push(`${xPos(i)},${yPos(p.forecast)}`);
    });

    const ciUpper = forecastPoints
      .map((p, i) => (p.upperBound !== null ? `${xPos(i)},${yPos(p.upperBound)}` : null))
      .filter(Boolean) as string[];
    const ciLower = [...forecastPoints]
      .map((p, i) => (p.lowerBound !== null ? `${xPos(i)},${yPos(p.lowerBound)}` : null))
      .filter(Boolean)
      .reverse() as string[];
    const ciPolygon = ciUpper.length && ciLower.length ? [...ciUpper, ...ciLower].join(' ') : '';

    const hovered = hoverIdx !== null ? forecastPoints[hoverIdx] : null;

    return (
      <div className="relative w-full">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto overflow-visible" role="img" aria-label="Forecast chart">
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const val = yMin + (yMax - yMin) * (1 - t);
            const y = padT + innerH * t;
            return (
              <g key={t}>
                <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="rgba(15,23,42,0.08)" strokeWidth="1" />
                <text x={padL - 8} y={y + 4} textAnchor="end" fill="#64748B" fontSize="10" className="font-mono-tabular">
                  {formatValue(val, format)}
                </text>
              </g>
            );
          })}
          {ciPolygon && <polygon points={ciPolygon} fill="rgba(5, 150, 105, 0.14)" />}
          {actualPts.length > 1 && (
            <polyline fill="none" stroke="#0F172A" strokeWidth="2.2" points={actualPts.join(' ')} />
          )}
          {forecastLinePts.length > 1 && (
            <polyline
              fill="none"
              stroke="#059669"
              strokeWidth="2.2"
              strokeDasharray="5 4"
              points={forecastLinePts.join(' ')}
            />
          )}
          {forecastPoints.map((p, i) => {
            const val = p.actual ?? p.forecast;
            if (val === null) return null;
            const cx = xPos(i);
            const cy = yPos(val);
            const stepLabel = Math.max(1, Math.ceil(forecastPoints.length / 7));
            return (
              <g key={p.period}>
                {(i % stepLabel === 0 || i === forecastPoints.length - 1) && (
                  <text x={cx} y={H - 10} textAnchor="middle" fill="#64748B" fontSize="9.5" className="font-mono-tabular">
                    {p.period}
                  </text>
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={hoverIdx === i ? 5 : 3}
                  fill={p.isForecast ? '#059669' : '#0F172A'}
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                  tabIndex={0}
                  className="cursor-pointer focus:outline-none"
                  onMouseEnter={() => setHoverIdx(i)}
                  onMouseLeave={() => setHoverIdx(null)}
                  onFocus={() => setHoverIdx(i)}
                  onBlur={() => setHoverIdx(null)}
                  onClick={() => setHoverIdx((cur) => (cur === i ? null : i))}
                />
              </g>
            );
          })}
        </svg>
        <div className="mt-1 flex items-center justify-between text-xs text-slate-600 px-2">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-slate-900" /> Historical Actual
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 border-b-2 border-dashed border-emerald-600" /> Forecast (95% CI)
            </span>
          </div>
          {hovered && (
            <span className="font-mono-tabular font-medium text-slate-900">
              {hovered.period} · {hovered.isForecast ? 'Forecast' : 'Actual'}:{' '}
              {formatValue(hovered.actual ?? hovered.forecast, format)}
              {hovered.isForecast && hovered.lowerBound !== null
                ? ` (${formatValue(hovered.lowerBound, format)} to ${formatValue(hovered.upperBound, format)})`
                : ''}
            </span>
          )}
        </div>
      </div>
    );
  }

  if (!data.length) {
    return (
      <div className="flex items-center justify-center text-xs text-slate-500" style={{ height }}>
        {emptyMessage}
      </div>
    );
  }

  if (type === 'pie') {
    const pieItems =
      data.length > 6
        ? [
            ...data.slice(0, 5),
            {
              label: 'Other',
              value: data.slice(5).reduce((acc, d) => acc + Math.max(0, d.value), 0),
            },
          ]
        : data;
    const total = pieItems.reduce((acc, d) => acc + Math.max(0, d.value), 0);
    if (total <= 0) {
      return (
        <div className="flex items-center justify-center text-xs text-slate-500" style={{ height }}>
          {emptyMessage}
        </div>
      );
    }
    const size = 180;
    const cx = size / 2;
    const cy = size / 2;
    const r = 64;
    const innerR = 40;
    let angleAcc = -Math.PI / 2;

    const slices = pieItems.map((d, idx) => {
      const val = Math.max(0, d.value);
      const frac = val / total;
      const startAngle = angleAcc;
      const endAngle = angleAcc + frac * Math.PI * 2;
      angleAcc = endAngle;
      const largeArc = frac > 0.5 ? 1 : 0;
      const x1 = cx + r * Math.cos(startAngle);
      const y1 = cy + r * Math.sin(startAngle);
      const x2 = cx + r * Math.cos(endAngle);
      const y2 = cy + r * Math.sin(endAngle);
      const ix1 = cx + innerR * Math.cos(endAngle);
      const iy1 = cy + innerR * Math.sin(endAngle);
      const ix2 = cx + innerR * Math.cos(startAngle);
      const iy2 = cy + innerR * Math.sin(startAngle);
      const pathD =
        frac >= 0.999
          ? `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} L ${cx - 0.01} ${cy - innerR} A ${innerR} ${innerR} 0 1 0 ${cx} ${cy - innerR} Z`
          : `M ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} L ${ix1} ${iy1} A ${innerR} ${innerR} 0 ${largeArc} 0 ${ix2} ${iy2} Z`;
      return { ...d, value: val, frac, pathD, color: PALETTE[idx % PALETTE.length] };
    });

    return (
      <div className="flex flex-col sm:flex-row items-center gap-6 py-2">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0" role="img" aria-label="Distribution donut chart">
          {slices.map((s, idx) => (
            <path
              key={`${s.label}-${idx}`}
              d={s.pathD}
              fill={s.color}
              opacity={hoverIdx === null || hoverIdx === idx ? 0.94 : 0.45}
              tabIndex={0}
              className="transition-opacity duration-150 cursor-pointer focus:outline-none"
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              onFocus={() => setHoverIdx(idx)}
              onBlur={() => setHoverIdx(null)}
              onClick={() => setHoverIdx((cur) => (cur === idx ? null : idx))}
            />
          ))}
          <text x={cx} y={cy - 4} textAnchor="middle" fill="#64748B" fontSize="10">
            Total
          </text>
          <text x={cx} y={cy + 14} textAnchor="middle" fill="#0F172A" fontSize="13" fontWeight="600" className="font-mono-tabular">
            {formatValue(total, format)}
          </text>
        </svg>
        <div className="flex-1 w-full space-y-2">
          {slices.map((s, idx) => (
            <div
              key={`${s.label}-${idx}`}
              className={`flex items-center justify-between text-xs py-1 px-2 rounded transition-colors cursor-pointer ${
                hoverIdx === idx ? 'bg-slate-100' : ''
              }`}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              onClick={() => setHoverIdx((cur) => (cur === idx ? null : idx))}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: s.color }} />
                <span className="truncate text-slate-700">{s.label}</span>
              </div>
              <div className="font-mono-tabular font-medium text-slate-900 shrink-0 ml-3">
                {formatValue(s.value, format)} <span className="text-slate-500 font-normal">({(s.frac * 100).toFixed(1)}%)</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (type === 'scatter') {
    const scatterPoints = data
      .map((d) => ({ xVal: Number(d.label), yVal: d.value, rawLabel: d.label }))
      .filter((pt) => Number.isFinite(pt.xVal) && Number.isFinite(pt.yVal));

    if (!scatterPoints.length) {
      return (
        <div className="flex items-center justify-center text-xs text-slate-500" style={{ height }}>
          {emptyMessage}
        </div>
      );
    }

    const W = 580;
    const H = height;
    const padL = 54;
    const padR = 20;
    const padT = 16;
    const padB = 32;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const xs = scatterPoints.map((pt) => pt.xVal);
    const ys = scatterPoints.map((pt) => pt.yVal);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const spanX = maxX - minX || 1;
    const spanY = maxY - minY || 1;
    const xTicks = [
      { pos: padL, val: minX, anchor: 'start' as const },
      { pos: padL + innerW / 2, val: minX + spanX / 2, anchor: 'middle' as const },
      { pos: W - padR, val: maxX, anchor: 'end' as const },
    ];

    return (
      <div className="w-full">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto overflow-visible" role="img" aria-label="Scatter plot">
          {[0, 0.5, 1].map((t) => {
            const y = padT + innerH * (1 - t);
            const val = minY + spanY * t;
            return (
              <g key={t}>
                <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="rgba(15,23,42,0.08)" />
                <text x={padL - 8} y={y + 4} textAnchor="end" fill="#64748B" fontSize="10" className="font-mono-tabular">
                  {formatValue(val, format)}
                </text>
              </g>
            );
          })}
          {xTicks.map((tick, idx) => (
            <text
              key={idx}
              x={tick.pos}
              y={H - 10}
              textAnchor={tick.anchor}
              fill="#64748B"
              fontSize="9.5"
              className="font-mono-tabular"
            >
              {formatValue(tick.val, 'number')}
            </text>
          ))}
          {scatterPoints.map((pt, i) => {
            const cx = padL + ((pt.xVal - minX) / spanX) * innerW;
            const cy = padT + innerH - ((pt.yVal - minY) / spanY) * innerH;
            return (
              <circle
                key={`${i}-${pt.rawLabel}`}
                cx={cx}
                cy={cy}
                r={hoverIdx === i ? 6 : 4}
                fill="#059669"
                fillOpacity="0.85"
                stroke="#FFFFFF"
                strokeWidth="1.5"
                tabIndex={0}
                className="cursor-pointer focus:outline-none"
                onMouseEnter={() => setHoverIdx(i)}
                onMouseLeave={() => setHoverIdx(null)}
                onFocus={() => setHoverIdx(i)}
                onBlur={() => setHoverIdx(null)}
                onClick={() => setHoverIdx((cur) => (cur === i ? null : i))}
              />
            );
          })}
        </svg>
        {hoverIdx !== null && scatterPoints[hoverIdx] && (
          <div className="text-xs text-right font-mono-tabular text-slate-800 px-2">
            X: {scatterPoints[hoverIdx].rawLabel} · Y: {formatValue(scatterPoints[hoverIdx].yVal, format)}
          </div>
        )}
      </div>
    );
  }

  // Bar, Line, or Area
  const W = 580;
  const H = height;
  const padL = 56;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const vals = data.map((d) => d.value);
  const rawMin = Math.min(0, ...vals);
  const rawMax = Math.max(0, ...vals);
  const span = rawMax - rawMin || 1;
  const yMin = rawMin < 0 ? rawMin - span * 0.08 : 0;
  const yMax = rawMax > 0 ? rawMax + span * 0.1 : 0;

  const yPos = (v: number) => padT + innerH - ((v - yMin) / (yMax - yMin)) * innerH;
  const xPos = (i: number) =>
    data.length === 1 ? padL + innerW / 2 : padL + (i / (data.length - 1)) * innerW;

  const hovered = hoverIdx !== null ? data[hoverIdx] : null;

  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto overflow-visible" role="img" aria-label="Analytics chart">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const val = yMin + (yMax - yMin) * (1 - t);
          const y = padT + innerH * t;
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="rgba(15,23,42,0.08)" strokeWidth="1" />
              <text x={padL - 8} y={y + 4} textAnchor="end" fill="#64748B" fontSize="10" className="font-mono-tabular">
                {formatValue(val, format)}
              </text>
            </g>
          );
        })}

        {type === 'bar' &&
          data.map((d, i) => {
            const slotW = innerW / data.length;
            const barW = Math.min(44, Math.max(10, slotW * 0.56));
            const x = padL + i * slotW + (slotW - barW) / 2;
            const y0 = yPos(0);
            const yV = yPos(d.value);
            const barY = Math.min(y0, yV);
            const barH = Math.max(2, Math.abs(y0 - yV));
            const stepLabel = Math.max(1, Math.ceil(data.length / 8));
            return (
              <g
                key={`${d.label}-${i}`}
                tabIndex={0}
                className="cursor-pointer focus:outline-none"
                onMouseEnter={() => setHoverIdx(i)}
                onMouseLeave={() => setHoverIdx(null)}
                onFocus={() => setHoverIdx(i)}
                onBlur={() => setHoverIdx(null)}
                onClick={() => setHoverIdx((cur) => (cur === i ? null : i))}
              >
                <rect
                  x={x}
                  y={barY}
                  width={barW}
                  height={barH}
                  rx="3"
                  fill={hoverIdx === i ? '#059669' : '#0F172A'}
                  opacity={hoverIdx === null || hoverIdx === i ? 0.92 : 0.4}
                />
                {(i % stepLabel === 0 || data.length <= 8) && (
                  <text
                    x={x + barW / 2}
                    y={H - 10}
                    textAnchor="middle"
                    fill="#64748B"
                    fontSize="9.5"
                    className="font-mono-tabular"
                  >
                    {d.label.length > 10 ? `${d.label.slice(0, 9)}…` : d.label}
                  </text>
                )}
              </g>
            );
          })}

        {(type === 'line' || type === 'area') && (
          <>
            {type === 'area' && data.length > 1 && (
              <polygon
                fill={`url(#${areaGradId})`}
                points={[
                  `${xPos(0)},${yPos(yMin)}`,
                  ...data.map((d, i) => `${xPos(i)},${yPos(d.value)}`),
                  `${xPos(data.length - 1)},${yPos(yMin)}`,
                ].join(' ')}
              />
            )}
            <defs>
              <linearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#059669" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#059669" stopOpacity="0.01" />
              </linearGradient>
            </defs>
            {data.length > 1 && (
              <polyline
                fill="none"
                stroke="#059669"
                strokeWidth="2.2"
                points={data.map((d, i) => `${xPos(i)},${yPos(d.value)}`).join(' ')}
              />
            )}
            {data.map((d, i) => {
              const cx = xPos(i);
              const cy = yPos(d.value);
              const stepLabel = Math.max(1, Math.ceil(data.length / 7));
              return (
                <g key={`${d.label}-${i}`}>
                  {(i % stepLabel === 0 || i === data.length - 1) && (
                    <text x={cx} y={H - 10} textAnchor="middle" fill="#64748B" fontSize="9.5" className="font-mono-tabular">
                      {d.label.length > 10 ? `${d.label.slice(0, 10)}` : d.label}
                    </text>
                  )}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={hoverIdx === i ? 5 : 3}
                    fill={hoverIdx === i ? '#0F172A' : '#059669'}
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                    tabIndex={0}
                    className="cursor-pointer focus:outline-none"
                    onMouseEnter={() => setHoverIdx(i)}
                    onMouseLeave={() => setHoverIdx(null)}
                    onFocus={() => setHoverIdx(i)}
                    onBlur={() => setHoverIdx(null)}
                    onClick={() => setHoverIdx((cur) => (cur === i ? null : i))}
                  />
                </g>
              );
            })}
          </>
        )}
      </svg>
      <div className="mt-1 flex items-center justify-between text-xs text-slate-500 px-2 min-h-[18px]">
        <span>{data.length} data points</span>
        {hovered && (
          <span className="font-mono-tabular font-medium text-slate-900">
            {hovered.label} · {formatValue(hovered.value, format)}
          </span>
        )}
      </div>
    </div>
  );
};
