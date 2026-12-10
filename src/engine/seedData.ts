import type {
  AppNotification,
  Dashboard,
  DashboardStory,
  Dataset,
  KPIDefinition,
  KPIGoal,
  SavedReport,
  ScheduledReportConfig,
  WhatIfScenario,
  Workspace,
} from '../types/datara';
import {
  computeForecast,
  computeWhatIfScenario,
  detectAnomalies,
  detectColumns,
  evaluateDataQuality,
  evaluateGoalProgress,
  generateDeterministicRecommendations,
  makeId,
  profileDataset,
} from './analyticsEngine';

export function buildSeedData(workspaceId = 'ws_datara_exec', ownerId = 'usr_owner', ownerName = 'Elena Vance', ownerEmail = 'elena@datara.io') {
  const now = new Date().toISOString();

  const saasHeaders = [
    'Date',
    'Region',
    'Segment',
    'Channel',
    'Revenue',
    'Pipeline_Cost',
    'New_Accounts',
    'Churn_Rate_Pct',
    'NPS_Score',
  ];

  const regions = ['North America', 'Europe', 'Asia Pacific', 'Latin America'];
  const segments = ['Enterprise', 'Mid-Market', 'Growth'];
  const channels = ['Direct Sales', 'Partner', 'Organic Search', 'Product-Led'];

  const saasRows: Record<string, string | number | boolean | null>[] = [];
  const months = [
    '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12',
    '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06',
    '2026-07', '2026-08', '2026-09', '2026-10', '2026-11',
  ];

  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  months.forEach((m, mIdx) => {
    regions.forEach((reg, rIdx) => {
      segments.forEach((seg, sIdx) => {
        const channel = channels[(mIdx + rIdx + sIdx) % channels.length];
        const baseRev =
          (seg === 'Enterprise' ? 68000 : seg === 'Mid-Market' ? 39000 : 19000) *
          (reg === 'North America' ? 1.32 : reg === 'Europe' ? 1.05 : reg === 'Asia Pacific' ? 0.92 : 0.65);
        const trendFactor = 1 + mIdx * 0.028;
        let revenue = Math.round(baseRev * trendFactor * (0.9 + rand() * 0.22));
        const pipelineCost = Math.round(revenue * (0.24 + rand() * 0.08));
        const newAccounts = Math.max(2, Math.round((revenue / 4200) * (0.85 + rand() * 0.3)));
        const churn = Number((2.1 + rand() * 1.9 - mIdx * 0.03).toFixed(2));
        const nps = Math.round(46 + rand() * 24);

        // Intentional realistic data quality nuances for cleaning/anomaly demonstration
        let regionLabel = reg;
        if (mIdx === 3 && rIdx === 0 && sIdx === 0) regionLabel = 'north america ';
        if (mIdx === 7 && rIdx === 1 && sIdx === 1) regionLabel = 'europe';
        if (mIdx === 14 && rIdx === 0 && sIdx === 0) {
          // Verified outlier spike
          revenue = Math.round(revenue * 2.85);
        }
        const npsVal = mIdx === 5 && rIdx === 2 && sIdx === 2 ? null : nps;
        const costVal = mIdx === 9 && rIdx === 3 && sIdx === 1 ? null : pipelineCost;

        saasRows.push({
          Date: `${m}-15`,
          Region: regionLabel,
          Segment: seg,
          Channel: channel,
          Revenue: revenue,
          Pipeline_Cost: costVal,
          New_Accounts: newAccounts,
          Churn_Rate_Pct: churn,
          NPS_Score: npsVal,
        });
      });
    });
  });

  // Add 2 exact duplicate rows so Data Quality & Cleaning immediately finds & fixes them
  saasRows.push({ ...saasRows[4] });
  saasRows.push({ ...saasRows[12] });

  const dsSaas: Dataset = {
    id: 'ds_saas_rev',
    workspaceId,
    name: 'Global SaaS Revenue & Retention',
    originalFilename: 'global_saas_revenue_2025_2026.csv',
    fileFormat: 'csv',
    ownerId,
    ownerName,
    uploadedAt: now,
    updatedAt: now,
    columns: detectColumns(saasRows, saasHeaders),
    rows: saasRows,
    originalColumns: detectColumns(saasRows, saasHeaders),
    originalRows: saasRows.map((r) => ({ ...r })),
    cleaningHistory: [],
    isCleanedView: true,
    fileSizeBytes: 24800,
    status: 'ready',
  };

  // Second sample dataset: Retail Operations
  const retailHeaders = ['Order_Date', 'Category', 'Store_Tier', 'Units_Sold', 'Net_Sales', 'Gross_Margin_Pct', 'Return_Rate_Pct'];
  const categories = ['Precision Audio', 'Wearable Sensors', 'Smart Lighting', 'Studio Displays'];
  const tiers = ['Flagship', 'Boutique', 'Online Direct'];
  const retailRows: Record<string, string | number | boolean | null>[] = [];
  months.slice(5).forEach((m, idx) => {
    categories.forEach((cat, cIdx) => {
      const tier = tiers[(idx + cIdx) % tiers.length];
      const units = Math.round(140 + idx * 14 + rand() * 85);
      const unitPrice = cat === 'Studio Displays' ? 680 : cat === 'Precision Audio' ? 320 : cat === 'Wearable Sensors' ? 210 : 145;
      const netSales = Math.round(units * unitPrice * (0.94 + rand() * 0.12));
      const margin = Number((38 + rand() * 16).toFixed(1));
      const ret = Number((1.4 + rand() * 2.8).toFixed(1));
      retailRows.push({
        Order_Date: `${m}-10`,
        Category: cat,
        Store_Tier: tier,
        Units_Sold: units,
        Net_Sales: netSales,
        Gross_Margin_Pct: margin,
        Return_Rate_Pct: ret,
      });
    });
  });

  const dsRetail: Dataset = {
    id: 'ds_retail_ops',
    workspaceId,
    name: 'Omnichannel Retail Operations',
    originalFilename: 'retail_operations_2026.xlsx',
    fileFormat: 'xlsx',
    sheetName: 'Q1_Q4_Summary',
    ownerId,
    ownerName,
    uploadedAt: now,
    updatedAt: now,
    columns: detectColumns(retailRows, retailHeaders),
    rows: retailRows,
    originalColumns: detectColumns(retailRows, retailHeaders),
    originalRows: retailRows.map((r) => ({ ...r })),
    cleaningHistory: [],
    isCleanedView: true,
    fileSizeBytes: 16200,
    status: 'ready',
  };

  const datasets = [dsSaas, dsRetail];

  const kpis: KPIDefinition[] = [
    {
      id: 'kpi_total_rev',
      workspaceId,
      datasetId: dsSaas.id,
      name: 'Total Recurring Revenue',
      description: 'Cumulative revenue across all regions and customer segments.',
      metricColumn: 'Revenue',
      aggregation: 'sum',
      dimensionColumn: 'Region',
      filters: [],
      format: 'currency',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'kpi_avg_churn',
      workspaceId,
      datasetId: dsSaas.id,
      name: 'Average Monthly Churn',
      description: 'Mean customer churn percentage across active cohorts.',
      metricColumn: 'Churn_Rate_Pct',
      aggregation: 'avg',
      dimensionColumn: 'Segment',
      filters: [],
      format: 'percent',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'kpi_new_accts',
      workspaceId,
      datasetId: dsSaas.id,
      name: 'New Accounts Acquired',
      description: 'Total new enterprise, mid-market, and growth logo wins.',
      metricColumn: 'New_Accounts',
      aggregation: 'sum',
      dimensionColumn: 'Channel',
      filters: [],
      format: 'number',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'kpi_avg_nps',
      workspaceId,
      datasetId: dsSaas.id,
      name: 'Customer NPS Benchmark',
      description: 'Average Net Promoter Score across non-null survey records.',
      metricColumn: 'NPS_Score',
      aggregation: 'avg',
      dimensionColumn: 'Segment',
      filters: [],
      format: 'number',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'kpi_retail_sales',
      workspaceId,
      datasetId: dsRetail.id,
      name: 'Omnichannel Net Sales',
      description: 'Total net retail sales across product categories.',
      metricColumn: 'Net_Sales',
      aggregation: 'sum',
      dimensionColumn: 'Category',
      filters: [],
      format: 'currency',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const saasProfile = profileDataset(dsSaas);
  const saasQuality = evaluateDataQuality(dsSaas, saasProfile);
  const anomalies = detectAnomalies(dsSaas, saasProfile);

  const rawGoals: Omit<KPIGoal, 'currentValue' | 'variance' | 'achievementPct' | 'status' | 'provenance'>[] = [
    {
      id: 'goal_rev_target',
      workspaceId,
      datasetId: dsSaas.id,
      kpiId: 'kpi_total_rev',
      name: 'Annual Revenue Milestone ($11.5M)',
      goalType: 'target',
      period: 'Yearly',
      targetValue: 11500000,
      createdAt: now,
    },
    {
      id: 'goal_churn_cap',
      workspaceId,
      datasetId: dsSaas.id,
      kpiId: 'kpi_avg_churn',
      name: 'Keep Average Churn Below 2.6%',
      goalType: 'maximum',
      period: 'Quarterly',
      targetValue: 2.6,
      createdAt: now,
    },
  ];

  const goals: KPIGoal[] = rawGoals.map((g) => {
    const kpi = kpis.find((k) => k.id === g.kpiId)!;
    return evaluateGoalProgress(dsSaas, kpi, g);
  });

  const recommendations = generateDeterministicRecommendations(dsSaas, saasQuality, kpis, anomalies, goals);

  const initialWidgets: Dashboard['widgets'] = [
    {
      id: 'w_kpi_1',
      type: 'kpi',
      title: 'Total Recurring Revenue',
      subtitle: 'Cumulative SaaS revenue',
      datasetId: dsSaas.id,
      kpiId: 'kpi_total_rev',
      metricColumn: 'Revenue',
      aggregation: 'sum',
      format: 'currency',
      colSpan: 1,
      visible: true,
    },
    {
      id: 'w_kpi_2',
      type: 'kpi',
      title: 'Average Monthly Churn',
      subtitle: 'Cohort retention rate',
      datasetId: dsSaas.id,
      kpiId: 'kpi_avg_churn',
      metricColumn: 'Churn_Rate_Pct',
      aggregation: 'avg',
      format: 'percent',
      colSpan: 1,
      visible: true,
    },
    {
      id: 'w_kpi_3',
      type: 'kpi',
      title: 'New Accounts Acquired',
      subtitle: 'Total logo wins',
      datasetId: dsSaas.id,
      kpiId: 'kpi_new_accts',
      metricColumn: 'New_Accounts',
      aggregation: 'sum',
      format: 'number',
      colSpan: 1,
      visible: true,
    },
    {
      id: 'w_qual_1',
      type: 'quality',
      title: 'Dataset Health Score',
      subtitle: 'Deterministic 5-dimension audit',
      datasetId: dsSaas.id,
      colSpan: 1,
      visible: true,
    },
    {
      id: 'w_area_rev',
      type: 'area',
      title: 'Monthly Revenue Trajectory',
      subtitle: 'Chronological revenue trend by period',
      datasetId: dsSaas.id,
      metricColumn: 'Revenue',
      dimensionColumn: 'Date',
      aggregation: 'sum',
      sortOrder: 'asc',
      format: 'currency',
      colSpan: 2,
      visible: true,
    },
    {
      id: 'w_bar_seg',
      type: 'bar',
      title: 'Revenue by Customer Segment',
      subtitle: 'Segment contribution ranking',
      datasetId: dsSaas.id,
      metricColumn: 'Revenue',
      dimensionColumn: 'Segment',
      aggregation: 'sum',
      sortOrder: 'desc',
      format: 'currency',
      colSpan: 2,
      visible: true,
    },
    {
      id: 'w_pie_chan',
      type: 'pie',
      title: 'Acquisition by Channel',
      subtitle: 'New account share',
      datasetId: dsSaas.id,
      metricColumn: 'New_Accounts',
      dimensionColumn: 'Channel',
      aggregation: 'sum',
      sortOrder: 'desc',
      format: 'number',
      colSpan: 2,
      visible: true,
    },
    {
      id: 'w_forecast_rev',
      type: 'forecast',
      title: '6-Month Revenue Forecast',
      subtitle: 'OLS projection with 95% interval',
      datasetId: dsSaas.id,
      metricColumn: 'Revenue',
      dimensionColumn: 'Date',
      format: 'currency',
      colSpan: 2,
      visible: true,
    },
  ];

  const dashboards: Dashboard[] = [
    {
      id: 'dash_exec_saas',
      workspaceId,
      name: 'Executive Revenue & Retention Command',
      description: 'Primary boardroom telemetry covering ARR growth, segment performance, quality health, and forward projections.',
      datasetId: dsSaas.id,
      widgets: initialWidgets,
      versions: [
        {
          id: 'ver_1',
          versionNumber: 1,
          createdAt: now,
          createdBy: ownerName,
          note: 'Initial executive dashboard baseline',
          widgets: initialWidgets,
          name: 'Executive Revenue & Retention Command',
        },
      ],
      isPublicReadOnly: false,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const scenarios: WhatIfScenario[] = [
    computeWhatIfScenario(
      dsSaas,
      kpis,
      'Enterprise +15% Expansion & -10% Pipeline Cost',
      'Models an aggressive enterprise upsell motion paired with outbound efficiency.',
      [
        {
          id: 'asm_1',
          column: 'Revenue',
          adjustmentType: 'percent_change',
          value: 15,
          filterColumn: 'Segment',
          filterValue: 'Enterprise',
        },
        {
          id: 'asm_2',
          column: 'Pipeline_Cost',
          adjustmentType: 'percent_change',
          value: -10,
        },
      ]
    ),
  ];

  const forecastPreview = computeForecast(dsSaas, 'Date', 'Revenue', 6);

  const stories: DashboardStory[] = [
    {
      id: 'story_exec_1',
      workspaceId,
      dashboardId: dashboards[0].id,
      datasetId: dsSaas.id,
      title: 'Executive Revenue & Retention Narrative',
      generatedAt: now,
      sections: [
        {
          id: 'sec_1',
          key: 'executive_summary',
          title: 'Executive Summary',
          content: `Across ${dsSaas.rows.length} observed records in Global SaaS Revenue & Retention, cumulative recurring revenue stands at $${Math.round(saasProfile.columns.find((c) => c.name === 'Revenue')?.numeric?.sum ?? 0).toLocaleString()} with an average monthly churn of ${(saasProfile.columns.find((c) => c.name === 'Churn_Rate_Pct')?.numeric?.mean ?? 0).toFixed(2)}%.`,
          evidenceRef: 'KPI: Total Recurring Revenue & Average Monthly Churn',
          visible: true,
        },
        {
          id: 'sec_2',
          key: 'what_happened',
          title: 'What Happened',
          content: `Data quality checks scored ${saasQuality.overallScore}%, flagging ${saasQuality.issues.length} minor hygiene items (2 duplicate rows, inconsistent region casing, and 2 missing survey/cost cells).`,
          evidenceRef: `Data Quality Report (${saasQuality.overallScore}%)`,
          visible: true,
        },
        {
          id: 'sec_3',
          key: 'key_drivers',
          title: 'Key Drivers',
          content: `Enterprise accounts and North America represent the primary revenue concentration. ${forecastPreview.summaryText}`,
          evidenceRef: 'Segment Group-By & OLS Trend',
          visible: true,
        },
        {
          id: 'sec_4',
          key: 'risks',
          title: 'Risks & Anomalies',
          content:
            anomalies.length > 0
              ? `${anomalies.length} statistical anomalies were flagged (notably ${anomalies[0].title} at ${anomalies[0].dimensionLabel}, z = ${anomalies[0].zScore}).`
              : 'No statistical outliers above |z| ≥ 2.2 were detected.',
          evidenceRef: 'Deterministic Z-Score Anomaly Engine',
          visible: true,
        },
        {
          id: 'sec_5',
          key: 'outlook',
          title: 'Forward Outlook',
          content: forecastPreview.summaryText,
          evidenceRef: '6-Month OLS Forecast',
          visible: true,
        },
        {
          id: 'sec_6',
          key: 'recommended_actions',
          title: 'Recommended Actions',
          content:
            recommendations[0]?.suggestedAction ??
            'Standardize categorical labels and monitor monthly churn thresholds.',
          evidenceRef: 'Evidence-Backed Recommendations',
          visible: true,
        },
      ],
      provenance: forecastPreview.provenance,
    },
  ];

  const reports: SavedReport[] = [
    {
      id: 'rep_q4_exec',
      workspaceId,
      datasetId: dsSaas.id,
      dashboardId: dashboards[0].id,
      title: 'Q4 Executive Performance & Data Health Brief',
      reportingPeriod: '2025-07 to 2026-11',
      executiveSummary: stories[0].sections[0].content,
      includedSections: ['Executive Summary', 'KPIs', 'Data Quality', 'Anomalies', 'Recommendations', 'Goals'],
      generatedAt: now,
      generatedBy: ownerName,
      provenance: forecastPreview.provenance,
    },
  ];

  const scheduledReports: ScheduledReportConfig[] = [
    {
      id: 'sched_weekly_exec',
      workspaceId,
      reportTitle: 'Weekly Revenue & Churn Executive Brief',
      datasetId: dsSaas.id,
      dashboardId: dashboards[0].id,
      frequency: 'Weekly',
      deliveryNote: 'Manual Run-Now or In-App Evaluation Snapshot',
      enabled: true,
      lastRunAt: now,
      lastRunStatus: 'Success',
      executionHistory: [
        {
          id: makeId('exec'),
          runAt: now,
          status: 'Success',
          note: 'Initial baseline report snapshot compiled via deterministic engine.',
        },
      ],
    },
  ];

  const notifications: AppNotification[] = [
    ...(anomalies.length > 0
      ? [
          {
            id: makeId('notif'),
            workspaceId,
            category: 'anomaly' as const,
            title: anomalies[0].title,
            message: anomalies[0].evidence,
            severity: anomalies[0].severity,
            read: false,
            createdAt: now,
            targetView: 'anomalies',
          },
        ]
      : []),
    ...goals
      .filter((g) => g.status === 'At Risk' || g.status === 'Behind Target')
      .map((g) => ({
        id: makeId('notif'),
        workspaceId,
        category: 'goal_alert' as const,
        title: `Goal Attention: ${g.name}`,
        message: `Achievement is ${g.achievementPct}% (${g.status}).`,
        severity: (g.status === 'At Risk' ? 'High' : 'Medium') as 'High' | 'Medium',
        read: false,
        createdAt: now,
        targetView: 'goals',
      })),
  ];

  const workspaces: Workspace[] = [
    {
      id: workspaceId,
      name: 'Datara Executive Analytics',
      description: 'Primary intelligence workspace for revenue, operations, and executive reporting.',
      plan: 'Pro',
      ownerId,
      createdAt: now,
      members: [
        {
          id: 'mem_1',
          userId: ownerId,
          name: ownerName,
          email: ownerEmail,
          role: 'OWNER',
          joinedAt: now,
        },
        {
          id: 'mem_2',
          userId: 'usr_analyst',
          name: 'Marcus Chen',
          email: 'marcus.chen@datara.io',
          role: 'EDITOR',
          joinedAt: now,
        },
        {
          id: 'mem_3',
          userId: 'usr_viewer',
          name: 'Priya Nair',
          email: 'priya.nair@datara.io',
          role: 'VIEWER',
          joinedAt: now,
        },
      ],
      invitations: [],
      activity: [
        {
          id: makeId('act'),
          workspaceId,
          actorName: ownerName,
          action: 'Created workspace & loaded baseline datasets',
          target: 'Global SaaS Revenue & Retention',
          timestamp: now,
        },
      ],
    },
  ];

  return {
    workspaces,
    datasets,
    kpis,
    dashboards,
    anomalies,
    recommendations,
    goals,
    scenarios,
    stories,
    reports,
    scheduledReports,
    notifications,
  };
}
