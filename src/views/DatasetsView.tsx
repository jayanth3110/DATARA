import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Database,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  Globe,
  MessageSquareText,
  Search,
  ShieldCheck,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import type { Dataset, WorkspaceRole } from '../types/datara';
import { evaluateDataQuality, profileDataset } from '../engine/analyticsEngine';
import { buildDatasetFromPreview, parseUploadedFile, type ParsedWorkbookPreview } from '../utils/fileParsers';
import { exportDatasetCSV, exportDatasetJSON, exportDatasetXLSX } from '../utils/exportHelpers';

interface DatasetsViewProps {
  datasets: Dataset[];
  activeDatasetId: string;
  userRole: WorkspaceRole;
  userId: string;
  userName: string;
  workspaceId: string;
  sharedDashboardCount?: number;
  onNavigateTab?: (tab: 'profiling' | 'dashboards' | 'reports' | 'ai-analyst') => void;
  onSelectDataset: (id: string) => void;
  onCreateDataset: (ds: Dataset) => Promise<void>;
  onUpdateDataset: (ds: Dataset) => Promise<void>;
  onDeleteDataset: (id: string) => Promise<void>;
}

export const DatasetsView: React.FC<DatasetsViewProps> = ({
  datasets,
  activeDatasetId,
  userRole,
  userId,
  userName,
  workspaceId,
  sharedDashboardCount = 0,
  onNavigateTab,
  onSelectDataset,
  onCreateDataset,
  onUpdateDataset,
  onDeleteDataset,
}) => {
  const canEdit = userRole !== 'VIEWER';
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [search, setSearch] = useState('');
  const [formatFilter, setFormatFilter] = useState<'all' | 'csv' | 'xlsx' | 'json'>('all');
  const [isDragging, setIsDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ParsedWorkbookPreview | null>(null);
  const [datasetNameInput, setDatasetNameInput] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmDeleteId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmDeleteId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmDeleteId]);

  const activeDataset = datasets.find((d) => d.id === activeDatasetId) ?? datasets[0] ?? null;

  const workspaceStats = useMemo(() => {
    const totalRows = datasets.reduce((sum, d) => sum + d.rows.length, 0);
    const avgQuality = datasets.length
      ? Math.round(
          datasets.reduce((sum, d) => {
            const prof = profileDataset(d);
            const qual = evaluateDataQuality(d, prof);
            return sum + qual.overallScore;
          }, 0) / datasets.length
        )
      : 0;
    return {
      datasetCount: datasets.length,
      totalRows,
      avgQuality,
      sharedDashboards: sharedDashboardCount,
    };
  }, [datasets, sharedDashboardCount]);

  const filteredDatasets = datasets.filter((d) => {
    const matchesSearch =
      d.name.toLowerCase().includes(search.toLowerCase()) ||
      d.originalFilename.toLowerCase().includes(search.toLowerCase());
    const matchesFmt =
      formatFilter === 'all' ||
      (formatFilter === 'xlsx' ? d.fileFormat === 'xlsx' || d.fileFormat === 'xls' : d.fileFormat === formatFilter);
    return matchesSearch && matchesFmt;
  });

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    setSelectedFile(file);
    try {
      const parsed = await parseUploadedFile(file);
      setPreview(parsed);
      setDatasetNameInput(file.name.replace(/\.[^.]+$/, ''));
    } catch (err) {
      setPreview(null);
      setImportError(err instanceof Error ? err.message : 'Unable to parse file.');
    }
  };

  const handleSheetChange = async (sheetName: string) => {
    if (!selectedFile) return;
    setImportError(null);
    try {
      const parsed = await parseUploadedFile(selectedFile, sheetName);
      setPreview(parsed);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Unable to switch sheet.');
    }
  };

  const handleConfirmImport = async () => {
    if (!preview) return;
    setImporting(true);
    setImportError(null);
    try {
      const ds = buildDatasetFromPreview(preview, datasetNameInput, workspaceId, userId, userName);
      await onCreateDataset(ds);
      onSelectDataset(ds.id);
      setPreview(null);
      setSelectedFile(null);
      setDatasetNameInput('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to save dataset.');
    } finally {
      setImporting(false);
    }
  };

  const handleSaveRename = async (ds: Dataset) => {
    if (!renameText.trim()) return;
    setActionError(null);
    try {
      await onUpdateDataset({ ...ds, name: renameText.trim(), updatedAt: new Date().toISOString() });
      setRenamingId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to rename dataset.');
    }
  };

  const quickActions = [
    {
      id: 'upload',
      label: 'Import dataset',
      hint: 'CSV, Excel or JSON',
      icon: UploadCloud,
      disabled: !canEdit,
      onClick: () => fileInputRef.current?.click(),
    },
    {
      id: 'profiling',
      label: 'Data health & profile',
      hint: activeDataset ? activeDataset.name : 'Quality dimensions',
      icon: Activity,
      disabled: !activeDataset,
      onClick: () => onNavigateTab?.('profiling'),
    },
    {
      id: 'dashboards',
      label: 'Open dashboard',
      hint: 'KPIs & visual widgets',
      icon: BarChart3,
      disabled: false,
      onClick: () => onNavigateTab?.('dashboards'),
    },
    {
      id: 'reports',
      label: 'Generate report',
      hint: 'Executive PDF & CSV',
      icon: FileText,
      disabled: !activeDataset,
      onClick: () => onNavigateTab?.('reports'),
    },
    {
      id: 'ai-analyst',
      label: 'Chat with data',
      hint: 'Grounded Q&A analyst',
      icon: MessageSquareText,
      disabled: !activeDataset,
      onClick: () => onNavigateTab?.('ai-analyst'),
    },
  ];

  return (
    <div className="space-y-6">
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.xlsx,.xls,.json"
        className="hidden"
        onChange={(e) => {
          void handleFileChange(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Studio Module Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <p className="text-xs font-medium text-emerald-700">Workspace Data Foundation · {userName}</p>
          <h2 className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900">
            Datasets &amp; Schema Catalog
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Import CSV, Excel, or JSON files to run deterministic profiling, clean non-destructively, and query live schemas.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 self-start md:self-auto cursor-pointer"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            Import Dataset
          </button>
        )}
      </div>

      {/* Horizontal Hairline Metric Ribbon */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        {[
          { label: 'Workspace Datasets', value: workspaceStats.datasetCount.toLocaleString(), icon: Database },
          { label: 'Rows Analyzed', value: workspaceStats.totalRows.toLocaleString(), icon: FileSpreadsheet },
          { label: 'Avg Data Quality', value: `${workspaceStats.avgQuality}/100`, icon: ShieldCheck },
          { label: 'Shared Dashboards', value: workspaceStats.sharedDashboards.toLocaleString(), icon: Globe },
        ].map((stat) => {
          const Icon = stat.icon;
          return (
            <div key={stat.label} className="px-4 py-3.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <Icon className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="truncate">{stat.label}</span>
              </div>
              <div className="mt-1 text-2xl font-semibold font-mono-tabular text-slate-900">{stat.value}</div>
            </div>
          );
        })}
      </section>

      {/* Flat Command Strip */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-[#F8FAFC] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        {quickActions.map((action) => {
          const Icon = action.icon;
          return (
            <button
              key={action.id}
              type="button"
              disabled={action.disabled}
              onClick={action.onClick}
              className="group flex items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-white disabled:opacity-45 cursor-pointer"
            >
              <Icon className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-slate-900 truncate group-hover:text-emerald-700">
                  {action.label}
                </span>
                <span className="block text-[11px] text-slate-500 truncate">{action.hint}</span>
              </span>
            </button>
          );
        })}
      </section>

      {/* Slim Hairline Dropzone */}
      <section>
        <div
          role="button"
          tabIndex={canEdit ? 0 : -1}
          onClick={() => {
            if (canEdit) fileInputRef.current?.click();
          }}
          onKeyDown={(e) => {
            if (canEdit && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            if (!canEdit) return;
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (!canEdit) return;
            const f = e.dataTransfer.files?.[0];
            if (f) void handleFileChange(f);
          }}
          className={`flex flex-col sm:flex-row items-center justify-between gap-4 rounded-lg border border-dashed px-5 py-4 transition-colors ${
            canEdit ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'
          } ${
            isDragging
              ? 'border-emerald-600 bg-emerald-50/70'
              : 'border-slate-300 bg-[#F8FAFC] hover:border-emerald-500 hover:bg-white'
          }`}
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-emerald-700">
              <UploadCloud className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900">
                {isDragging ? 'Release file to preview and profile' : 'Drop CSV, Excel (.xlsx/.xls), or JSON here'}
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                Up to 15 MB, 100,000 rows and 200 columns · Schema detection, type inference, and 5-dimension profiling run on import
              </p>
            </div>
          </div>
          <span className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0">
            Browse Files
          </span>
        </div>

        {!canEdit && (
          <p className="mt-2 text-xs text-amber-700">
            Viewer role active: switch to Editor, Admin, or Owner to import or modify datasets.
          </p>
        )}

        {importError && (
          <div className="mt-3 flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{importError}</span>
          </div>
        )}

        {preview && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-white p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Dataset Name</label>
                <input
                  type="text"
                  value={datasetNameInput}
                  onChange={(e) => setDatasetNameInput(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
              {preview.sheetNames.length > 1 && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Workbook Sheet</label>
                  <select
                    value={preview.selectedSheet}
                    onChange={(e) => handleSheetChange(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
                  >
                    {preview.sheetNames.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="flex items-end gap-2">
                <button
                  type="button"
                  onClick={handleConfirmImport}
                  disabled={importing}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {importing ? 'Importing…' : `Confirm Import (${preview.rows.length} rows)`}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreview(null);
                    setSelectedFile(null);
                  }}
                  className="px-3 py-2 text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>

            <div className="text-xs text-slate-600 font-mono-tabular">
              {preview.columns.map((c) => `${c.name} (${c.type})`).join(' · ')}
            </div>

            <div className="overflow-x-auto rounded-md border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] text-slate-600 border-b border-slate-200">
                  <tr>
                    {preview.headers.slice(0, 8).map((h) => (
                      <th key={h} className="px-3 py-2 font-medium whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {preview.rows.slice(0, 5).map((r, i) => (
                    <tr key={i} className="hover:bg-slate-50/70">
                      {preview.headers.slice(0, 8).map((h) => (
                        <td key={h} className="px-3 py-1.5 text-slate-900 whitespace-nowrap font-mono-tabular">
                          {r[h] === null || r[h] === undefined ? <span className="text-slate-400">null</span> : String(r[h])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {actionError && (
        <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Catalog Table + Data Preview Unified Studio */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white divide-y divide-slate-200">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-[#F8FAFC]">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            Workspace Datasets ({datasets.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search datasets…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 pr-3 py-1 text-xs rounded-md border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-white border border-slate-200">
              {(['all', 'csv', 'xlsx', 'json'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setFormatFilter(fmt)}
                  className={`px-2 py-1 text-[11px] rounded transition-colors whitespace-nowrap cursor-pointer ${
                    formatFilter === fmt ? 'bg-slate-900 text-white font-medium' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {fmt.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredDatasets.length === 0 ? (
          <div className="p-10 text-center">
            <FileSpreadsheet className="w-7 h-7 text-slate-400 mx-auto mb-2" />
            <p className="text-sm text-slate-900">No datasets match your current filter.</p>
            <p className="mt-1 text-xs text-slate-500">Clear your search or import a new CSV, Excel, or JSON dataset above.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 bg-white">
                <tr>
                  <th className="px-4 py-2.5">Dataset</th>
                  <th className="px-4 py-2.5">Format</th>
                  <th className="px-4 py-2.5 text-right">Rows</th>
                  <th className="px-4 py-2.5 text-right">Columns</th>
                  <th className="px-4 py-2.5">Updated</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredDatasets.map((ds) => {
                  const isActive = ds.id === activeDataset?.id;
                  return (
                    <tr
                      key={ds.id}
                      className={`transition-colors ${isActive ? 'bg-emerald-50/40' : 'hover:bg-slate-50/70'}`}
                    >
                      <td className="px-4 py-2.5">
                        {renamingId === ds.id ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={renameText}
                              onChange={(e) => setRenameText(e.target.value)}
                              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveRename(ds)}
                              className="text-emerald-700 font-medium hover:underline cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingId(null)}
                              className="text-slate-500 hover:text-slate-900 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div>
                            <button
                              type="button"
                              onClick={() => onSelectDataset(ds.id)}
                              className="font-semibold text-slate-900 hover:text-emerald-700 text-left cursor-pointer"
                            >
                              {ds.name}
                            </button>
                            <div className="text-[11px] text-slate-500">
                              {ds.originalFilename} · {ds.ownerName}
                              {isActive ? ' · Active' : ''}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-mono-tabular text-slate-600 uppercase">{ds.fileFormat}</td>
                      <td className="px-4 py-2.5 text-right font-mono-tabular text-slate-900">
                        {ds.rows.length.toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-tabular text-slate-900">
                        {ds.columns.length}
                      </td>
                      <td className="px-4 py-2.5 font-mono-tabular text-slate-500">
                        {new Date(ds.updatedAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onSelectDataset(ds.id)}
                            className="p-1.5 rounded hover:bg-slate-100 text-slate-500 hover:text-slate-900 cursor-pointer"
                            title="Inspect dataset"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingId(ds.id);
                                setRenameText(ds.name);
                              }}
                              className="p-1.5 rounded hover:bg-slate-100 text-slate-500 hover:text-emerald-700 cursor-pointer"
                              title="Rename dataset"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => exportDatasetCSV(ds)}
                            className="p-1.5 rounded hover:bg-slate-100 text-slate-500 hover:text-emerald-700 cursor-pointer"
                            title="Export CSV"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(ds.id)}
                              className="p-1.5 rounded hover:bg-slate-100 text-slate-500 hover:text-red-600 cursor-pointer"
                              title="Delete dataset"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Active Dataset Data Preview */}
      {activeDataset && (
        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white divide-y divide-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-[#F8FAFC]">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Data Grid Preview · {activeDataset.name}</h3>
              <p className="text-[11px] text-slate-500">
                First {Math.min(25, activeDataset.rows.length)} of {activeDataset.rows.length.toLocaleString()} rows ·{' '}
                {activeDataset.isCleanedView ? 'Cleaned Working State' : 'Original Snapshot'}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => exportDatasetCSV(activeDataset)}
                className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:border-emerald-600 hover:text-emerald-700 whitespace-nowrap cursor-pointer"
              >
                CSV
              </button>
              <button
                type="button"
                onClick={() => exportDatasetXLSX(activeDataset)}
                className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:border-emerald-600 hover:text-emerald-700 whitespace-nowrap cursor-pointer"
              >
                XLSX
              </button>
              <button
                type="button"
                onClick={() => exportDatasetJSON(activeDataset)}
                className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:border-emerald-600 hover:text-emerald-700 whitespace-nowrap cursor-pointer"
              >
                JSON
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[380px]">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-white border-b border-slate-200 text-[11px] text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-mono-tabular text-slate-400">#</th>
                  {activeDataset.columns.map((c) => (
                    <th key={c.name} className="px-3 py-2 whitespace-nowrap">
                      <span className="text-slate-900 font-semibold">{c.name}</span>
                      <span className="ml-1.5 font-mono-tabular text-[10px] text-slate-400">{c.type}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {activeDataset.rows.slice(0, 25).map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    <td className="px-3 py-1.5 font-mono-tabular text-slate-400">{idx + 1}</td>
                    {activeDataset.columns.map((c) => (
                      <td
                        key={c.name}
                        className={`px-3 py-1.5 whitespace-nowrap font-mono-tabular ${
                          c.type === 'number' ? 'text-right text-slate-900' : 'text-slate-700'
                        }`}
                      >
                        {row[c.name] === null || row[c.name] === undefined ? (
                          <span className="text-amber-700">null</span>
                        ) : (
                          String(row[c.name])
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Confirmation Modal */}
      {confirmDeleteId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setConfirmDeleteId(null)}
        >
          <div
            className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="text-base font-semibold text-slate-900">Delete Dataset?</h4>
            <p className="text-xs text-slate-600">
              This will permanently remove the dataset and its dependent KPIs, goals, and anomaly records from this workspace.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={async () => {
                  setDeleting(true);
                  setActionError(null);
                  try {
                    await onDeleteDataset(confirmDeleteId);
                    setConfirmDeleteId(null);
                  } catch (err) {
                    setActionError(err instanceof Error ? err.message : 'Failed to delete dataset.');
                    setConfirmDeleteId(null);
                  } finally {
                    setDeleting(false);
                  }
                }}
                className="px-3.5 py-2 text-xs font-medium rounded-md bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
              >
                {deleting ? 'Deleting…' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
