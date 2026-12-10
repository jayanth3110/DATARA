import React, { useEffect, useMemo, useState } from 'react';
import { Sparkles, RotateCcw, CheckCircle2, AlertCircle } from 'lucide-react';
import type { CleaningOperation, ColumnDataType, Dataset, WorkspaceRole } from '../types/datara';
import { applyCleaningOperation, evaluateDataQuality, makeId, profileDataset } from '../engine/analyticsEngine';

interface CleaningViewProps {
  dataset: Dataset | null;
  userRole: WorkspaceRole;
  userName: string;
  onUpdateDataset: (ds: Dataset) => Promise<void>;
}

export const CleaningView: React.FC<CleaningViewProps> = ({
  dataset,
  userRole,
  userName,
  onUpdateDataset,
}) => {
  const canEdit = userRole !== 'VIEWER';
  const [opType, setOpType] = useState<CleaningOperation['type']>('trim_whitespace');
  const [targetCol, setTargetCol] = useState<string>('');
  const [fillStrategy, setFillStrategy] = useState<'mean' | 'median' | 'mode' | 'custom' | 'drop_rows'>('median');
  const [customVal, setCustomVal] = useState('');
  const [caseMode, setCaseMode] = useState<'title' | 'lower' | 'upper'>('title');
  const [newName, setNewName] = useState('');
  const [targetType, setTargetType] = useState<ColumnDataType>('number');
  const [filterOp, setFilterOp] = useState<'eq' | 'neq' | 'gt' | 'lt' | 'contains'>('eq');
  const [filterVal, setFilterVal] = useState('');

  const [previewResult, setPreviewResult] = useState<{
    datasetId: string;
    op: CleaningOperation;
    summary: string;
    rowsBefore: number;
    rowsAfter: number;
    colsBefore: number;
    colsAfter: number;
    rows: Dataset['rows'];
    columns: Dataset['columns'];
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPreviewResult(null);
    setTargetCol('');
    setNewName('');
    setErrorMsg(null);
    setSuccessMsg(null);
  }, [dataset?.id]);

  const effectiveTargetCol =
    targetCol && dataset?.columns.some((c) => c.name === targetCol) ? targetCol : '';
  const activeColName = effectiveTargetCol || dataset?.columns[0]?.name || '';
  const profile = useMemo(() => (dataset ? profileDataset(dataset) : null), [dataset]);
  const quality = useMemo(() => (dataset && profile ? evaluateDataQuality(dataset, profile) : null), [dataset, profile]);

  if (!dataset || !profile || !quality) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-12 text-center">
        <p className="text-sm text-slate-600">Select a dataset to begin data cleaning.</p>
      </div>
    );
  }

  const buildOperation = (): CleaningOperation => ({
    type: opType,
    column: activeColName,
    fillStrategy,
    customValue: customVal,
    caseMode,
    newName,
    targetType,
    filter: opType === 'filter_rows' ? { id: makeId('f'), column: activeColName, operator: filterOp, value: filterVal } : undefined,
  });

  const handlePreview = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const op = buildOperation();
      const res = applyCleaningOperation(dataset.rows, dataset.columns, op);
      setPreviewResult({
        datasetId: dataset.id,
        op,
        summary: res.summary,
        rowsBefore: dataset.rows.length,
        rowsAfter: res.rows.length,
        colsBefore: dataset.columns.length,
        colsAfter: res.columns.length,
        rows: res.rows,
        columns: res.columns,
      });
    } catch (err) {
      setPreviewResult(null);
      setErrorMsg(err instanceof Error ? err.message : 'Preview failed.');
    }
  };

  const handleConfirmApply = async () => {
    if (!previewResult || previewResult.datasetId !== dataset.id || !dataset.isCleanedView) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const updated: Dataset = {
        ...dataset,
        rows: previewResult.rows,
        columns: previewResult.columns,
        cleanedRows: previewResult.rows,
        cleanedColumns: previewResult.columns,
        isCleanedView: true,
        updatedAt: new Date().toISOString(),
        cleaningHistory: [
          {
            id: makeId('clean'),
            timestamp: new Date().toISOString(),
            actorName: userName,
            operation: previewResult.op,
            summary: previewResult.summary,
            rowsBefore: previewResult.rowsBefore,
            rowsAfter: previewResult.rowsAfter,
            colsBefore: previewResult.colsBefore,
            colsAfter: previewResult.colsAfter,
          },
          ...dataset.cleaningHistory,
        ],
      };
      await onUpdateDataset(updated);
      setSuccessMsg(previewResult.summary);
      setPreviewResult(null);
      setNewName('');
      if (previewResult.op.type === 'rename_column' && previewResult.op.newName?.trim()) {
        setTargetCol(previewResult.op.newName.trim());
      } else if (!updated.columns.some((c) => c.name === targetCol)) {
        setTargetCol('');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to apply transformation.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleSnapshot = async () => {
    if (!canEdit || saving) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setPreviewResult(null);
    setSaving(true);
    try {
      if (dataset.isCleanedView) {
        await onUpdateDataset({
          ...dataset,
          cleanedRows: dataset.rows.map((r) => ({ ...r })),
          cleanedColumns: dataset.columns.map((c) => ({ ...c })),
          rows: dataset.originalRows.map((r) => ({ ...r })),
          columns: dataset.originalColumns.map((c) => ({ ...c })),
          isCleanedView: false,
        });
      } else {
        await onUpdateDataset({
          ...dataset,
          rows: (dataset.cleanedRows ?? dataset.rows).map((r) => ({ ...r })),
          columns: (dataset.cleanedColumns ?? dataset.columns).map((c) => ({ ...c })),
          isCleanedView: true,
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to switch dataset snapshot.');
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreOriginal = async () => {
    if (!canEdit || saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const restoredRows = dataset.originalRows.map((r) => ({ ...r }));
      const restoredColumns = dataset.originalColumns.map((c) => ({ ...c }));
      await onUpdateDataset({
        ...dataset,
        rows: restoredRows,
        columns: restoredColumns,
        cleanedRows: restoredRows,
        cleanedColumns: restoredColumns,
        isCleanedView: true,
        updatedAt: new Date().toISOString(),
        cleaningHistory: [
          {
            id: makeId('clean'),
            timestamp: new Date().toISOString(),
            actorName: userName,
            operation: { type: 'remove_empty_rows' },
            summary: 'Restored dataset to original uploaded snapshot.',
            rowsBefore: dataset.rows.length,
            rowsAfter: dataset.originalRows.length,
            colsBefore: dataset.columns.length,
            colsAfter: dataset.originalColumns.length,
          },
          ...dataset.cleaningHistory,
        ],
      });
      setSuccessMsg('Dataset restored to original uploaded snapshot.');
      setPreviewResult(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to restore original snapshot.');
    } finally {
      setSaving(false);
    }
  };

  const needsColumn = [
    'fill_missing',
    'standardize_case',
    'rename_column',
    'cast_type',
    'normalize_dates',
    'filter_rows',
  ].includes(opType);

  return (
    <div className="space-y-6">
      {/* Compact Header Strip */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-slate-900">{dataset.name}</span>
            <span>·</span>
            <span>
              Quality <strong className="font-mono-tabular text-emerald-700">{quality.overallScore}%</strong>
            </span>
            <span>·</span>
            <span className="font-mono-tabular">
              {dataset.rows.length.toLocaleString()} active / {dataset.originalRows.length.toLocaleString()} original rows
            </span>
          </div>
          <h2 className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900">
            Non-Destructive Cleaning Studio
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!canEdit || saving}
            onClick={handleToggleSnapshot}
            className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:border-emerald-500 disabled:opacity-40 whitespace-nowrap cursor-pointer"
          >
            Viewing: {dataset.isCleanedView ? 'Cleaned Copy' : 'Original Snapshot'}
          </button>
          <button
            type="button"
            disabled={!canEdit || dataset.cleaningHistory.length === 0 || saving}
            onClick={handleRestoreOriginal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:border-amber-500 hover:text-amber-700 disabled:opacity-40 whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Restore Original
          </button>
        </div>
      </div>

      {/* Unified Split-Pane Cleaning Workbench */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="lg:col-span-5 bg-[#F8FAFC] p-5 space-y-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            Configure Transformation
          </h3>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Cleaning Operation</label>
            <select
              value={opType}
              onChange={(e) => {
                setOpType(e.target.value as CleaningOperation['type']);
                setPreviewResult(null);
              }}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
            >
              <option value="trim_whitespace">Trim Whitespace</option>
              <option value="standardize_case">Standardize Category Casing</option>
              <option value="remove_duplicates">Remove Exact Duplicate Rows</option>
              <option value="fill_missing">Handle Missing Values</option>
              <option value="normalize_dates">Normalize Date Formats (ISO)</option>
              <option value="cast_type">Change Column Data Type</option>
              <option value="rename_column">Rename Column</option>
              <option value="remove_empty_rows">Remove Empty Rows</option>
              <option value="remove_empty_columns">Remove Empty Columns</option>
              <option value="filter_rows">Filter Rows Permanently</option>
            </select>
          </div>

          {(needsColumn || opType === 'trim_whitespace') && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Target Column</label>
              <select
                value={activeColName}
                onChange={(e) => setTargetCol(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                {dataset.columns.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} ({c.type})
                  </option>
                ))}
              </select>
            </div>
          )}

          {opType === 'fill_missing' && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Imputation Strategy</label>
                <select
                  value={fillStrategy}
                  onChange={(e) => setFillStrategy(e.target.value as typeof fillStrategy)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                >
                  <option value="median">Median (Numeric)</option>
                  <option value="mean">Mean (Numeric)</option>
                  <option value="mode">Most Frequent Value (Mode)</option>
                  <option value="custom">Custom Value</option>
                  <option value="drop_rows">Drop Rows with Missing Value</option>
                </select>
              </div>
              {fillStrategy === 'custom' && (
                <input
                  type="text"
                  placeholder="Enter replacement value…"
                  value={customVal}
                  onChange={(e) => setCustomVal(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              )}
            </div>
          )}

          {opType === 'standardize_case' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Target Case</label>
              <select
                value={caseMode}
                onChange={(e) => setCaseMode(e.target.value as typeof caseMode)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                <option value="title">Title Case (North America)</option>
                <option value="lower">lowercase</option>
                <option value="upper">UPPERCASE</option>
              </select>
            </div>
          )}

          {opType === 'rename_column' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">New Column Name</label>
              <input
                type="text"
                placeholder="Enter new column name…"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>
          )}

          {opType === 'cast_type' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Target Data Type</label>
              <select
                value={targetType}
                onChange={(e) => setTargetType(e.target.value as ColumnDataType)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                <option value="number">Number</option>
                <option value="string">Text (String)</option>
                <option value="date">Date (ISO)</option>
                <option value="boolean">Boolean</option>
              </select>
            </div>
          )}

          {opType === 'filter_rows' && (
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={filterOp}
                onChange={(e) => setFilterOp(e.target.value as typeof filterOp)}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              >
                <option value="eq">Equals</option>
                <option value="neq">Not Equals</option>
                <option value="gt">Greater Than</option>
                <option value="lt">Less Than</option>
                <option value="contains">Contains</option>
              </select>
              <input
                type="text"
                placeholder="Value…"
                value={filterVal}
                onChange={(e) => setFilterVal(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              />
            </div>
          )}

          {errorMsg && (
            <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-800">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {!dataset.isCleanedView && (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
              <p>You are inspecting the read-only Original Snapshot. Switch back to Cleaned Copy to run transformations.</p>
              {canEdit && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleToggleSnapshot}
                  className="font-semibold text-emerald-700 hover:underline cursor-pointer"
                >
                  Switch to Cleaned Copy
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={!canEdit || !dataset.isCleanedView}
            onClick={handlePreview}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" /> Preview Transformation
          </button>
        </div>

        {/* Right: Preview + Audit Log */}
        <div className="lg:col-span-7 divide-y divide-slate-200">
          <div className="p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Impact Preview
            </h3>
            {!previewResult ? (
              <p className="mt-2.5 text-xs text-slate-500">
                Configure an operation on the left and click <strong>Preview Transformation</strong> to inspect row and column impact before committing changes.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                <div className="rounded-md border border-emerald-200 bg-emerald-50/40 p-3.5 space-y-1">
                  <div className="text-sm font-medium text-slate-900">{previewResult.summary}</div>
                  <div className="text-xs text-slate-600 font-mono-tabular">
                    Rows: {previewResult.rowsBefore} → {previewResult.rowsAfter} · Columns: {previewResult.colsBefore} → {previewResult.colsAfter}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleConfirmApply}
                    className="px-3.5 py-2 text-xs font-semibold rounded-md bg-emerald-700 text-white hover:bg-emerald-800 cursor-pointer"
                  >
                    {saving ? 'Applying…' : 'Confirm & Apply'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewResult(null)}
                    className="px-3 py-2 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Discard
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 mb-3">
              Transformation Audit Log ({dataset.cleaningHistory.length})
            </h3>
            {dataset.cleaningHistory.length === 0 ? (
              <p className="text-xs text-slate-500">No cleaning transformations have been applied to this dataset yet.</p>
            ) : (
              <div className="divide-y divide-slate-200">
                {dataset.cleaningHistory.map((entry) => (
                  <div key={entry.id} className="py-2.5 flex items-start justify-between gap-4 text-xs">
                    <div>
                      <div className="text-slate-900 font-medium">{entry.summary}</div>
                      <div className="text-slate-500 mt-0.5 font-mono-tabular">
                        {entry.actorName} · Rows {entry.rowsBefore}→{entry.rowsAfter}
                      </div>
                    </div>
                    <span className="font-mono-tabular text-slate-400 shrink-0">
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
