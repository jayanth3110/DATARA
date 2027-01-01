export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER';

export type ColumnDataType = 'number' | 'string' | 'date' | 'boolean';

export type AggregationType =
  | 'sum'
  | 'count'
  | 'avg'
  | 'min'
  | 'max'
  | 'median'
  | 'stddev'
  | 'variance'
  | 'distinct_count';

export type FilterOperator = 'eq' | 'neq' | 'gt' | 'lt' | 'gte' | 'lte' | 'contains';

export interface DataFilter {
  id: string;
  column: string;
  operator: FilterOperator;
  value: string;
}

export interface DataRow {
  [key: string]: string | number | boolean | null;
}

export interface DatasetColumn {
  name: string;
  originalName: string;
  type: ColumnDataType;
  nullable: boolean;
}

export interface NumericColumnStats {
  min: number;
  max: number;
  mean: number;
  median: number;
  sum: number;
  stddev: number;
  variance: number;
  q1: number;
  q3: number;
  histogram: { bin: string; count: number; start: number; end: number }[];
}

export interface CategoricalColumnStats {
  uniqueCategories: number;
  topValues: { value: string; count: number; pct: number }[];
  leastValues: { value: string; count: number; pct: number }[];
}

export interface DateColumnStats {
  earliest: string;
  latest: string;
  rangeDays: number;
  invalidCount: number;
  monthlyCounts: { period: string; count: number }[];
}

export interface ColumnProfile {
  name: string;
  type: ColumnDataType;
  totalCount: number;
  nullCount: number;
  nonNullCount: number;
  uniqueCount: number;
  completenessPct: number;
  sampleValues: string[];
  numeric?: NumericColumnStats;
  categorical?: CategoricalColumnStats;
  date?: DateColumnStats;
}

export interface DatasetProfile {
  datasetId: string;
  rowCount: number;
  columnCount: number;
  missingValues: number;
  duplicateRows: number;
  uniqueRows: number;
  numericColumnCount: number;
  textColumnCount: number;
  dateColumnCount: number;
  booleanColumnCount: number;
  columns: ColumnProfile[];
  generatedAt: string;
}

export type SeverityLevel = 'Critical' | 'High' | 'Medium' | 'Low';

export interface DataQualityDimension {
  key: 'completeness' | 'validity' | 'consistency' | 'uniqueness' | 'freshness';
  label: string;
  score: number;
  weight: number;
  description: string;
  formula: string;
}

export interface DataQualityIssue {
  id: string;
  dimension: DataQualityDimension['key'];
  severity: SeverityLevel;
  status: 'Open' | 'Resolved' | 'Dismissed';
  column?: string;
  title: string;
  description: string;
  affectedCount: number;
  evidence: string;
  suggestedOperation?: CleaningOperation['type'];
}

export interface DataQualityReport {
  datasetId: string;
  overallScore: number;
  formulaDescription: string;
  dimensions: DataQualityDimension[];
  issues: DataQualityIssue[];
  calculatedAt: string;
}

export interface CleaningOperation {
  type:
    | 'fill_missing'
    | 'remove_duplicates'
    | 'trim_whitespace'
    | 'standardize_case'
    | 'rename_column'
    | 'cast_type'
    | 'remove_empty_rows'
    | 'remove_empty_columns'
    | 'normalize_dates'
    | 'filter_rows';
  column?: string;
  newName?: string;
  targetType?: ColumnDataType;
  fillStrategy?: 'mean' | 'median' | 'mode' | 'custom' | 'drop_rows';
  customValue?: string;
  caseMode?: 'title' | 'lower' | 'upper';
  filter?: DataFilter;
}

export interface CleaningHistoryEntry {
  id: string;
  timestamp: string;
  actorName: string;
  operation: CleaningOperation;
  summary: string;
  rowsBefore: number;
  rowsAfter: number;
  colsBefore: number;
  colsAfter: number;
}

export interface Dataset {
  id: string;
  workspaceId: string;
  name: string;
  originalFilename: string;
  fileFormat: 'csv' | 'xlsx' | 'xls' | 'json';
  sheetName?: string;
  ownerId: string;
  ownerName: string;
  uploadedAt: string;
  updatedAt: string;
  columns: DatasetColumn[];
  rows: DataRow[];
  originalColumns: DatasetColumn[];
  originalRows: DataRow[];
  cleanedColumns?: DatasetColumn[];
  cleanedRows?: DataRow[];
  cleaningHistory: CleaningHistoryEntry[];
  isCleanedView: boolean;
  fileSizeBytes: number;
  status: 'ready' | 'processing' | 'error';
}

