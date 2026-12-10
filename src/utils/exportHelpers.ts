import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import type {
  AnomalyRecord,
  DataQualityReport,
  DataRow,
  Dataset,
  KPIDefinition,
  KPIGoal,
  RecommendationRecord,
  SavedReport,
} from '../types/datara';
import { calculateKPI, formatValue } from '../engine/analyticsEngine';

/**
 * Prevent spreadsheet formula injection (CWE-1236) on CSV and XLSX exports.
 */
export function sanitizeSpreadsheetCell(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function sanitizeFilename(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? '')
    .replace(/[^a-zA-Z0-9-_ ]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '');
  return cleaned || fallback;
}

export function exportDatasetCSV(dataset: Dataset, rowsOverride?: DataRow[], fileLabel?: string): void {
  const rows = rowsOverride ?? dataset.rows;
  const headers = dataset.columns.map((c) => c.name);
  const escapeCsv = (val: unknown): string => {
    const safe = sanitizeSpreadsheetCell(val);
    const s = String(safe ?? '');
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const lines = [
    headers.map(escapeCsv).join(','),
    ...rows.map((row) => headers.map((h) => escapeCsv(row[h])).join(',')),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const baseName = sanitizeFilename(fileLabel ?? dataset.name, 'dataset');
  triggerDownload(blob, `${baseName}.csv`);
}

export function exportChartPointsCSV(
  title: string,
  points: { label: string; value: number }[],
  valueHeader = 'Value',
): void {
  const escapeCsv = (val: unknown): string => {
    const safe = sanitizeSpreadsheetCell(val);
    const s = String(safe ?? '');
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const lines = [
    ['Label', valueHeader].map(escapeCsv).join(','),
    ...points.map((p) => [p.label, p.value].map(escapeCsv).join(',')),
  ];
  const safeName = sanitizeFilename(title, 'chart-data');
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `${safeName}.csv`);
}

export function exportDatasetXLSX(dataset: Dataset, rowsOverride?: DataRow[], fileLabel?: string): void {
  const headers = dataset.columns.map((c) => c.name);
  const rows = (rowsOverride ?? dataset.rows).map((row) => {
    const out: Record<string, unknown> = {};
    for (const col of dataset.columns) {
      out[col.name] = sanitizeSpreadsheetCell(row[col.name]);
    }
    return out;
  });
  const ws = XLSX.utils.json_to_sheet(rows, { header: headers });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data');
  const baseName = sanitizeFilename(fileLabel ?? dataset.name, 'dataset');
  XLSX.writeFile(wb, `${baseName}.xlsx`);
}

export function exportDatasetJSON(dataset: Dataset, rowsOverride?: DataRow[], fileLabel?: string): void {
  const blob = new Blob([JSON.stringify(rowsOverride ?? dataset.rows, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  const baseName = sanitizeFilename(fileLabel ?? dataset.name, 'dataset');
  triggerDownload(blob, `${baseName}.json`);
}

export function exportExecutivePDF(params: {
  report: SavedReport;
  dataset: Dataset;
  quality: DataQualityReport;
  kpis: KPIDefinition[];
  anomalies: AnomalyRecord[];
  recommendations: RecommendationRecord[];
  goals: KPIGoal[];
}): void {
  const { report, dataset, quality, kpis, anomalies, recommendations, goals } = params;
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 44;
  const maxW = pageW - margin * 2;
  let y = 52;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - 52) {
      doc.addPage();
      y = 52;
    }
  };

  // Dark header banner
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  const titleLines: string[] = doc.splitTextToSize(report.title || 'Executive Analytics Brief', maxW);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const metaLines: string[] = doc.splitTextToSize(
    `Dataset: ${dataset.name} (${dataset.rows.length} rows)   |   Period: ${report.reportingPeriod}   |   Generated: ${new Date(report.generatedAt).toLocaleString()}`,
    maxW
  );
  const bannerHeight = 62 + titleLines.length * 20 + metaLines.length * 13;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, bannerHeight, 'F');
  doc.setTextColor(16, 185, 129);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('DATARA EXECUTIVE ANALYTICS REPORT', margin, 32);

  doc.setTextColor(242, 243, 245);
  doc.setFontSize(18);
  let headerY = 54;
  for (const tLine of titleLines) {
    doc.text(tLine, margin, headerY);
    headerY += 20;
  }

  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  for (const mLine of metaLines) {
    doc.text(mLine, margin, headerY);
    headerY += 13;
  }

  y = bannerHeight + 26;

  const addSectionTitle = (title: string) => {
    ensureSpace(34);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(20, 24, 34);
    doc.text(title, margin, y);
    y += 6;
    doc.setDrawColor(5, 150, 105);
    doc.setLineWidth(1);
    doc.line(margin, y, margin + 70, y);
    y += 16;
  };

  const addParagraph = (text: string) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(55, 65, 81);
    const lines = doc.splitTextToSize(text, maxW);
    for (const line of lines) {
      ensureSpace(16);
      doc.text(line, margin, y);
      y += 14;
    }
    y += 6;
  };

  addSectionTitle('1. Executive Summary');
  addParagraph(report.executiveSummary);

  addSectionTitle('2. Verified Key Performance Indicators');
  const dsKpis = kpis.filter((k) => k.datasetId === dataset.id);
  if (dsKpis.length === 0) {
    addParagraph('No KPIs configured for this dataset.');
  } else {
    for (const kpi of dsKpis) {
      const res = calculateKPI(dataset, kpi);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      const kpiHeaderLines: string[] = doc.splitTextToSize(`${kpi.name}: ${res.formattedValue}`, maxW);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      const kpiFormulaLines: string[] = doc.splitTextToSize(
        `Formula: ${kpi.aggregation.toUpperCase()}(${kpi.metricColumn}) | Rows: ${res.provenance.rowsConsidered} | Engine: Datara Deterministic Engine`,
        maxW
      );
      ensureSpace(kpiHeaderLines.length * 14 + kpiFormulaLines.length * 12 + 8);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(17, 24, 39);
      for (const hLine of kpiHeaderLines) {
        doc.text(hLine, margin, y);
        y += 14;
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(107, 114, 128);
      for (const fLine of kpiFormulaLines) {
        doc.text(fLine, margin, y);
        y += 12;
      }
      y += 6;
    }
  }

  addSectionTitle('3. Data Quality & Health Summary');
  addParagraph(
    `Overall Quality Score: ${quality.overallScore}% (${quality.formulaDescription}). ` +
      quality.dimensions.map((d) => `${d.label}: ${d.score}%`).join(' | ')
  );

  if (goals.filter((g) => g.datasetId === dataset.id).length > 0) {
    addSectionTitle('4. KPI Goal Performance');
    for (const g of goals.filter((goal) => goal.datasetId === dataset.id)) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(31, 41, 55);
      const goalLines: string[] = doc.splitTextToSize(
        `• ${g.name} (${g.period}): Actual ${formatValue(g.currentValue, 'compact')} vs Target ${formatValue(g.targetValue, 'compact')} — ${g.achievementPct}% (${g.status})`,
        maxW
      );
      for (const gLine of goalLines) {
        ensureSpace(16);
        doc.text(gLine, margin, y);
        y += 14;
      }
      y += 4;
    }
    y += 6;
  }

  if (anomalies.filter((a) => a.datasetId === dataset.id).length > 0) {
    addSectionTitle('5. Detected Anomalies');
    for (const a of anomalies.filter((an) => an.datasetId === dataset.id).slice(0, 6)) {
      addParagraph(`[${a.severity}] ${a.title} — ${a.evidence}`);
    }
  }

  if (recommendations.filter((r) => r.datasetId === dataset.id).length > 0) {
    addSectionTitle('6. Evidence-Backed Recommendations');
    for (const r of recommendations.filter((rec) => rec.datasetId === dataset.id).slice(0, 6)) {
      addParagraph(`[${r.priority}] ${r.title}: ${r.suggestedAction} (Evidence: ${r.supportingEvidence})`);
    }
  }

  // Provenance footer on final page
  ensureSpace(40);
  doc.setDrawColor(220, 224, 230);
  doc.line(margin, pageH - 42, pageW - margin, pageH - 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(120, 126, 138);
  doc.text(
    `Provenance: Calculated by Datara Deterministic Engine v1.0 | Generated by ${report.generatedBy} | ${report.provenance.calculatedAt}`,
    margin,
    pageH - 28
  );

  doc.save(`${sanitizeFilename(report.title, 'executive-report')}.pdf`);
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
