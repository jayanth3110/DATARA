import type {
  AggregationType,
  AnomalyRecord,
  CleaningOperation,
  ColumnDataType,
  ColumnProfile,
  ComparisonResult,
  DataFilter,
  DataQualityDimension,
  DataQualityIssue,
  DataQualityReport,
  DataRow,
  Dataset,
  DatasetColumn,
  DatasetProfile,
  ForecastPoint,
  ForecastResult,
  GoalStatus,
  KPIDefinition,
  KPIGoal,
  KPIResult,
  ProvenanceLabel,
  ProvenanceRecord,
  RecommendationRecord,
  ScenarioAssumption,
  SeverityLevel,
  ValueFormat,
  WhatIfScenario,
} from '../types/datara';

const ENGINE_NAME = 'Datara Deterministic Engine v1.0' as const;

export function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`;
}

export function isNullish(val: unknown): boolean {
  if (val === null || val === undefined) return true;
  if (typeof val === 'string' && val.trim() === '') return true;
  if (typeof val === 'number' && Number.isNaN(val)) return true;
  return false;
}

export function parseNumeric(val: unknown): number | null {
  if (isNullish(val) || typeof val === 'boolean') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const cleaned = String(val).replace(/[$,%\s,]/g, '');
  if (cleaned === '' || cleaned === '-') return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

export function parseDateValue(val: unknown): Date | null {
  if (isNullish(val) || typeof val === 'boolean' || typeof val === 'number') return null;
  const str = String(val).trim();
  if (str.length < 6 || /^\d+$/.test(str)) return null;
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return null;
  const year = d.getUTCFullYear();
  if (year < 1900 || year > 2100) return null;
  return d;
}

export function formatValue(value: number | null | undefined, format: ValueFormat = 'number'): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  switch (format) {
    case 'currency':
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        maximumFractionDigits: Math.abs(value) >= 100 ? 0 : 2,
      }).format(value);
    case 'percent':
      return `${value.toFixed(1)}%`;
    case 'compact':
      return new Intl.NumberFormat('en-US', {
        notation: 'compact',
        maximumFractionDigits: 2,
      }).format(value);
    case 'number':
    default:
      return new Intl.NumberFormat('en-US', {
        maximumFractionDigits: Math.abs(value) >= 100 ? 1 : 2,
      }).format(value);
  }
}

export function detectColumns(rows: DataRow[], headers: string[]): DatasetColumn[] {
  const sample = rows.slice(0, 200);
  return headers.map((name) => {
    let nonNull = 0;
    let numCount = 0;
    let dateCount = 0;
    let boolCount = 0;
    let nullable = false;

    for (const row of sample) {
      const val = row[name];
      if (isNullish(val)) {
        nullable = true;
        continue;
      }
      nonNull++;
      if (typeof val === 'boolean' || val === 'true' || val === 'false') {
        boolCount++;
      } else if (parseNumeric(val) !== null) {
        numCount++;
      } else if (parseDateValue(val) !== null) {
        dateCount++;
      }
    }

    let type: ColumnDataType = 'string';
    if (nonNull > 0) {
      if (numCount / nonNull >= 0.7) type = 'number';
      else if (dateCount / nonNull >= 0.7) type = 'date';
      else if (boolCount / nonNull >= 0.85) type = 'boolean';
    }

    return {
      name,
      originalName: name,
      type,
      nullable,
    };
  });
}

export function applyFilters(rows: DataRow[], filters: DataFilter[] = []): DataRow[] {
  if (!filters.length) return rows;
  return rows.filter((row) => {
    return filters.every((f) => {
      if (!f.column || f.value === '') return true;
      const raw = row[f.column];
      const strVal = isNullish(raw) ? '' : String(raw).toLowerCase();
      const targetStr = f.value.toLowerCase();

      if (f.operator === 'contains') {
        return strVal.includes(targetStr);
      }

      const numRaw = parseNumeric(raw);
      const numTarget = parseNumeric(f.value);

      if (numRaw !== null && numTarget !== null) {
        switch (f.operator) {
          case 'eq':
            return numRaw === numTarget;
          case 'neq':
            return numRaw !== numTarget;
          case 'gt':
            return numRaw > numTarget;
          case 'lt':
            return numRaw < numTarget;
          case 'gte':
            return numRaw >= numTarget;
          case 'lte':
            return numRaw <= numTarget;
        }
      }

      switch (f.operator) {
        case 'eq':
          return strVal === targetStr;
        case 'neq':
          return strVal !== targetStr;
        case 'gt':
          return strVal > targetStr;
        case 'lt':
          return strVal < targetStr;
        case 'gte':
          return strVal >= targetStr;
        case 'lte':
          return strVal <= targetStr;
        default:
          return true;
      }
    });
  });
}

function calcMedian(sorted: number[]): number {
  if (!sorted.length) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function calcQuantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export function profileDataset(dataset: Dataset): DatasetProfile {
  const { rows, columns } = dataset;
  const rowCount = rows.length;
  const columnCount = columns.length;

  let missingValues = 0;
  const rowSignatures = new Set<string>();
  let duplicateRows = 0;

  for (const row of rows) {
    const sig = columns.map((c) => (isNullish(row[c.name]) ? '__NULL__' : String(row[c.name]))).join('\u0001');
    if (rowSignatures.has(sig)) {
      duplicateRows++;
    } else {
      rowSignatures.add(sig);
    }
  }

  const colProfiles: ColumnProfile[] = columns.map((col) => {
    let nullCount = 0;
    const uniqueSet = new Set<string>();
    const samples: string[] = [];
    const numericVals: number[] = [];
    const catCounts = new Map<string, number>();
    const dateVals: Date[] = [];
    let invalidDateCount = 0;

    for (const row of rows) {
      const val = row[col.name];
      if (isNullish(val)) {
        nullCount++;
        continue;
      }
      const str = String(val);
      uniqueSet.add(str);
      if (samples.length < 4 && !samples.includes(str)) {
        samples.push(str);
      }

      if (col.type === 'number') {
        const num = parseNumeric(val);
        if (num !== null) numericVals.push(num);
      } else if (col.type === 'date') {
        const d = parseDateValue(val);
        if (d) dateVals.push(d);
        else invalidDateCount++;
      } else {
        catCounts.set(str, (catCounts.get(str) ?? 0) + 1);
      }
    }

    missingValues += nullCount;
    const nonNullCount = rowCount - nullCount;
    const completenessPct = rowCount > 0 ? (nonNullCount / rowCount) * 100 : 100;

    const base: ColumnProfile = {
      name: col.name,
      type: col.type,
      totalCount: rowCount,
      nullCount,
      nonNullCount,
      uniqueCount: uniqueSet.size,
      completenessPct,
      sampleValues: samples,
    };

    if (col.type === 'number' && numericVals.length > 0) {
      const sorted = [...numericVals].sort((a, b) => a - b);
      const sum = numericVals.reduce((acc, v) => acc + v, 0);
      const mean = sum / numericVals.length;
      const variance =
        numericVals.length > 1
          ? numericVals.reduce((acc, v) => acc + (v - mean) ** 2, 0) / numericVals.length
          : 0;
      const stddev = Math.sqrt(variance);
      const min = sorted[0];
      const max = sorted[sorted.length - 1];
      const median = calcMedian(sorted);
      const q1 = calcQuantile(sorted, 0.25);
      const q3 = calcQuantile(sorted, 0.75);

      const binCount = 6;
      const span = max - min || 1;
      const step = span / binCount;
      const histogram = Array.from({ length: binCount }, (_, idx) => {
        const start = min + idx * step;
        const end = idx === binCount - 1 ? max : min + (idx + 1) * step;
        const count = numericVals.filter((v) =>
          idx === binCount - 1 ? v >= start && v <= end : v >= start && v < end
        ).length;
        return {
          bin: `${formatValue(start, 'compact')}–${formatValue(end, 'compact')}`,
          count,
          start,
          end,
        };
      });

      base.numeric = { min, max, mean, median, sum, stddev, variance, q1, q3, histogram };
    } else if (col.type === 'date') {
      const sortedDates = [...dateVals].sort((a, b) => a.getTime() - b.getTime());
      const earliest = sortedDates[0]?.toISOString().slice(0, 10) ?? '—';
      const latest = sortedDates[sortedDates.length - 1]?.toISOString().slice(0, 10) ?? '—';
      const rangeDays =
        sortedDates.length >= 2
          ? Math.round((sortedDates[sortedDates.length - 1].getTime() - sortedDates[0].getTime()) / 86400000)
          : 0;

      const monthMap = new Map<string, number>();
      for (const d of sortedDates) {
        const key = d.toISOString().slice(0, 7);
        monthMap.set(key, (monthMap.get(key) ?? 0) + 1);
      }

      base.date = {
        earliest,
        latest,
        rangeDays,
        invalidCount: invalidDateCount,
        monthlyCounts: Array.from(monthMap.entries()).map(([period, count]) => ({ period, count })),
      };
    } else {
      const sortedCats = Array.from(catCounts.entries()).sort((a, b) => b[1] - a[1]);
      const denom = nonNullCount || 1;
      base.categorical = {
        uniqueCategories: sortedCats.length,
        topValues: sortedCats.slice(0, 6).map(([value, count]) => ({
          value,
          count,
          pct: (count / denom) * 100,
        })),
        leastValues: sortedCats
          .slice(-4)
          .reverse()
          .map(([value, count]) => ({
            value,
            count,
            pct: (count / denom) * 100,
          })),
      };
    }

    return base;
  });

  return {
    datasetId: dataset.id,
    rowCount,
    columnCount,
    missingValues,
    duplicateRows,
    uniqueRows: rowCount - duplicateRows,
    numericColumnCount: columns.filter((c) => c.type === 'number').length,
    textColumnCount: columns.filter((c) => c.type === 'string').length,
    dateColumnCount: columns.filter((c) => c.type === 'date').length,
    booleanColumnCount: columns.filter((c) => c.type === 'boolean').length,
    columns: colProfiles,
    generatedAt: new Date().toISOString(),
  };
}

export function evaluateDataQuality(dataset: Dataset, profile: DatasetProfile): DataQualityReport {
  const totalCells = Math.max(1, profile.rowCount * profile.columnCount);
  const completeness = Math.max(0, Math.min(100, ((totalCells - profile.missingValues) / totalCells) * 100));

  const issues: DataQualityIssue[] = [];
  let invalidCells = 0;
  let inconsistencyCount = 0;

  for (const col of dataset.columns) {
    const colProf = profile.columns.find((c) => c.name === col.name);
    if (colProf && colProf.nullCount > 0) {
      const missingPct = (colProf.nullCount / Math.max(1, profile.rowCount)) * 100;
      const severity: SeverityLevel = missingPct >= 20 ? 'Critical' : missingPct >= 8 ? 'High' : 'Medium';
      issues.push({
        id: makeId('qi_null'),
        dimension: 'completeness',
        severity,
        status: 'Open',
        column: col.name,
        title: `Missing values in ${col.name}`,
        description: `${colProf.nullCount} rows (${missingPct.toFixed(1)}%) have empty or null values in "${col.name}".`,
        affectedCount: colProf.nullCount,
        evidence: `${colProf.nullCount} of ${profile.rowCount} cells are null/blank`,
        suggestedOperation: 'fill_missing',
      });
    }

    if (colProf && colProf.nonNullCount === 0) {
      issues.push({
        id: makeId('qi_empty_col'),
        dimension: 'completeness',
        severity: 'High',
        status: 'Open',
        column: col.name,
        title: `Empty column: ${col.name}`,
        description: `Column "${col.name}" contains no non-null values and adds noise to analysis.`,
        affectedCount: profile.rowCount,
        evidence: `100% null across ${profile.rowCount} rows`,
        suggestedOperation: 'remove_empty_columns',
      });
    }

    if (col.type === 'number') {
      let colInvalid = 0;
      for (const row of dataset.rows) {
        const val = row[col.name];
        if (!isNullish(val) && parseNumeric(val) === null) {
          colInvalid++;
        }
      }
      if (colInvalid > 0) {
        invalidCells += colInvalid;
        issues.push({
          id: makeId('qi_num'),
          dimension: 'validity',
          severity: colInvalid > 10 ? 'High' : 'Medium',
          status: 'Open',
          column: col.name,
          title: `Non-numeric entries in ${col.name}`,
          description: `${colInvalid} non-null values in numeric column "${col.name}" cannot be parsed as numbers.`,
          affectedCount: colInvalid,
          evidence: `${colInvalid} invalid numeric values detected`,
          suggestedOperation: 'cast_type',
        });
      }
    } else if (col.type === 'date') {
      let colInvalid = 0;
      for (const row of dataset.rows) {
        const val = row[col.name];
        if (!isNullish(val) && parseDateValue(val) === null) {
          colInvalid++;
        }
      }
      if (colInvalid > 0) {
        invalidCells += colInvalid;
        issues.push({
          id: makeId('qi_date'),
          dimension: 'validity',
          severity: 'High',
          status: 'Open',
          column: col.name,
          title: `Invalid date formats in ${col.name}`,
          description: `${colInvalid} values in "${col.name}" failed strict calendar date parsing.`,
          affectedCount: colInvalid,
          evidence: `${colInvalid} unparseable dates`,
          suggestedOperation: 'normalize_dates',
        });
      }
    } else if (col.type === 'string') {
      let leadingTrailingSpaces = 0;
      const lowerToOriginals = new Map<string, Set<string>>();
      for (const row of dataset.rows) {
        const val = row[col.name];
        if (isNullish(val)) continue;
        const s = String(val);
        if (s !== s.trim()) leadingTrailingSpaces++;
        const key = s.trim().toLowerCase();
        if (!lowerToOriginals.has(key)) lowerToOriginals.set(key, new Set());
        lowerToOriginals.get(key)!.add(s.trim());
      }
      if (leadingTrailingSpaces > 0) {
        inconsistencyCount += leadingTrailingSpaces;
        issues.push({
          id: makeId('qi_ws'),
          dimension: 'consistency',
          severity: 'Low',
          status: 'Open',
          column: col.name,
          title: `Leading or trailing whitespace in ${col.name}`,
          description: `${leadingTrailingSpaces} cells contain un-trimmed whitespace that can fragment groupings.`,
          affectedCount: leadingTrailingSpaces,
          evidence: `${leadingTrailingSpaces} values have extra whitespace`,
          suggestedOperation: 'trim_whitespace',
        });
      }
      const casingConflicts = Array.from(lowerToOriginals.values()).filter((set) => set.size > 1);
      if (casingConflicts.length > 0) {
        const affected = casingConflicts.length;
        inconsistencyCount += affected * 2;
        const sampleConflict = Array.from(casingConflicts[0]).join(' vs ');
        issues.push({
          id: makeId('qi_case'),
          dimension: 'consistency',
          severity: 'Medium',
          status: 'Open',
          column: col.name,
          title: `Inconsistent category casing in ${col.name}`,
          description: `${affected} categories in "${col.name}" appear with conflicting capitalization (e.g., ${sampleConflict}).`,
          affectedCount: affected,
          evidence: `Conflicting variants: ${sampleConflict}`,
          suggestedOperation: 'standardize_case',
        });
      }
    }
  }

  if (profile.duplicateRows > 0) {
    const dupPct = (profile.duplicateRows / Math.max(1, profile.rowCount)) * 100;
    issues.push({
      id: makeId('qi_dup'),
      dimension: 'uniqueness',
      severity: dupPct >= 5 ? 'High' : 'Medium',
      status: 'Open',
      title: 'Duplicate records detected',
      description: `${profile.duplicateRows} exact duplicate rows (${dupPct.toFixed(1)}%) inflate aggregations.`,
      affectedCount: profile.duplicateRows,
      evidence: `${profile.duplicateRows} identical row signatures`,
      suggestedOperation: 'remove_duplicates',
    });
  }

  const validity = Math.max(0, Math.min(100, ((totalCells - invalidCells) / totalCells) * 100));
  const consistency = Math.max(0, Math.min(100, ((totalCells - inconsistencyCount) / totalCells) * 100));
  const uniqueness = Math.max(
    0,
    Math.min(100, ((Math.max(1, profile.rowCount) - profile.duplicateRows) / Math.max(1, profile.rowCount)) * 100)
  );

  let freshness = 95;
  const dateCols = profile.columns.filter((c) => c.type === 'date' && c.date && c.date.latest !== '—');
  if (dateCols.length > 0) {
    const latestTs = Math.max(...dateCols.map((c) => new Date(c.date!.latest).getTime()));
    const ageDays = Math.max(0, (Date.now() - latestTs) / 86400000);
    freshness = ageDays <= 30 ? 100 : ageDays <= 180 ? 88 : ageDays <= 365 ? 74 : 60;
  }

  const dimensions: DataQualityDimension[] = [
    {
      key: 'completeness',
      label: 'Completeness',
      score: Number(completeness.toFixed(1)),
      weight: 0.3,
      description: 'Percentage of non-null cells across the entire dataset.',
      formula: '((Total Cells - Missing Cells) / Total Cells) × 100',
    },
    {
      key: 'validity',
      label: 'Validity',
      score: Number(validity.toFixed(1)),
      weight: 0.25,
      description: 'Percentage of values conforming to detected numeric or date schemas.',
      formula: '((Total Cells - Invalid Type Cells) / Total Cells) × 100',
    },
    {
      key: 'consistency',
      label: 'Consistency',
      score: Number(consistency.toFixed(1)),
      weight: 0.2,
      description: 'Absence of whitespace padding and conflicting categorical casing.',
      formula: '((Total Cells - Inconsistent Format Cells) / Total Cells) × 100',
    },
    {
      key: 'uniqueness',
      label: 'Uniqueness',
      score: Number(uniqueness.toFixed(1)),
      weight: 0.15,
      description: 'Ratio of distinct rows to total rows.',
      formula: '((Total Rows - Duplicate Rows) / Total Rows) × 100',
    },
    {
      key: 'freshness',
      label: 'Freshness',
      score: Number(freshness.toFixed(1)),
      weight: 0.1,
      description: 'Recency of the latest observed record timestamp.',
      formula: 'Deterministic recency bracket from max date column',
    },
  ];

  const overallScore = Number(
    dimensions.reduce((acc, d) => acc + d.score * d.weight, 0).toFixed(1)
  );

  return {
    datasetId: dataset.id,
    overallScore,
    formulaDescription:
      '0.30×Completeness + 0.25×Validity + 0.20×Consistency + 0.15×Uniqueness + 0.10×Freshness',
    dimensions,
    issues,
    calculatedAt: new Date().toISOString(),
  };
}

export function applyCleaningOperation(
  rows: DataRow[],
  columns: DatasetColumn[],
  op: CleaningOperation
): { rows: DataRow[]; columns: DatasetColumn[]; summary: string } {
  let nextRows = rows.map((r) => ({ ...r }));
  let nextCols = columns.map((c) => ({ ...c }));
  let summary = '';

  switch (op.type) {
    case 'remove_duplicates': {
      const seen = new Set<string>();
      const filtered: DataRow[] = [];
      for (const row of nextRows) {
        const sig = nextCols.map((c) => (isNullish(row[c.name]) ? '__NULL__' : String(row[c.name]))).join('\u0001');
        if (!seen.has(sig)) {
          seen.add(sig);
          filtered.push(row);
        }
      }
      const removed = nextRows.length - filtered.length;
      nextRows = filtered;
      summary = `Removed ${removed} duplicate row${removed === 1 ? '' : 's'}.`;
      break;
    }

    case 'remove_empty_rows': {
      const before = nextRows.length;
      nextRows = nextRows.filter((row) => nextCols.some((c) => !isNullish(row[c.name])));
      const removed = before - nextRows.length;
      summary = `Removed ${removed} completely empty row${removed === 1 ? '' : 's'}.`;
      break;
    }

    case 'remove_empty_columns': {
      const nonEmptyCols = nextCols.filter((c) => nextRows.some((r) => !isNullish(r[c.name])));
      const removedCount = nextCols.length - nonEmptyCols.length;
      const keepNames = new Set(nonEmptyCols.map((c) => c.name));
      nextRows = nextRows.map((row) => {
        const cleaned: DataRow = {};
        for (const key of Object.keys(row)) {
          if (keepNames.has(key)) cleaned[key] = row[key];
        }
        return cleaned;
      });
      nextCols = nonEmptyCols;
      summary = `Removed ${removedCount} empty column${removedCount === 1 ? '' : 's'}.`;
      break;
    }

    case 'trim_whitespace': {
      let touched = 0;
      const targetCols = op.column ? nextCols.filter((c) => c.name === op.column) : nextCols;
      for (const row of nextRows) {
        for (const col of targetCols) {
          const val = row[col.name];
          if (typeof val === 'string') {
            const trimmed = val.trim().replace(/\s+/g, ' ');
            if (trimmed !== val) {
              row[col.name] = trimmed;
              touched++;
            }
          }
        }
      }
      summary = `Trimmed whitespace across ${touched} cell${touched === 1 ? '' : 's'}.`;
      break;
    }

    case 'standardize_case': {
      if (!op.column) throw new Error('Column is required for case standardization.');
      const mode = op.caseMode ?? 'title';
      let touched = 0;
      for (const row of nextRows) {
        const val = row[op.column];
        if (typeof val === 'string' && val.trim() !== '') {
          const trimmed = val.trim();
          let converted = trimmed;
          if (mode === 'lower') converted = trimmed.toLowerCase();
          else if (mode === 'upper') converted = trimmed.toUpperCase();
          else {
            converted = trimmed
              .toLowerCase()
              .replace(/\b\w/g, (ch) => ch.toUpperCase());
          }
          if (converted !== val) {
            row[op.column] = converted;
            touched++;
          }
        }
      }
      summary = `Standardized text casing (${mode}) for ${touched} values in "${op.column}".`;
      break;
    }

    case 'fill_missing': {
      if (!op.column) throw new Error('Column is required for missing value handling.');
      const strategy = op.fillStrategy ?? 'median';
      if (strategy === 'drop_rows') {
        const before = nextRows.length;
        nextRows = nextRows.filter((r) => !isNullish(r[op.column!]));
        summary = `Dropped ${before - nextRows.length} rows with missing "${op.column}".`;
        break;
      }
      let fillVal: string | number = op.customValue ?? '';
      if (strategy === 'mean' || strategy === 'median') {
        const nums = nextRows
          .map((r) => parseNumeric(r[op.column!]))
          .filter((n): n is number => n !== null)
          .sort((a, b) => a - b);
        if (!nums.length) throw new Error(`No numeric values in "${op.column}" to compute ${strategy}.`);
        fillVal =
          strategy === 'mean'
            ? Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2))
            : Number(calcMedian(nums).toFixed(2));
      } else if (strategy === 'mode') {
        const counts = new Map<string, number>();
        for (const r of nextRows) {
          const v = r[op.column!];
          if (!isNullish(v)) {
            const k = String(v);
            counts.set(k, (counts.get(k) ?? 0) + 1);
          }
        }
        const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0];
        if (!top) throw new Error(`No non-null values in "${op.column}" to compute mode.`);
        fillVal = top[0];
      }
      let filled = 0;
      for (const row of nextRows) {
        if (isNullish(row[op.column])) {
          row[op.column] = fillVal;
          filled++;
        }
      }
      summary = `Filled ${filled} missing values in "${op.column}" using ${strategy} (${fillVal}).`;
      break;
    }

    case 'rename_column': {
      if (!op.column || !op.newName?.trim()) throw new Error('Source column and new name are required.');
      const cleanName = op.newName.trim();
      if (nextCols.some((c) => c.name === cleanName && c.name !== op.column)) {
        throw new Error(`Column "${cleanName}" already exists.`);
      }
      nextCols = nextCols.map((c) => (c.name === op.column ? { ...c, name: cleanName } : c));
      nextRows = nextRows.map((row) => {
        const updated: DataRow = {};
        for (const key of Object.keys(row)) {
          updated[key === op.column ? cleanName : key] = row[key];
        }
        return updated;
      });
      summary = `Renamed column "${op.column}" to "${cleanName}".`;
      break;
    }

    case 'cast_type': {
      if (!op.column || !op.targetType) throw new Error('Column and target type are required.');
      let converted = 0;
      for (const row of nextRows) {
        const val = row[op.column];
        if (isNullish(val)) continue;
        if (op.targetType === 'number') {
          const n = parseNumeric(val);
          row[op.column] = n;
          converted++;
        } else if (op.targetType === 'date') {
          const d = parseDateValue(val);
          row[op.column] = d ? d.toISOString().slice(0, 10) : null;
          converted++;
        } else if (op.targetType === 'string') {
          row[op.column] = String(val);
          converted++;
        } else if (op.targetType === 'boolean') {
          const s = String(val).toLowerCase();
          row[op.column] = s === 'true' || s === '1' || s === 'yes';
          converted++;
        }
      }
      nextCols = nextCols.map((c) => (c.name === op.column ? { ...c, type: op.targetType! } : c));
      summary = `Converted "${op.column}" to ${op.targetType} across ${converted} cells.`;
      break;
    }

    case 'normalize_dates': {
      if (!op.column) throw new Error('Date column is required.');
      let fixed = 0;
      for (const row of nextRows) {
        const val = row[op.column];
        if (isNullish(val)) continue;
        const d = parseDateValue(val);
        if (d) {
          const iso = d.toISOString().slice(0, 10);
          if (iso !== val) {
            row[op.column] = iso;
            fixed++;
          }
        } else {
          row[op.column] = null;
          fixed++;
        }
      }
      summary = `Normalized ${fixed} date values in "${op.column}" to ISO YYYY-MM-DD.`;
      break;
    }

    case 'filter_rows': {
      if (!op.filter) throw new Error('Filter rule is required.');
      const before = nextRows.length;
      nextRows = applyFilters(nextRows, [op.filter]);
      summary = `Filtered dataset from ${before} to ${nextRows.length} rows (${op.filter.column} ${op.filter.operator} ${op.filter.value}).`;
      break;
    }
  }

  return { rows: nextRows, columns: nextCols, summary };
}

export function buildProvenance(params: {
  label?: ProvenanceLabel;
  dataset: Dataset;
  sourceColumns: string[];
  operation: string;
  formula: string;
  rowsConsidered: number;
  appliedFilters?: DataFilter[];
  dateRange?: string;
  aiInvolvement?: string;
  evidenceSummary: string;
}): ProvenanceRecord {
  return {
    id: makeId('prov'),
    label: params.label ?? 'Calculated by Datara',
    datasetId: params.dataset.id,
    datasetName: params.dataset.name,
    sourceColumns: params.sourceColumns,
    operation: params.operation,
    formula: params.formula,
    rowsConsidered: params.rowsConsidered,
    totalRows: params.dataset.rows.length,
    appliedFilters: (params.appliedFilters ?? []).map((f) => `${f.column} ${f.operator} "${f.value}"`),
    dateRange: params.dateRange,
    calculatedAt: new Date().toISOString(),
    engine: ENGINE_NAME,
    aiInvolvement: params.aiInvolvement ?? 'None — pure deterministic calculation',
    evidenceSummary: params.evidenceSummary,
  };
}

export function aggregateValues(values: number[], agg: AggregationType, rawNonNullCount: number, distinctCount: number): number | null {
  if (agg === 'count') return rawNonNullCount;
  if (agg === 'distinct_count') return distinctCount;
  if (!values.length) return null;

  switch (agg) {
    case 'sum':
      return values.reduce((a, b) => a + b, 0);
    case 'avg':
      return values.reduce((a, b) => a + b, 0) / values.length;
    case 'min':
      return Math.min(...values);
    case 'max':
      return Math.max(...values);
    case 'median': {
      const sorted = [...values].sort((a, b) => a - b);
      return calcMedian(sorted);
    }
    case 'variance': {
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      return values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
    }
    case 'stddev': {
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      const v = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
      return Math.sqrt(v);
    }
    default:
      return null;
  }
}

export function computeAggregation(
  dataset: Dataset,
  options: {
    metricColumn: string;
    aggregation: AggregationType;
    dimensionColumn?: string;
    filters?: DataFilter[];
    sortOrder?: 'desc' | 'asc' | 'none';
    limit?: number;
  }
): {
  value: number | null;
  breakdown: { label: string; value: number; count: number }[];
  provenance: ProvenanceRecord;
} {
  const filteredRows = applyFilters(dataset.rows, options.filters ?? []);
  const nums: number[] = [];
  const distinctSet = new Set<string>();
  let nonNullCount = 0;

  for (const row of filteredRows) {
    const val = row[options.metricColumn];
    if (!isNullish(val)) {
      nonNullCount++;
      distinctSet.add(String(val));
      const n = parseNumeric(val);
      if (n !== null) nums.push(n);
    }
  }

  const totalValue = aggregateValues(nums, options.aggregation, nonNullCount, distinctSet.size);

  let breakdown: { label: string; value: number; count: number }[] = [];
  if (options.dimensionColumn) {
    const groups = new Map<string, { nums: number[]; nonNull: number; distinct: Set<string> }>();
    for (const row of filteredRows) {
      const dimRaw = row[options.dimensionColumn];
      const dimLabel = isNullish(dimRaw) ? '(Blank)' : String(dimRaw);
      if (!groups.has(dimLabel)) {
        groups.set(dimLabel, { nums: [], nonNull: 0, distinct: new Set() });
      }
      const g = groups.get(dimLabel)!;
      const val = row[options.metricColumn];
      if (!isNullish(val)) {
        g.nonNull++;
        g.distinct.add(String(val));
        const n = parseNumeric(val);
        if (n !== null) g.nums.push(n);
      }
    }

    breakdown = Array.from(groups.entries())
      .map(([label, g]) => ({
        label,
        value: aggregateValues(g.nums, options.aggregation, g.nonNull, g.distinct.size) ?? 0,
        count: g.nonNull,
      }))
      .filter((b) => Number.isFinite(b.value));

    const dimColMeta = dataset.columns.find((c) => c.name === options.dimensionColumn);
    if (dimColMeta?.type === 'date' && options.sortOrder !== 'desc') {
      breakdown.sort((a, b) => a.label.localeCompare(b.label));
    } else if (options.sortOrder === 'asc') {
      breakdown.sort((a, b) => a.value - b.value);
    } else if (options.sortOrder !== 'none') {
      breakdown.sort((a, b) => b.value - a.value);
    }

    if (options.limit && options.limit > 0) {
      breakdown = breakdown.slice(0, options.limit);
    }
  }

  const sourceCols = [options.metricColumn, ...(options.dimensionColumn ? [options.dimensionColumn] : [])];
  const provenance = buildProvenance({
    dataset,
    sourceColumns: sourceCols,
    operation: `${options.aggregation.toUpperCase()}(${options.metricColumn})${options.dimensionColumn ? ` GROUP BY ${options.dimensionColumn}` : ''}`,
    formula: `${options.aggregation}(${options.metricColumn}) over ${filteredRows.length} filtered rows`,
    rowsConsidered: filteredRows.length,
    appliedFilters: options.filters,
    evidenceSummary: `${options.aggregation.toUpperCase()} = ${totalValue !== null ? totalValue.toFixed(2) : 'N/A'} across ${nonNullCount} non-null records`,
  });

  return { value: totalValue, breakdown, provenance };
}

export function calculateKPI(dataset: Dataset, kpi: KPIDefinition): KPIResult {
  const agg = computeAggregation(dataset, {
    metricColumn: kpi.metricColumn,
    aggregation: kpi.aggregation,
    dimensionColumn: kpi.dimensionColumn,
    filters: kpi.filters,
    sortOrder: 'desc',
    limit: 12,
  });

  let previousValue: number | null = null;
  let growthPct: number | null = null;

  const dateCol = dataset.columns.find((c) => c.type === 'date');
  if (dateCol) {
    const byPeriod = computeAggregation(dataset, {
      metricColumn: kpi.metricColumn,
      aggregation: kpi.aggregation,
      dimensionColumn: dateCol.name,
      filters: kpi.filters,
      sortOrder: 'none',
    });
    const sorted = [...byPeriod.breakdown].sort((a, b) => a.label.localeCompare(b.label));
    if (sorted.length >= 2) {
      const curr = sorted[sorted.length - 1].value;
      const prev = sorted[sorted.length - 2].value;
      previousValue = prev;
      if (prev !== 0) {
        growthPct = ((curr - prev) / Math.abs(prev)) * 100;
      }
    }
  }

  return {
    kpiId: kpi.id,
    value: agg.value,
    formattedValue: formatValue(agg.value, kpi.format),
    previousValue,
    growthPct,
    breakdown: agg.breakdown.map((b) => ({ label: b.label, value: b.value })),
    provenance: agg.provenance,
  };
}

export function computeCorrelationMatrix(
  dataset: Dataset,
  numericColumns?: string[]
): {
  columns: string[];
  pairs: { colA: string; colB: string; r: number; n: number; strength: string }[];
  provenance: ProvenanceRecord;
} {
  const cols =
    numericColumns ?? dataset.columns.filter((c) => c.type === 'number').map((c) => c.name);
  const pairs: { colA: string; colB: string; r: number; n: number; strength: string }[] = [];

  for (let i = 0; i < cols.length; i++) {
    for (let j = i + 1; j < cols.length; j++) {
      const colA = cols[i];
      const colB = cols[j];
      const xs: number[] = [];
      const ys: number[] = [];
      for (const row of dataset.rows) {
        const x = parseNumeric(row[colA]);
        const y = parseNumeric(row[colB]);
        if (x !== null && y !== null) {
          xs.push(x);
          ys.push(y);
        }
      }
      if (xs.length < 3) continue;
      const meanX = xs.reduce((a, b) => a + b, 0) / xs.length;
      const meanY = ys.reduce((a, b) => a + b, 0) / ys.length;
      let num = 0;
      let denX = 0;
      let denY = 0;
      for (let k = 0; k < xs.length; k++) {
        const dx = xs[k] - meanX;
        const dy = ys[k] - meanY;
        num += dx * dy;
        denX += dx * dx;
        denY += dy * dy;
      }
      const denom = Math.sqrt(denX * denY);
      const r = denom === 0 ? 0 : num / denom;
      const absR = Math.abs(r);
      const strength =
        absR >= 0.75 ? 'Strong' : absR >= 0.45 ? 'Moderate' : absR >= 0.2 ? 'Weak' : 'Negligible';
      pairs.push({ colA, colB, r: Number(r.toFixed(3)), n: xs.length, strength });
    }
  }

  pairs.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));

  return {
    columns: cols,
    pairs,
    provenance: buildProvenance({
      dataset,
      sourceColumns: cols,
      operation: 'Pearson Correlation Matrix',
      formula: 'r = Σ((x - x̄)(y - ȳ)) / √(Σ(x - x̄)² · Σ(y - ȳ)²)',
      rowsConsidered: dataset.rows.length,
      evidenceSummary:
        pairs.length > 0
          ? `Strongest correlation: ${pairs[0].colA} vs ${pairs[0].colB} (r = ${pairs[0].r})`
          : 'Insufficient numeric column pairs',
    }),
  };
}

export function detectAnomalies(dataset: Dataset, profile: DatasetProfile): AnomalyRecord[] {
  const anomalies: AnomalyRecord[] = [];
  const labelCol =
    dataset.columns.find((c) => c.type === 'date')?.name ??
    dataset.columns.find((c) => c.type === 'string')?.name ??
    dataset.columns[0]?.name;

  for (const colProf of profile.columns) {
    if (colProf.type !== 'number' || !colProf.numeric) continue;
    const { mean, stddev } = colProf.numeric;
    if (stddev === 0 || colProf.nonNullCount < 5) continue;

    dataset.rows.forEach((row, idx) => {
      const val = parseNumeric(row[colProf.name]);
      if (val === null) return;
      const z = (val - mean) / stddev;
      if (Math.abs(z) >= 2.2) {
        const deviationPct = mean !== 0 ? ((val - mean) / Math.abs(mean)) * 100 : 0;
        const absZ = Math.abs(z);
        const severity: SeverityLevel =
          absZ >= 3.5 ? 'Critical' : absZ >= 2.8 ? 'High' : absZ >= 2.4 ? 'Medium' : 'Low';
        const direction = z > 0 ? 'spike' : 'drop';
        const dimLabel = labelCol && !isNullish(row[labelCol]) ? String(row[labelCol]) : `Row ${idx + 1}`;
        const evidence = `Observed ${formatValue(val, 'number')} vs baseline mean ${formatValue(mean, 'number')} (z = ${z.toFixed(2)}, ${deviationPct >= 0 ? '+' : ''}${deviationPct.toFixed(1)}%) at ${dimLabel}.`;

        anomalies.push({
          id: makeId('anom'),
          workspaceId: dataset.workspaceId,
          datasetId: dataset.id,
          metricColumn: colProf.name,
          dimensionLabel: dimLabel,
          rowIndex: idx + 1,
          observedValue: val,
          baselineMean: Number(mean.toFixed(2)),
          zScore: Number(z.toFixed(2)),
          deviationPct: Number(deviationPct.toFixed(1)),
          direction,
          severity,
          status: 'New',
          title: `${direction === 'spike' ? 'Unusual Spike' : 'Unusual Drop'} in ${colProf.name}`,
          evidence,
          detectedAt: new Date().toISOString(),
          provenance: buildProvenance({
            dataset,
            sourceColumns: labelCol ? [colProf.name, labelCol] : [colProf.name],
            operation: 'Deterministic Z-Score Anomaly Detection',
            formula: 'z = (x - μ) / σ; flagged when |z| ≥ 2.2',
            rowsConsidered: colProf.nonNullCount,
            evidenceSummary: evidence,
          }),
        });
      }
    });
  }

  return anomalies.sort((a, b) => Math.abs(b.zScore) - Math.abs(a.zScore)).slice(0, 25);
}

export function computeForecast(
  dataset: Dataset,
  dateColumn: string,
  metricColumn: string,
  horizon = 6
): ForecastResult {
  const grouped = new Map<string, number>();
  for (const row of dataset.rows) {
    const d = parseDateValue(row[dateColumn]);
    const v = parseNumeric(row[metricColumn]);
    if (!d || v === null) continue;
    const period = d.toISOString().slice(0, 7);
    grouped.set(period, (grouped.get(period) ?? 0) + v);
  }

  const sorted = Array.from(grouped.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  if (sorted.length < 3) {
    throw new Error(
      `Insufficient historical periods (${sorted.length} found). At least 3 distinct monthly periods are required to compute a deterministic forecast.`
    );
  }

  const n = sorted.length;
  const xs = sorted.map((_, i) => i);
  const ys = sorted.map(([, val]) => val);
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;

  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - meanX) * (ys[i] - meanY);
    den += (xs[i] - meanX) ** 2;
  }
  const slope = den === 0 ? 0 : num / den;
  const intercept = meanY - slope * meanX;

  const residuals = ys.map((y, i) => y - (slope * i + intercept));
  const ssRes = residuals.reduce((acc, r) => acc + r * r, 0);
  const ssTot = ys.reduce((acc, y) => acc + (y - meanY) ** 2, 0);
  const rSquared = ssTot === 0 ? 1 : Math.max(0, 1 - ssRes / ssTot);
  const stdErr = n > 2 ? Math.sqrt(ssRes / (n - 2)) : 0;

  const points: ForecastPoint[] = sorted.map(([period, actual]) => ({
    period,
    actual: Number(actual.toFixed(2)),
    forecast: null,
    lowerBound: null,
    upperBound: null,
    isForecast: false,
  }));

  const [lastYear, lastMonth] = sorted[sorted.length - 1][0].split('-').map(Number);

  for (let h = 1; h <= horizon; h++) {
    const idx = n - 1 + h;
    const d = new Date(Date.UTC(lastYear, lastMonth - 1 + h, 1));
    const period = d.toISOString().slice(0, 7);
    const pred = slope * idx + intercept;
    const margin = 1.96 * stdErr * Math.sqrt(1 + 1 / n + ((idx - meanX) ** 2) / Math.max(1, den));
    points.push({
      period,
      actual: null,
      forecast: Number(pred.toFixed(2)),
      lowerBound: Number((pred - margin).toFixed(2)),
      upperBound: Number((pred + margin).toFixed(2)),
      isForecast: true,
    });
  }

  const lastActual = ys[ys.length - 1];
  const endForecast = points[points.length - 1].forecast ?? lastActual;
  const deltaPct = lastActual !== 0 ? ((endForecast - lastActual) / Math.abs(lastActual)) * 100 : 0;

  const summaryText = `Linear least-squares projection over ${n} historical periods (${sorted[0][0]} to ${sorted[n - 1][0]}) predicts ${metricColumn} moving from ${formatValue(lastActual, 'compact')} to ${formatValue(endForecast, 'compact')} (${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(1)}%) over the next ${horizon} periods (R² = ${rSquared.toFixed(2)}).`;

  return {
    datasetId: dataset.id,
    dateColumn,
    metricColumn,
    horizon,
    method: 'Ordinary Least Squares Trend with 95% Prediction Interval',
    rSquared: Number(rSquared.toFixed(3)),
    slope: Number(slope.toFixed(2)),
    points,
    summaryText,
    provenance: buildProvenance({
      label: 'Forecast',
      dataset,
      sourceColumns: [dateColumn, metricColumn],
      operation: `OLS Time-Series Forecast (horizon=${horizon})`,
      formula: 'ŷ = β₀ + β₁·t ± 1.96·SE·√(1 + 1/n + (t - t̄)²/Σ(tᵢ - t̄)²)',
      rowsConsidered: dataset.rows.length,
      dateRange: `${sorted[0][0]} → ${sorted[n - 1][0]}`,
      evidenceSummary: summaryText,
    }),
  };
}

export function computeWhatIfScenario(
  dataset: Dataset,
  kpis: KPIDefinition[],
  name: string,
  description: string,
  assumptions: ScenarioAssumption[]
): WhatIfScenario {
  const simulatedRows: DataRow[] = dataset.rows.map((row) => {
    const copy: DataRow = { ...row };
    for (const a of assumptions) {
      if (a.filterColumn && a.filterValue) {
        const matchVal = String(copy[a.filterColumn] ?? '').toLowerCase();
        if (matchVal !== a.filterValue.toLowerCase()) continue;
      }
      const curr = parseNumeric(copy[a.column]);
      if (curr === null) continue;
      if (a.adjustmentType === 'percent_change') {
        copy[a.column] = Number((curr * (1 + a.value / 100)).toFixed(4));
      } else {
        copy[a.column] = Number((curr + a.value).toFixed(4));
      }
    }
    return copy;
  });

  const simDataset: Dataset = { ...dataset, rows: simulatedRows };
  const datasetKpis = kpis.filter((k) => k.datasetId === dataset.id);

  const results = datasetKpis.map((kpi) => {
    const actualRes = computeAggregation(dataset, {
      metricColumn: kpi.metricColumn,
      aggregation: kpi.aggregation,
      filters: kpi.filters,
    });
    const simRes = computeAggregation(simDataset, {
      metricColumn: kpi.metricColumn,
      aggregation: kpi.aggregation,
      filters: kpi.filters,
    });
    const actualValue = actualRes.value ?? 0;
    const scenarioValue = simRes.value ?? 0;
    const absoluteChange = scenarioValue - actualValue;
    const percentageChange = actualValue !== 0 ? (absoluteChange / Math.abs(actualValue)) * 100 : 0;

    return {
      kpiId: kpi.id,
      kpiName: kpi.name,
      actualValue: Number(actualValue.toFixed(2)),
      scenarioValue: Number(scenarioValue.toFixed(2)),
      absoluteChange: Number(absoluteChange.toFixed(2)),
      percentageChange: Number(percentageChange.toFixed(2)),
      format: kpi.format,
    };
  });

  return {
    id: makeId('scen'),
    workspaceId: dataset.workspaceId,
    datasetId: dataset.id,
    name,
    description,
    assumptions,
    results,
    createdAt: new Date().toISOString(),
    provenance: buildProvenance({
      label: 'Hypothetical scenario',
      dataset,
      sourceColumns: assumptions.map((a) => a.column),
      operation: `What-If Simulation (${assumptions.length} assumptions)`,
      formula: assumptions
        .map((a) =>
          a.adjustmentType === 'percent_change'
            ? `${a.column} × (1 + ${a.value}%)`
            : `${a.column} + ${a.value}`
        )
        .join('; '),
      rowsConsidered: dataset.rows.length,
      evidenceSummary: `Hypothetical simulation evaluated against ${results.length} KPIs without altering source data.`,
    }),
  };
}

export function evaluateGoalProgress(
  dataset: Dataset,
  kpi: KPIDefinition,
  goalInput: Pick<KPIGoal, 'id' | 'workspaceId' | 'datasetId' | 'kpiId' | 'name' | 'goalType' | 'period' | 'targetValue' | 'createdAt'>
): KPIGoal {
  const res = calculateKPI(dataset, kpi);
  const current = res.value ?? 0;
  const target = goalInput.targetValue;
  const variance = current - target;

  let achievementPct = 0;
  let status: GoalStatus = 'Not Started';

  if (goalInput.goalType === 'maximum') {
    achievementPct = current <= target ? 100 : target !== 0 ? Math.max(0, (target / current) * 100) : 0;
    status = current <= target ? 'Achieved' : current <= target * 1.1 ? 'At Risk' : 'Behind Target';
  } else {
    achievementPct = target !== 0 ? (current / target) * 100 : 0;
    if (achievementPct >= 100) status = 'Achieved';
    else if (achievementPct >= 85) status = 'On Track';
    else if (achievementPct >= 65) status = 'Behind Target';
    else if (current === 0) status = 'Not Started';
    else status = 'At Risk';
  }

  return {
    ...goalInput,
    currentValue: Number(current.toFixed(2)),
    variance: Number(variance.toFixed(2)),
    achievementPct: Number(achievementPct.toFixed(1)),
    status,
    provenance: res.provenance,
  };
}

export function computeComparison(params: {
  datasetA: Dataset;
  datasetB?: Dataset;
  type: ComparisonResult['type'];
  metricColumn: string;
  aggregation: AggregationType;
  labelA: string;
  labelB: string;
  filtersA: DataFilter[];
  filtersB: DataFilter[];
  overrideValueB?: number | null;
}): ComparisonResult {
  const resA = computeAggregation(params.datasetA, {
    metricColumn: params.metricColumn,
    aggregation: params.aggregation,
    filters: params.filtersA,
  });

  const dsB = params.datasetB ?? params.datasetA;
  const resB =
    params.overrideValueB !== undefined
      ? { value: params.overrideValueB, provenance: resA.provenance }
      : computeAggregation(dsB, {
          metricColumn: params.metricColumn,
          aggregation: params.aggregation,
          filters: params.filtersB,
        });

  const valueA = resA.value;
  const valueB = resB.value;
  let absoluteChange: number | null = null;
  let percentageChange: number | null = null;
  let direction: ComparisonResult['direction'] = 'unavailable';

  if (valueA !== null && valueB !== null) {
    absoluteChange = Number((valueB - valueA).toFixed(2));
    percentageChange = valueA !== 0 ? Number((((valueB - valueA) / Math.abs(valueA)) * 100).toFixed(2)) : null;
    direction = absoluteChange > 0 ? 'up' : absoluteChange < 0 ? 'down' : 'flat';
  }

  return {
    title: `${params.aggregation.toUpperCase()}(${params.metricColumn}): ${params.labelA} vs ${params.labelB}`,
    type: params.type,
    labelA: params.labelA,
    labelB: params.labelB,
    valueA: valueA !== null ? Number(valueA.toFixed(2)) : null,
    valueB: valueB !== null ? Number(valueB.toFixed(2)) : null,
    absoluteChange,
    percentageChange,
    direction,
    context: `Comparing ${params.labelA} (${resA.provenance.rowsConsidered} rows) against ${params.labelB}.`,
    provenance: buildProvenance({
      label: params.type === 'actual_vs_forecast' ? 'Forecast' : params.type === 'actual_vs_scenario' ? 'Hypothetical scenario' : 'Calculated by Datara',
      dataset: params.datasetA,
      sourceColumns: [params.metricColumn],
      operation: `Comparison (${params.type})`,
      formula: 'Δ = ValueB - ValueA; Δ% = ((ValueB - ValueA) / |ValueA|) × 100',
      rowsConsidered: resA.provenance.rowsConsidered,
      appliedFilters: [...params.filtersA, ...params.filtersB],
      evidenceSummary: `Value A = ${valueA ?? 'N/A'}, Value B = ${valueB ?? 'N/A'}, Change = ${percentageChange !== null ? `${percentageChange}%` : 'N/A'}`,
    }),
  };
}

export function generateDeterministicRecommendations(
  dataset: Dataset,
  quality: DataQualityReport,
  kpis: KPIDefinition[],
  anomalies: AnomalyRecord[],
  goals: KPIGoal[]
): RecommendationRecord[] {
  const recs: RecommendationRecord[] = [];

  const criticalIssues = quality.issues.filter((i) => i.status === 'Open' && (i.severity === 'Critical' || i.severity === 'High'));
  if (criticalIssues.length > 0) {
    const topIssue = criticalIssues[0];
    recs.push({
      id: makeId('rec_qual'),
      workspaceId: dataset.workspaceId,
      datasetId: dataset.id,
      sourceType: 'quality',
      title: `Resolve ${topIssue.title} to strengthen metric reliability`,
      description: `Data quality score is currently ${quality.overallScore}%. ${topIssue.description}`,
      suggestedAction: `Open Data Cleaning and apply "${topIssue.suggestedOperation ?? 'trim_whitespace'}" on ${topIssue.column ?? 'affected rows'}.`,
      priority: topIssue.severity,
      status: 'New',
      relatedMetric: topIssue.column ?? 'Dataset Completeness',
      supportingEvidence: topIssue.evidence,
      createdAt: new Date().toISOString(),
      provenance: buildProvenance({
        label: 'Calculated by Datara',
        dataset,
        sourceColumns: topIssue.column ? [topIssue.column] : [],
        operation: 'Quality Rule Evaluation',
        formula: quality.formulaDescription,
        rowsConsidered: dataset.rows.length,
        evidenceSummary: topIssue.evidence,
      }),
    });
  }

  const topAnomaly = anomalies.find((a) => a.status === 'New');
  if (topAnomaly) {
    recs.push({
      id: makeId('rec_anom'),
      workspaceId: dataset.workspaceId,
      datasetId: dataset.id,
      sourceType: 'anomaly',
      title: `Investigate ${topAnomaly.direction} in ${topAnomaly.metricColumn} (${topAnomaly.dimensionLabel})`,
      description: `${topAnomaly.metricColumn} deviated by ${topAnomaly.deviationPct >= 0 ? '+' : ''}${topAnomaly.deviationPct}% from the dataset mean (z-score ${topAnomaly.zScore}).`,
      suggestedAction: `Audit source transactions around ${topAnomaly.dimensionLabel} and verify whether the variance reflects a data entry error or operational shift.`,
      priority: topAnomaly.severity,
      status: 'New',
      relatedMetric: topAnomaly.metricColumn,
      supportingEvidence: topAnomaly.evidence,
      createdAt: new Date().toISOString(),
      provenance: topAnomaly.provenance,
    });
  }

  for (const goal of goals.filter((g) => g.datasetId === dataset.id && (g.status === 'At Risk' || g.status === 'Behind Target'))) {
    recs.push({
      id: makeId('rec_goal'),
      workspaceId: dataset.workspaceId,
      datasetId: dataset.id,
      sourceType: 'goal',
      title: `Close ${Math.abs(goal.variance).toFixed(0)} gap on "${goal.name}"`,
      description: `Current achievement is ${goal.achievementPct}% (${formatValue(goal.currentValue, 'compact')} vs target ${formatValue(goal.targetValue, 'compact')}).`,
      suggestedAction: `Run a What-If Simulation on ${goal.name} drivers to model the volume or margin lift needed to reach ${formatValue(goal.targetValue, 'compact')}.`,
      priority: goal.status === 'At Risk' ? 'High' : 'Medium',
      status: 'New',
      relatedMetric: goal.name,
      supportingEvidence: `Achievement ${goal.achievementPct}% (${goal.status})`,
      createdAt: new Date().toISOString(),
      provenance: goal.provenance,
    });
  }

  const dsKpis = kpis.filter((k) => k.datasetId === dataset.id);
  if (dsKpis.length > 0 && dsKpis[0].dimensionColumn) {
    const res = calculateKPI(dataset, dsKpis[0]);
    if (res.breakdown && res.breakdown.length >= 2) {
      const top = res.breakdown[0];
      const bottom = res.breakdown[res.breakdown.length - 1];
      recs.push({
        id: makeId('rec_seg'),
        workspaceId: dataset.workspaceId,
        datasetId: dataset.id,
        sourceType: 'kpi',
        title: `Rebalance concentration between ${top.label} and ${bottom.label}`,
        description: `Segment "${top.label}" leads ${dsKpis[0].name} at ${formatValue(top.value, dsKpis[0].format)}, while "${bottom.label}" trails at ${formatValue(bottom.value, dsKpis[0].format)}.`,
        suggestedAction: `Compare ${top.label} vs ${bottom.label} in Comparison Mode to identify conversion or pricing differences.`,
        priority: 'Medium',
        status: 'New',
        relatedMetric: dsKpis[0].name,
        supportingEvidence: `Top segment ${top.label}: ${formatValue(top.value, dsKpis[0].format)} vs lowest ${bottom.label}: ${formatValue(bottom.value, dsKpis[0].format)}`,
        createdAt: new Date().toISOString(),
        provenance: res.provenance,
      });
    }
  }

  return recs;
}
