import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import type { DataRow, Dataset, DatasetColumn } from '../types/datara';
import { detectColumns, makeId } from '../engine/analyticsEngine';

export interface ParsedWorkbookPreview {
  fileName: string;
  fileFormat: 'csv' | 'xlsx' | 'xls' | 'json';
  fileSizeBytes: number;
  sheetNames: string[];
  selectedSheet: string;
  headers: string[];
  rows: DataRow[];
  columns: DatasetColumn[];
}

const MAX_FILE_SIZE = 15 * 1024 * 1024; // 15 MB

const UNSAFE_COLUMN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_PARSED_ROWS = 50000;

function deduplicateHeaders(rawHeaders: string[]): string[] {
  const seen = new Map<string, number>();
  return rawHeaders
    .filter((h) => !UNSAFE_COLUMN_KEYS.has(String(h ?? '').trim()))
    .map((h, idx) => {
      const clean = (h ?? '').toString().trim() || `Column_${idx + 1}`;
      const count = seen.get(clean) ?? 0;
      seen.set(clean, count + 1);
      return count === 0 ? clean : `${clean}_${count + 1}`;
    });
}

function normalizeRows(rawObjects: Record<string, unknown>[], rawHeaders: string[]): { headers: string[]; rows: DataRow[] } {
  if (rawObjects.length > MAX_PARSED_ROWS || rawHeaders.length > 200) {
    throw new Error('Import exceeds 50,000 rows or 200 columns. Split the file to avoid losing data.');
  }
  const safeRawHeaders = rawHeaders.filter((h) => !UNSAFE_COLUMN_KEYS.has(String(h ?? '').trim())).slice(0, 200);
  const headers = deduplicateHeaders(safeRawHeaders);
  const rows: DataRow[] = rawObjects
    .filter((obj) => Object.values(obj).some((v) => v !== null && v !== undefined && String(v).trim() !== ''))
    .map((obj) => {
      const out: DataRow = {};
      safeRawHeaders.forEach((origKey, idx) => {
        const cleanKey = headers[idx];
        const val = Object.prototype.hasOwnProperty.call(obj, origKey) ? obj[origKey] : undefined;
        if (val === undefined || val === null || val === '') {
          out[cleanKey] = null;
        } else if (typeof val === 'number' || typeof val === 'boolean') {
          out[cleanKey] = val;
        } else {
          out[cleanKey] = String(val);
        }
      });
      return out;
    });

  return { headers, rows };
}

export async function parseUploadedFile(file: File, requestedSheet?: string): Promise<ParsedWorkbookPreview> {
  if (!file) throw new Error('No file selected.');
  if (file.size === 0) throw new Error('The selected file is empty (0 bytes).');
  if (file.size > MAX_FILE_SIZE) {
    throw new Error(`File exceeds the 15 MB import limit (${(file.size / 1024 / 1024).toFixed(1)} MB).`);
  }

  const ext = file.name.split('.').pop()?.toLowerCase();
  if (!ext || !['csv', 'xlsx', 'xls', 'json'].includes(ext)) {
    throw new Error('Unsupported file format. Please upload a CSV, XLSX, XLS, or JSON file.');
  }

  if (ext === 'csv') {
    const text = await file.text();
    const parsed = Papa.parse<Record<string, unknown>>(text, {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: false,
    });
    if (parsed.errors.length > 0 && parsed.data.length === 0) {
      throw new Error(`CSV parse error: ${parsed.errors[0].message}`);
    }
    const rawHeaders = parsed.meta.fields ?? [];
    if (!rawHeaders.length || !parsed.data.length) {
      throw new Error('The CSV file contains no usable headers or data rows.');
    }
    const { headers, rows } = normalizeRows(parsed.data, rawHeaders);
    if (!rows.length) throw new Error('The CSV file contains no non-empty rows.');
    return {
      fileName: file.name,
      fileFormat: 'csv',
      fileSizeBytes: file.size,
      sheetNames: ['CSV'],
      selectedSheet: 'CSV',
      headers,
      rows,
      columns: detectColumns(rows, headers),
    };
  }

  if (ext === 'json') {
    const text = await file.text();
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(text);
    } catch {
      throw new Error('Invalid JSON syntax.');
    }
    const records = Array.isArray(parsedJson)
      ? parsedJson
      : typeof parsedJson === 'object' && parsedJson !== null && Array.isArray((parsedJson as Record<string, unknown>).data)
        ? ((parsedJson as Record<string, unknown>).data as unknown[])
        : null;
    if (!records || !records.length || typeof records[0] !== 'object' || records[0] === null) {
      throw new Error('JSON must be an array of structured objects.');
    }
    const keySet = new Set<string>();
    for (const item of records) {
      if (typeof item === 'object' && item !== null) {
        Object.keys(item).forEach((k) => keySet.add(k));
      }
    }
    const rawHeaders = Array.from(keySet);
    const { headers, rows } = normalizeRows(records as Record<string, unknown>[], rawHeaders);
    return {
      fileName: file.name,
      fileFormat: 'json',
      fileSizeBytes: file.size,
      sheetNames: ['JSON'],
      selectedSheet: 'JSON',
      headers,
      rows,
      columns: detectColumns(rows, headers),
    };
  }

  // Excel (.xlsx / .xls)
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  if (!workbook.SheetNames.length) {
    throw new Error('The Excel workbook contains no worksheets.');
  }
  const selectedSheet =
    requestedSheet && workbook.SheetNames.includes(requestedSheet) ? requestedSheet : workbook.SheetNames[0];
  const sheet = workbook.Sheets[selectedSheet];
  const matrix = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });
  if (!matrix.length) {
    throw new Error(`Worksheet "${selectedSheet}" is empty.`);
  }
  const rawHeaders = Object.keys(matrix[0]);
  const formatLocalDate = (d: Date): string | null => {
    if (Number.isNaN(d.getTime())) return null;
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };
  const normalizedObjects = matrix.map((obj) => {
    const out: Record<string, unknown> = {};
    for (const k of rawHeaders) {
      const v = obj[k];
      out[k] = v instanceof Date ? formatLocalDate(v) : v;
    }
    return out;
  });
  const { headers, rows } = normalizeRows(normalizedObjects, rawHeaders);
  return {
    fileName: file.name,
    fileFormat: ext as 'xlsx' | 'xls',
    fileSizeBytes: file.size,
    sheetNames: workbook.SheetNames,
    selectedSheet,
    headers,
    rows,
    columns: detectColumns(rows, headers),
  };
}

export function buildDatasetFromPreview(
  preview: ParsedWorkbookPreview,
  name: string,
  workspaceId: string,
  ownerId: string,
  ownerName: string
): Dataset {
  const now = new Date().toISOString();
  return {
    id: makeId('ds'),
    workspaceId,
    name: name.trim() || preview.fileName.replace(/\.[^.]+$/, ''),
    originalFilename: preview.fileName,
    fileFormat: preview.fileFormat,
    sheetName: preview.selectedSheet,
    ownerId,
    ownerName,
    uploadedAt: now,
    updatedAt: now,
    columns: preview.columns,
    rows: preview.rows,
    originalColumns: preview.columns.map((c) => ({ ...c })),
    originalRows: preview.rows.map((r) => ({ ...r })),
    cleaningHistory: [],
    isCleanedView: true,
    fileSizeBytes: preview.fileSizeBytes,
    status: 'ready',
  };
}