export type ProvenanceLabel =
  | 'Calculated by Datara'
  | 'AI interpretation'
  | 'AI recommendation'
  | 'Forecast'
  | 'Hypothetical scenario';

export interface ProvenanceRecord {
  id: string;
  label: ProvenanceLabel;
  datasetId: string;
  datasetName: string;
  sourceColumns: string[];
  operation: string;
  formula: string;
  rowsConsidered: number;
  totalRows: number;
  appliedFilters: string[];
  dateRange?: string;
  calculatedAt: string;
  engine: 'Datara Deterministic Engine v1.0';
  aiInvolvement: string;
  evidenceSummary: string;
}

export type ValueFormat = 'number' | 'currency' | 'percent' | 'compact';

export interface KPIDefinition {
  id: string;
  workspaceId: string;
  datasetId: string;
  name: string;
  description: string;
  metricColumn: string;
  aggregation: AggregationType;
  dimensionColumn?: string;
  filters: DataFilter[];
  format: ValueFormat;
  createdAt: string;
  updatedAt: string;
}

export interface KPIResult {
  kpiId: string;
  value: number | null;
  formattedValue: string;
  previousValue?: number | null;
  growthPct?: number | null;
  breakdown?: { label: string; value: number }[];
  provenance: ProvenanceRecord;
}

export type WidgetType =
  | 'kpi'
  | 'bar'
  | 'line'
  | 'area'
  | 'pie'
  | 'scatter'
  | 'table'
  | 'forecast'
  | 'goal'
  | 'anomaly'
  | 'recommendation'
  | 'quality'
  | 'narrative';

export interface DashboardWidget {
  id: string;
  type: WidgetType;
  title: string;
  subtitle?: string;
  datasetId: string;
  kpiId?: string;
  metricColumn?: string;
  secondaryColumn?: string;
  dimensionColumn?: string;
  aggregation?: AggregationType;
  filters?: DataFilter[];
  sortOrder?: 'desc' | 'asc' | 'none';
  format?: ValueFormat;
  limit?: number;
  colSpan: 1 | 2 | 3 | 4;
  narrativeContent?: string;
  goalId?: string;
  visible: boolean;
}

export interface DashboardVersion {
  id: string;
  versionNumber: number;
  createdAt: string;
  createdBy: string;
  note: string;
  widgets: DashboardWidget[];
  name: string;
}

export interface Dashboard {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  datasetId: string;
  widgets: DashboardWidget[];
  versions: DashboardVersion[];
  shareToken?: string;
  isPublicReadOnly: boolean;
  createdAt: string;
  updatedAt: string;
}

export type AnomalyStatus = 'New' | 'In Progress' | 'Resolved' | 'Dismissed';

export interface AnomalyRecord {
  id: string;
  workspaceId: string;
  datasetId: string;
  metricColumn: string;
  dimensionLabel: string;
  rowIndex: number;
  observedValue: number;
  baselineMean: number;
  zScore: number;
  deviationPct: number;
  direction: 'spike' | 'drop' | 'outlier';
  severity: SeverityLevel;
  status: AnomalyStatus;
  title: string;
  evidence: string;
  aiExplanation?: string;
  detectedAt: string;
  provenance: ProvenanceRecord;
}

export type RecommendationStatus = 'New' | 'In Progress' | 'Completed' | 'Dismissed';

export interface RecommendationRecord {
  id: string;
  workspaceId: string;
  datasetId: string;
  sourceType: 'kpi' | 'anomaly' | 'trend' | 'quality' | 'forecast' | 'goal';
  title: string;
  description: string;
  suggestedAction: string;
  priority: SeverityLevel;
  status: RecommendationStatus;
  relatedMetric: string;
  supportingEvidence: string;
  createdAt: string;
  provenance: ProvenanceRecord;
}

export interface ForecastPoint {
  period: string;
  actual: number | null;
  forecast: number | null;
  lowerBound: number | null;
  upperBound: number | null;
  isForecast: boolean;
}

export interface ForecastResult {
  datasetId: string;
  dateColumn: string;
  metricColumn: string;
  horizon: number;
  method: string;
  rSquared: number;
  slope: number;
  points: ForecastPoint[];
  summaryText: string;
  provenance: ProvenanceRecord;
}

export interface ScenarioAssumption {
  id: string;
  column: string;
  adjustmentType: 'percent_change' | 'fixed_delta';
  value: number;
  filterColumn?: string;
  filterValue?: string;
}

