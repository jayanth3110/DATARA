import type { ScheduledReportConfig, SavedReport, AppNotification, Dataset, KPIDefinition } from '../src/types/datara';
import { buildProvenance, calculateKPI, evaluateDataQuality, makeId, profileDataset } from '../src/engine/analyticsEngine';

type Schedule = ScheduledReportConfig;
type ReportState = {
  scheduledReports: Schedule[];
  reports: SavedReport[];
  notifications: AppNotification[];
  datasets: Dataset[];
  kpis: KPIDefinition[];
};

export function nextRun(frequency: Schedule['frequency'], now: Date): string {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  if (frequency === 'Monthly') d.setUTCMonth(d.getUTCMonth() + 1, 1);
  else if (frequency === 'Weekly') d.setUTCDate(d.getUTCDate() + 7 - ((d.getUTCDay() + 6) % 7));
  else if (frequency === 'Daily') d.setUTCDate(d.getUTCDate() + 1);
  else throw Error('Invalid frequency');
  return d.toISOString();
}

export function scheduleConfig(input: Schedule, prior?: Schedule, now = new Date()): Schedule {
  const automatic = input.automatic === true;
  const keepDue = prior?.automatic && prior.enabled && prior.frequency === input.frequency && prior.nextRunAt;
  return {
    ...input, automatic,
    lastRunAt: prior?.lastRunAt, lastRunStatus: prior?.lastRunStatus,
    executionHistory: prior?.executionHistory ?? [],
    nextRunAt: automatic && input.enabled ? keepDue || nextRun(input.frequency, now) : undefined,
    deliveryNote: automatic ? 'In-app report' : 'Manual report',
  };
}

// Build a new state before writing. Manual runs never consume a scheduled run.
export function compileReports<T extends ReportState>(state: T, now: Date, manual?: Schedule): T {
  const timestamp = now.toISOString();
  const reports: SavedReport[] = [];
  const notifications: AppNotification[] = [];
  let changed = false;
  const scheduledReports = state.scheduledReports.map(cfg => {
    const due = cfg.enabled && cfg.automatic && cfg.nextRunAt && cfg.nextRunAt <= timestamp;
    if (manual ? cfg !== manual : !due) return cfg;
    changed = true;
    const data = state.datasets.find(d => d.id === cfg.datasetId && d.workspaceId === cfg.workspaceId);
    let status: 'Success' | 'Failed' = 'Failed';
    let note = 'Dataset unavailable. Check the schedule.';
    try {
      if (data) {
        const profile = profileDataset(data);
        const quality = evaluateDataQuality(data, profile);
        const kpis = state.kpis.filter(k => k.datasetId === data.id && k.workspaceId === data.workspaceId);
        const values = kpis.map(k => k.name + ' ' + calculateKPI(data,k).formattedValue);
        const summary = data.name + ' contains ' + profile.rowCount + ' rows, ' + profile.missingValues +
          ' missing cells and ' + profile.duplicateRows + ' duplicate rows. Quality score ' + quality.overallScore + '%.';
        reports.push({
          id: makeId('rep'), workspaceId: cfg.workspaceId, datasetId: data.id, dashboardId: cfg.dashboardId,
          title: cfg.reportTitle + ' (' + timestamp.slice(0,10) + ')', reportingPeriod: cfg.frequency + ' snapshot',
          generatedAt: timestamp, generatedBy: manual ? 'Datara · Manual' : 'Datara · Scheduler',
          includedSections: ['Executive Summary','Data Quality', ...(values.length ? ['KPIs'] : [])],
          executiveSummary: [summary, ...values].join('\n'),
          provenance: buildProvenance({dataset:data, sourceColumns:data.columns.map(c=>c.name),
            operation:'Report snapshot', formula:'Current dataset profile, quality and KPI definitions',
            rowsConsidered:data.rows.length, evidenceSummary:summary})
        });
        status = 'Success';
        note = 'Report saved in the workspace.';
      }
    } catch {
      note = 'Could not calculate the report. Check the dataset and KPI definitions.';
    }
    notifications.push({id:makeId('notif'), workspaceId:cfg.workspaceId, category:'report',
      title:cfg.reportTitle, message:note, severity: status === 'Success' ? 'Low' : 'Medium',
      read:false, createdAt:timestamp, targetView:status === 'Success' ? 'reports' : 'scheduled'});
    const entry: Schedule['executionHistory'][number] = {id:makeId('exec'),runAt:timestamp,status,note};
    return {...cfg,lastRunAt:timestamp,lastRunStatus:status,
      executionHistory:[entry,...(cfg.executionHistory ?? [])].slice(0,10),
      nextRunAt:manual ? cfg.nextRunAt : nextRun(cfg.frequency,now)};
  });
  return changed ? {...state, scheduledReports, reports:[...reports,...state.reports],
    notifications:[...notifications,...state.notifications]} : state;
}