export interface WhatIfScenario {
  id: string;
  workspaceId: string;
  datasetId: string;
  name: string;
  description: string;
  assumptions: ScenarioAssumption[];
  results: {
    kpiId: string;
    kpiName: string;
    actualValue: number;
    scenarioValue: number;
    absoluteChange: number;
    percentageChange: number;
    format: ValueFormat;
  }[];
  createdAt: string;
  provenance: ProvenanceRecord;
}

export type GoalType = 'target' | 'minimum' | 'maximum' | 'growth' | 'percentage';
export type GoalPeriod = 'Daily' | 'Weekly' | 'Monthly' | 'Quarterly' | 'Yearly' | 'Custom';
export type GoalStatus = 'Achieved' | 'On Track' | 'Behind Target' | 'At Risk' | 'Not Started';

export interface KPIGoal {
  id: string;
  workspaceId: string;
  datasetId: string;
  kpiId: string;
  name: string;
  goalType: GoalType;
  period: GoalPeriod;
  targetValue: number;
  currentValue: number;
  variance: number;
  achievementPct: number;
  status: GoalStatus;
  createdAt: string;
  provenance: ProvenanceRecord;
}

export interface ComparisonResult {
  title: string;
  type: 'period' | 'category' | 'segment' | 'dataset' | 'actual_vs_forecast' | 'actual_vs_scenario';
  labelA: string;
  labelB: string;
  valueA: number | null;
  valueB: number | null;
  absoluteChange: number | null;
  percentageChange: number | null;
  direction: 'up' | 'down' | 'flat' | 'unavailable';
  context: string;
  provenance: ProvenanceRecord;
}

export interface StorySection {
  id: string;
  key: 'executive_summary' | 'what_happened' | 'key_drivers' | 'risks' | 'outlook' | 'recommended_actions';
  title: string;
  content: string;
  evidenceRef: string;
  visible: boolean;
}

export interface DashboardStory {
  id: string;
  workspaceId: string;
  dashboardId: string;
  datasetId: string;
  title: string;
  sections: StorySection[];
  generatedAt: string;
  provenance: ProvenanceRecord;
}

export interface SavedReport {
  id: string;
  workspaceId: string;
  datasetId: string;
  dashboardId?: string;
  title: string;
  reportingPeriod: string;
  executiveSummary: string;
  includedSections: string[];
  generatedAt: string;
  generatedBy: string;
  provenance: ProvenanceRecord;
}

export interface ScheduledReportConfig {
  id: string;
  workspaceId: string;
  reportTitle: string;
  datasetId: string;
  dashboardId?: string;
  frequency: 'Daily' | 'Weekly' | 'Monthly';
  deliveryNote: string;
  automatic?: boolean;
  nextRunAt?: string;
  enabled: boolean;
  lastRunAt?: string;
  lastRunStatus?: 'Success' | 'Failed';
  executionHistory: {
    id: string;
    runAt: string;
    status: 'Success' | 'Failed';
    note: string;
  }[];
}

export interface AppNotification {
  id: string;
  workspaceId: string;
  category: 'goal_alert' | 'anomaly' | 'invitation' | 'report' | 'system';
  title: string;
  message: string;
  severity: SeverityLevel;
  read: boolean;
  createdAt: string;
  targetView?: string;
}

export interface WorkspaceMember {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: WorkspaceRole;
  joinedAt: string;
}

export interface WorkspaceInvitation {
  id: string;
  workspaceId: string;
  email: string;
  role: WorkspaceRole;
  token: string;
  status: 'Pending' | 'Accepted' | 'Revoked';
  invitedBy: string;
  createdAt: string;
}

export interface WorkspaceActivity {
  id: string;
  workspaceId: string;
  actorName: string;
  action: string;
  target: string;
  timestamp: string;
}

export interface Workspace {
  id: string;
  name: string;
  description: string;
  plan: 'Free' | 'Pro' | 'Business';
  ownerId: string;
  createdAt: string;
  members: WorkspaceMember[];
  invitations: WorkspaceInvitation[];
  activity: WorkspaceActivity[];
  aiRequestsCount?: number;
}

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  roleTitle: string;
  activeWorkspaceId: string;
  timezone?: string;
  isFirstLogin?: boolean;
  loginCount?: number;
  lastLoginAt?: string;
  createdAt?: string;
  accountStatus?: 'Active' | 'Suspended';
  isPlatformOwner?: boolean;
  isDemoAccount?: boolean;
  notificationPreferences: {
    goalAlerts: boolean;
    anomalyAlerts: boolean;
    reportUpdates: boolean;
  };
}

export interface AIAnalystMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  aiWarning?: string;
  intent?: string;
  format?: 'Quick Answer' | 'Analysis' | 'Deep Analysis';
  tableData?: { columns: string[]; rows: (string | number)[][] };
  chartData?: { type: 'bar' | 'line'; labelKey: string; valueKey: string; points: { label: string; value: number }[] };
  followUpQuestions?: string[];
  provenance?: ProvenanceRecord;
  timestamp: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorUserId: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: 'user' | 'workspace' | 'dashboard' | 'dataset' | 'backup' | 'system';
  targetId: string;
  targetSummary: string;
  workspaceId?: string;
  ip?: string;
}

export interface ServerErrorLog {
  id: string;
  timestamp: string;
  level: 'error' | 'warn';
  route: string;
  method: string;
  message: string;
  statusCode: number;
  userId?: string;
}

export interface BackupRecord {
  id: string;
  filename: string;
  createdAt: string;
  reason: string;
  sizeBytes: number;
  encrypted: boolean;
  checksumSha256: string;
  recordCounts: {
    users: number;
    workspaces: number;
    datasets: number;
    dashboards: number;
    reports: number;
  };
}

export interface PlatformUserSummary {
  id: string;
  name: string;
  email: string;
  roleTitle: string;
  accountStatus: 'Active' | 'Suspended';
  isPlatformOwner: boolean;
  isDemoAccount: boolean;
  timezone: string;
  loginCount: number;
  lastLoginAt?: string;
  createdAt?: string;
  workspaceCount: number;
  datasetCount: number;
  dashboardCount: number;
  reportCount: number;
  storageBytes: number;
}

export interface PlatformWorkspaceSummary {
  id: string;
  name: string;
  plan: Workspace['plan'];
  ownerId: string;
  ownerEmail: string;
  isDemoWorkspace: boolean;
  memberCount: number;
  datasetCount: number;
  dashboardCount: number;
  reportCount: number;
  storageBytes: number;
  aiRequestsCount: number;
  createdAt: string;
}

export interface PlatformOverviewResponse {
  users: PlatformUserSummary[];
  workspaces: PlatformWorkspaceSummary[];
  systemHealth: {
    status: 'healthy' | 'degraded';
    uptimeSeconds: number;
    memoryRssMb: number;
    heapUsedMb: number;
    totalStoreBytes: number;
    totalUsers: number;
    totalWorkspaces: number;
    totalDatasets: number;
    totalReports: number;
    encryptionAtRest: boolean;
    encryptionKeySource: 'env' | 'unconfigured';
    rateLimiterActive: boolean;
    recentErrorCount: number;
    rpoTarget: string;
    rtoTarget: string;
  };
  auditLogs: AuditLogEntry[];
  errorLogs: ServerErrorLog[];
  backups: BackupRecord[];
}

export interface PlatformUserDetailResponse {
  user: PlatformUserSummary;
  workspaces: PlatformWorkspaceSummary[];
  datasets: {
    id: string;
    name: string;
    workspaceId: string;
    fileFormat: string;
    rowCount: number;
    columnCount: number;
    fileSizeBytes: number;
    uploadedAt: string;
  }[];
  dashboards: {
    id: string;
    name: string;
    workspaceId: string;
    datasetId: string;
    widgetCount: number;
    isPublicReadOnly: boolean;
    updatedAt: string;
  }[];
  reports: {
    id: string;
    title: string;
    workspaceId: string;
    datasetId: string;
    reportingPeriod: string;
    generatedAt: string;
  }[];
}

export interface WorkspaceBundle {
  syncVersions?: Record<string,string>;
  user: UserAccount;
  workspaces: Workspace[];
  activeWorkspaceId: string;
  datasets: Dataset[];
  kpis: KPIDefinition[];
  dashboards: Dashboard[];
  anomalies: AnomalyRecord[];
  recommendations: RecommendationRecord[];
  goals: KPIGoal[];
  scenarios: WhatIfScenario[];
  stories: DashboardStory[];
  reports: SavedReport[];
  scheduledReports: ScheduledReportConfig[];
  notifications: AppNotification[];
  pendingInvitations?: WorkspaceInvitation[];
  isRolePreview?: boolean;
  canClaimPlatformOwner?: boolean;
  usage: {
    datasetCount: number;
    storageBytes: number;
    aiRequestsCount: number;
    reportCount: number;
    dashboardCount: number;
  };
}
