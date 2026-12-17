import React, { useEffect, useMemo, useState } from 'react';
import { motion, MotionConfig } from 'motion/react';
import {
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Sparkles,
  BarChart3,
  Table2,
  TrendingUp,
  Search,
  X,
} from 'lucide-react';
import { DataraLogo } from '../components/DataraLogo';
import { DataraChart } from '../components/DataraChart';
import Hero from '../components/Hero';
import { useCountUp } from '../hooks/useCountUp';
import { dataraApi } from '../services/apiClient';
import type { ForecastPoint, WorkspaceBundle } from '../types/datara';

const revealUp = {
  initial: { opacity: 0, y: 12 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: '-40px' },
  transition: { duration: 0.35, ease: [0.16, 1, 0.3, 1] as const },
};

function ProofMetric({
  value,
  suffix = '',
  label,
  detail,
}: {
  value: number;
  suffix?: string;
  label: string;
  detail: string;
}) {
  const animated = useCountUp(value, 550);
  return (
    <div className="py-5 sm:px-6 sm:py-3 first:sm:pl-0 last:sm:pr-0">
      <div className="font-mono-tabular text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900">
        {Math.round(animated)}
        {suffix}
      </div>
      <div className="mt-1.5 text-sm font-semibold text-slate-900">{label}</div>
      <div className="mt-1 text-xs leading-relaxed text-slate-500">{detail}</div>
    </div>
  );
}

type StudioTab = 'overview' | 'ai' | 'quality' | 'forecast';
type PeriodKey = 'fy25' | 'h2' | 'q4';
type ChartKind = 'bar' | 'area' | 'pie';

interface TraceDetail {
  title: string;
  label: string;
  dataset: string;
  columns: string[];
  formula: string;
  rows: string;
  summary: string;
}

const STUDIO_SERIES: Record<
  PeriodKey,
  {
    label: string;
    revenue: string;
    margin: string;
    accounts: string;
    nrr: string;
    chart: { label: string; value: number }[];
    donut: { label: string; value: number }[];
    trace: TraceDetail;
  }
> = {
  fy25: {
    label: 'FY 2025 (Jan–Dec)',
    revenue: '$4.82M',
    margin: '64.2%',
    accounts: '1,428',
    nrr: '118.4%',
    chart: [
      { label: 'Jan', value: 318000 },
      { label: 'Feb', value: 334000 },
      { label: 'Mar', value: 361000 },
      { label: 'Apr', value: 352000 },
      { label: 'May', value: 389000 },
      { label: 'Jun', value: 404000 },
      { label: 'Jul', value: 398000 },
      { label: 'Aug', value: 416000 },
      { label: 'Sep', value: 432000 },
      { label: 'Oct', value: 448000 },
      { label: 'Nov', value: 492000 },
      { label: 'Dec', value: 476000 },
    ],
    donut: [
      { label: 'North America', value: 2260000 },
      { label: 'EMEA', value: 1410000 },
      { label: 'APAC', value: 780000 },
      { label: 'LATAM', value: 370000 },
    ],
    trace: {
      title: 'Net Revenue Aggregation',
      label: 'Calculated by Datara',
      dataset: 'Q4_Revenue_Ledger.csv',
      columns: ['order_date', 'net_revenue', 'region', 'account_tier'],
      formula: 'SUM(net_revenue) GROUP BY MONTH(order_date)',
      rows: '4,280 / 4,280 verified rows',
      summary: 'Deterministic aggregation across all 12 calendar months with zero missing numeric records.',
    },
  },
  h2: {
    label: 'H2 2025 (Jul–Dec)',
    revenue: '$2.66M',
    margin: '65.8%',
    accounts: '1,428',
    nrr: '120.1%',
    chart: [
      { label: 'Jul', value: 398000 },
      { label: 'Aug', value: 416000 },
      { label: 'Sep', value: 432000 },
      { label: 'Oct', value: 448000 },
      { label: 'Nov', value: 492000 },
      { label: 'Dec', value: 476000 },
    ],
    donut: [
      { label: 'North America', value: 1245000 },
      { label: 'EMEA', value: 790000 },
      { label: 'APAC', value: 425000 },
      { label: 'LATAM', value: 202000 },
    ],
    trace: {
      title: 'H2 Segment Performance',
      label: 'Calculated by Datara',
      dataset: 'Q4_Revenue_Ledger.csv',
      columns: ['order_date', 'net_revenue', 'gross_margin'],
      formula: 'SUM(net_revenue) WHERE order_date >= 2025-07-01',
      rows: '2,314 / 4,280 filtered rows',
      summary: 'Filtered period calculation showing +1.6pp gross margin expansion from Enterprise renewals.',
    },
  },
  q4: {
    label: 'Q4 2025 (Oct–Dec)',
    revenue: '$1.42M',
    margin: '67.1%',
    accounts: '1,186',
    nrr: '122.6%',
    chart: [
      { label: 'Oct', value: 448000 },
      { label: 'Nov', value: 492000 },
      { label: 'Dec', value: 476000 },
    ],
    donut: [
      { label: 'North America', value: 668000 },
      { label: 'EMEA', value: 421000 },
      { label: 'APAC', value: 224000 },
      { label: 'LATAM', value: 103000 },
    ],
    trace: {
      title: 'Q4 Close Ledger',
      label: 'Calculated by Datara',
      dataset: 'Q4_Revenue_Ledger.csv',
      columns: ['order_date', 'net_revenue', 'discount_pct'],
      formula: 'SUM(net_revenue) WHERE quarter = "Q4"',
      rows: '1,218 / 4,280 filtered rows',
      summary: 'November Enterprise co-term expansion drove a +2.4s positive revenue anomaly.',
    },
  },
};

const AI_QUERIES = [
  {
    id: 'spike',
    prompt: 'Why did net revenue peak in November?',
    intent: 'Anomaly + Segment Attribution',
    answer:
      'November net revenue reached $492,000 (+14.0% vs 6-month baseline of $431,500, Z-score +2.41). North America Enterprise multi-year renewals contributed $148,400 of the incremental lift while average discounting narrowed from 9.4% to 6.1%.',
    rows: [
      ['North America · Enterprise', '$241,800', '+21.4%', '6.1%'],
      ['EMEA · Mid-Market', '$134,200', '+11.8%', '7.8%'],
      ['APAC · Growth', '$78,500', '+8.2%', '8.4%'],
      ['LATAM · Standard', '$37,500', '+3.1%', '9.2%'],
    ],
    chart: [
      { label: 'NA Ent', value: 241800 },
      { label: 'EMEA Mid', value: 134200 },
      { label: 'APAC Gro', value: 78500 },
      { label: 'LATAM', value: 37500 },
    ],
    trace: {
      title: 'AI Attribution Query',
      label: 'AI interpretation',
      dataset: 'Q4_Revenue_Ledger.csv',
      columns: ['order_date', 'region', 'account_tier', 'net_revenue', 'discount_pct'],
      formula: 'Z_SCORE(SUM(net_revenue) BY month) + GROUP BY region, account_tier',
      rows: '412 November records analyzed',
      summary: 'Engine computed Z-scores and group breakdowns before Gemini synthesized the explanation.',
    },
  },
  {
    id: 'margin',
    prompt: 'Compare North America vs EMEA gross margin',
    intent: 'Cross-Segment Comparison',
    answer:
      'North America maintained a 67.4% gross margin across $2.26M in annual volume, outperforming EMEA (62.8% across $1.41M) by +4.6 percentage points due to lower onboarding support hours per contract.',
    rows: [
      ['North America', '$2,260,000', '67.4%', '121.0%'],
      ['EMEA', '$1,410,000', '62.8%', '115.4%'],
      ['APAC', '$780,000', '61.5%', '114.2%'],
      ['LATAM', '$370,000', '58.9%', '109.8%'],
    ],
    chart: [
      { label: 'North America', value: 67.4 },
      { label: 'EMEA', value: 62.8 },
      { label: 'APAC', value: 61.5 },
      { label: 'LATAM', value: 58.9 },
    ],
    trace: {
      title: 'Margin Comparison Trace',
      label: 'Calculated by Datara',
      dataset: 'Q4_Revenue_Ledger.csv',
      columns: ['region', 'net_revenue', 'cogs', 'gross_margin_pct'],
      formula: '(SUM(net_revenue) - SUM(cogs)) / SUM(net_revenue) GROUP BY region',
      rows: '3,670 North America + EMEA rows',
      summary: 'Direct deterministic margin ratio aggregated across regional cost centers.',
    },
  },
];

const QUALITY_DIMENSIONS_RAW = [
  { key: 'Completeness', score: 94.2, cleanScore: 99.6, weight: '30%', detail: 'Missing region tags on 19 rows' },
  { key: 'Validity', score: 96.4, cleanScore: 99.8, weight: '25%', detail: '6 malformed ISO date strings' },
  { key: 'Consistency', score: 91.5, cleanScore: 98.9, weight: '20%', detail: 'Mixed casing on SKU prefixes' },
  { key: 'Uniqueness', score: 95.8, cleanScore: 100.0, weight: '15%', detail: '14 duplicate invoice IDs' },
  { key: 'Freshness', score: 100.0, cleanScore: 100.0, weight: '10%', detail: 'Synced 18 minutes ago' },
];

const FORECAST_BASE: ForecastPoint[] = [
  { period: 'Jul', actual: 398000, forecast: null, lowerBound: null, upperBound: null, isForecast: false },
  { period: 'Aug', actual: 416000, forecast: null, lowerBound: null, upperBound: null, isForecast: false },
  { period: 'Sep', actual: 432000, forecast: null, lowerBound: null, upperBound: null, isForecast: false },
  { period: 'Oct', actual: 448000, forecast: null, lowerBound: null, upperBound: null, isForecast: false },
  { period: 'Nov', actual: 492000, forecast: null, lowerBound: null, upperBound: null, isForecast: false },
  { period: 'Dec', actual: 476000, forecast: null, lowerBound: null, upperBound: null, isForecast: false },
  { period: 'Jan +1', actual: null, forecast: 504000, lowerBound: 482000, upperBound: 526000, isForecast: true },
  { period: 'Feb +2', actual: null, forecast: 521000, lowerBound: 491000, upperBound: 551000, isForecast: true },
  { period: 'Mar +3', actual: null, forecast: 539000, lowerBound: 501000, upperBound: 577000, isForecast: true },
  { period: 'Apr +4', actual: null, forecast: 556000, lowerBound: 509000, upperBound: 603000, isForecast: true },
  { period: 'May +5', actual: null, forecast: 574000, lowerBound: 518000, upperBound: 630000, isForecast: true },
  { period: 'Jun +6', actual: null, forecast: 591000, lowerBound: 527000, upperBound: 655000, isForecast: true },
];

interface MarketingViewProps {
  initialAuthTab?: 'register' | 'login' | 'otp';
  authNotice?: string | null;
  onEnterWorkspace: (bundle?: WorkspaceBundle, selectedPlan?: 'Free' | 'Pro' | 'Business') => void | Promise<void>;
}

export const MarketingView: React.FC<MarketingViewProps> = ({
  initialAuthTab = 'register',
  authNotice = null,
  onEnterWorkspace,
}) => {
  const [authTab, setAuthTab] = useState<'register' | 'login' | 'otp'>(initialAuthTab);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [otpLoading, setOtpLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(authNotice);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);
  const [otpAvailable, setOtpAvailable] = useState<boolean>(true);

  useEffect(() => {
    setAuthTab(initialAuthTab);
  }, [initialAuthTab]);

  useEffect(() => {
    if (authNotice) {
      setAuthError(authNotice);
      setAuthTab('login');
      const el = document.getElementById('access');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [authNotice]);

  useEffect(() => {
    let active = true;
    dataraApi
      .health()
      .then((h) => {
        if (active && typeof h.otpEmailAvailable === 'boolean') {
          setOtpAvailable(h.otpEmailAvailable);
        }
      })
      .catch(() => {
        // leave default gracefully
      });
    return () => {
      active = false;
    };
  }, []);

  // Interactive Studio Preview state
  const [studioTab, setStudioTab] = useState<StudioTab>('overview');
  const [period, setPeriod] = useState<PeriodKey>('fy25');
  const [chartType, setChartType] = useState<ChartKind>('bar');
  const [selectedAiIdx, setSelectedAiIdx] = useState(0);
  const [cleaningApplied, setCleaningApplied] = useState(false);
  const [forecastHorizon, setForecastHorizon] = useState<3 | 6>(6);
  const [activeTrace, setActiveTrace] = useState<TraceDetail | null>(null);

  const activePeriod = STUDIO_SERIES[period];
  const activeAi = AI_QUERIES[selectedAiIdx];

  const forecastPoints = useMemo(
    () => FORECAST_BASE.slice(0, 6 + forecastHorizon),
    [forecastHorizon]
  );

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authLoading) return;
    setAuthError(null);
    setAuthSuccess(null);
    setAuthLoading(true);
    try {
      let bundle: WorkspaceBundle;
      if (authTab === 'register') {
        bundle = await dataraApi.register({ name: name.trim(), email: email.trim(), password });
      } else if (authTab === 'login') {
        bundle = await dataraApi.login({ email: email.trim(), password });
      } else {
        bundle = await dataraApi.verifyOtp(email.trim(), otpCode.trim());
      }
      setPassword('');
      setOtpCode('');
      setPreviewOtp(null);
      setAuthSuccess('Workspace session verified. Entering Datara...');
      await onEnterWorkspace(bundle);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSendOtp = async () => {
    if (otpLoading || authLoading) return;
    setAuthError(null);
    setAuthSuccess(null);
    if (!email.trim()) {
      setAuthError('Enter your account email before requesting an OTP code.');
      return;
    }
    setOtpLoading(true);
    try {
      const res = await dataraApi.requestOtp(email.trim());
      setPreviewOtp(res.previewCode ?? null);
      setAuthSuccess(res.message || '6-digit verification code issued.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not send OTP.');
    } finally {
      setOtpLoading(false);
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#F7F8FA] text-slate-900">
        <main id="top">
          <Hero
            onOpenWorkspace={() => onEnterWorkspace()}
            onOpenLogin={() => {
              setAuthTab('login');
              setAuthError(null);
              setAuthSuccess(null);
              scrollToSection('access');
            }}
            onNavigateSection={scrollToSection}
          />

          {/* 4-Column Quantitative Proof Strip */}
          <section className="border-b border-slate-200 bg-white">
            <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
              <div className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
                <ProofMetric
                  value={5}
                  label="Data Quality Dimensions"
                  detail="Completeness, Validity, Consistency, Uniqueness, and Freshness scored on import."
                />
                <ProofMetric
                  value={100}
                  suffix="%"
                  label="Formula Traceability"
                  detail="Every KPI tile, chart widget, and narrative claim links back to source columns."
                />
                <ProofMetric
                  value={0}
                  label="AI-Fabricated Numbers"
                  detail="All math executes inside the deterministic analytics engine before AI explanation."
                />
                <ProofMetric
                  value={16}
                  label="Analytics Modules"
                  detail="Profiling, non-destructive cleaning, BI builder, forecasting, what-if, and PDF briefs."
                />
              </div>
            </div>
          </section>

          {/* Interactive Live Studio Preview */}
          <section id="capabilities" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
            <motion.div {...revealUp} className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
              <div className="max-w-2xl">
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                  Interactive Studio Preview
                </p>
                <h2 className="mt-2 font-serif-display text-3xl sm:text-4xl font-medium tracking-tight text-slate-900 text-balance">
                  Inspect the analytics studio before creating an account.
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
                  Switch views, slice billing quarters, preview non-destructive cleaning, or click Trace on any metric to verify its exact underlying formula.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onEnterWorkspace()}
                className="inline-flex items-center gap-2 self-start lg:self-auto rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Launch Full Workspace
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </motion.div>

            <motion.div
              {...revealUp}
              className="mt-10 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_14px_36px_-14px_rgba(15,23,42,0.12)]"
            >
              {/* Studio Header Chrome */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-[#F8FAFC] px-4 py-3">
                <div className="flex items-center gap-3 text-xs text-slate-500">
                  <span className="font-semibold text-slate-900">Executive Analytics</span>
                  <span>/</span>
                  <span className="font-mono-tabular text-slate-700">Q4_Revenue_Ledger.csv</span>
                  <span className="hidden sm:inline text-slate-400">·</span>
                  <span className="hidden sm:inline font-mono-tabular text-slate-500">4,280 rows × 14 cols</span>
                </div>

                <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
                  {(
                    [
                      ['overview', 'Overview & Charts', BarChart3],
                      ['ai', 'AI Analyst', Sparkles],
                      ['quality', 'Data Quality', Table2],
                      ['forecast', 'OLS Forecast', TrendingUp],
                    ] as const
                  ).map(([id, label, Icon]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setStudioTab(id);
                        setActiveTrace(null);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        studioTab === id
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Studio Body + Optional Inline Provenance Drawer */}
              <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
                <div className={activeTrace ? 'lg:col-span-8 bg-white' : 'lg:col-span-12 bg-white'}>
                  {studioTab === 'overview' && (
                    <div className="divide-y divide-slate-200">
                      {/* Controls Strip */}
                      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 bg-white">
                        <div className="flex items-center gap-1 text-xs">
                          {(
                            [
                              ['fy25', 'FY 2025'],
                              ['h2', 'H2 2025'],
                              ['q4', 'Q4 Close'],
                            ] as const
                          ).map(([key, label]) => (
                            <button
                              key={key}
                              type="button"
                              onClick={() => setPeriod(key)}
                              className={`rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap cursor-pointer ${
                                period === key
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  : 'text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>

                        <div className="flex items-center gap-2 text-xs">
                          <div className="flex items-center gap-1 border border-slate-200 rounded-md p-0.5">
                            {(
                              [
                                ['bar', 'Bar'],
                                ['area', 'Area'],
                                ['pie', 'Region Share'],
                              ] as const
                            ).map(([k, label]) => (
                              <button
                                key={k}
                                type="button"
                                onClick={() => setChartType(k)}
                                className={`px-2.5 py-1 rounded font-medium whitespace-nowrap cursor-pointer ${
                                  chartType === k
                                    ? 'bg-slate-900 text-white'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={() => setActiveTrace(activePeriod.trace)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:border-emerald-600 hover:text-emerald-700 whitespace-nowrap cursor-pointer"
                          >
                            <Search className="w-3 h-3" />
                            Trace Formula
                          </button>
                        </div>
                      </div>

                      {/* Flush Hairline KPI Ribbon */}
                      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
                        {[
                          { label: 'Net Revenue', val: activePeriod.revenue, delta: '+14.2% YoY' },
                          { label: 'Gross Margin', val: activePeriod.margin, delta: '+1.8pp vs target' },
                          { label: 'Active Accounts', val: activePeriod.accounts, delta: '+92 net new' },
                          { label: 'Net Dollar Retention', val: activePeriod.nrr, delta: 'Enterprise cohort' },
                        ].map((m) => (
                          <div key={m.label} className="px-5 py-4">
                            <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500">
                              <span>{m.label}</span>
                              <button
                                type="button"
                                onClick={() => setActiveTrace(activePeriod.trace)}
                                className="text-emerald-700 hover:underline cursor-pointer"
                              >
                                Trace
                              </button>
                            </div>
                            <div className="mt-1.5 font-mono-tabular text-2xl font-semibold text-slate-900">
                              {m.val}
                            </div>
                            <div className="mt-1 text-[11px] text-emerald-700 font-medium">{m.delta}</div>
                          </div>
                        ))}
                      </div>

                      {/* Real Chart Surface */}
                      <div className="p-5 sm:p-6">
                        <div className="mb-3 flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-900">
                            {chartType === 'pie'
                              ? `Regional Revenue Share · ${activePeriod.label}`
                              : `Monthly Net Revenue · ${activePeriod.label}`}
                          </span>
                          <span className="text-slate-500">Calculated by Datara Deterministic Engine</span>
                        </div>
                        <DataraChart
                          type={chartType}
                          data={chartType === 'pie' ? activePeriod.donut : activePeriod.chart}
                          format="currency"
                          height={230}
                        />
                      </div>
                    </div>
                  )}

                  {studioTab === 'ai' && (
                    <div className="grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-slate-200">
                      <div className="md:col-span-4 bg-[#F8FAFC] p-5 space-y-3">
                        <div className="text-xs font-semibold text-slate-900">Grounded Prompt Library</div>
                        <p className="text-[11px] leading-relaxed text-slate-500">
                          Select a question to inspect how Datara routes calculations deterministically before generating prose.
                        </p>
                        <div className="space-y-1.5 pt-1">
                          {AI_QUERIES.map((q, idx) => (
                            <button
                              key={q.id}
                              type="button"
                              onClick={() => {
                                setSelectedAiIdx(idx);
                                setActiveTrace(q.trace);
                              }}
                              className={`w-full text-left rounded-lg border px-3 py-2.5 text-xs transition-colors cursor-pointer ${
                                selectedAiIdx === idx
                                  ? 'border-emerald-600 bg-white text-slate-900 font-medium'
                                  : 'border-slate-200 bg-white/70 text-slate-600 hover:border-slate-300'
                              }`}
                            >
                              {q.prompt}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="md:col-span-8 p-5 sm:p-6 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 text-xs">
                          <span className="font-semibold text-slate-900">{activeAi.prompt}</span>
                          <span className="text-emerald-700 font-medium">{activeAi.intent}</span>
                        </div>
                        <p className="text-sm leading-relaxed text-slate-700">{activeAi.answer}</p>

                        <div className="overflow-x-auto border border-slate-200 rounded-lg">
                          <table className="w-full text-left text-xs">
                            <thead className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-slate-600">
                              <tr>
                                <th className="px-3 py-2">Segment</th>
                                <th className="px-3 py-2 text-right">Metric A</th>
                                <th className="px-3 py-2 text-right">Metric B</th>
                                <th className="px-3 py-2 text-right">Rate</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 font-mono-tabular">
                              {activeAi.rows.map((r) => (
                                <tr key={r[0]} className="hover:bg-slate-50/70">
                                  <td className="px-3 py-2 font-sans font-medium text-slate-900">{r[0]}</td>
                                  <td className="px-3 py-2 text-right text-slate-700">{r[1]}</td>
                                  <td className="px-3 py-2 text-right text-emerald-700">{r[2]}</td>
                                  <td className="px-3 py-2 text-right text-slate-700">{r[3]}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        <div className="flex items-center justify-between text-xs pt-1">
                          <span className="text-slate-500">
                            Grounded output · Zero LLM arithmetic
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveTrace(activeAi.trace)}
                            className="font-medium text-emerald-700 hover:underline cursor-pointer"
                          >
                            Inspect Provenance
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {studioTab === 'quality' && (
                    <div className="divide-y divide-slate-200">
                      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 bg-white">
                        <div>
                          <div className="text-xs text-slate-500">Weighted 5-Dimension Quality Index</div>
                          <div className="mt-1 flex items-baseline gap-3">
                            <span className="font-mono-tabular text-3xl font-semibold text-slate-900">
                              {cleaningApplied ? '99.6' : '95.1'}
                            </span>
                            <span className="text-xs text-slate-500">/ 100</span>
                            <span className="text-xs font-medium text-emerald-700">
                              {cleaningApplied
                                ? 'Cleaned view active · Original snapshot preserved'
                                : '38 cell issues flagged for review'}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setCleaningApplied((v) => !v)}
                          className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            cleaningApplied
                              ? 'border border-slate-300 bg-white text-slate-900 hover:bg-slate-50'
                              : 'bg-emerald-700 text-white hover:bg-emerald-800'
                          }`}
                        >
                          {cleaningApplied ? 'Revert to Raw Snapshot' : 'Preview Non-Destructive Cleaning'}
                        </button>
                      </div>

                      <div className="divide-y divide-slate-200">
                        {QUALITY_DIMENSIONS_RAW.map((dim) => {
                          const score = cleaningApplied ? dim.cleanScore : dim.score;
                          return (
                            <div
                              key={dim.key}
                              className="grid grid-cols-1 sm:grid-cols-12 items-center gap-3 px-5 py-3 text-xs"
                            >
                              <div className="sm:col-span-3 font-medium text-slate-900">
                                {dim.key}{' '}
                                <span className="font-mono-tabular text-slate-400">({dim.weight})</span>
                              </div>
                              <div className="sm:col-span-4">
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                                  <div
                                    className="h-full bg-emerald-600 transition-all duration-300"
                                    style={{ width: `${score}%` }}
                                  />
                                </div>
                              </div>
                              <div className="sm:col-span-2 font-mono-tabular font-semibold text-slate-900 sm:text-right">
                                {score.toFixed(1)}%
                              </div>
                              <div className="sm:col-span-3 text-slate-500 sm:text-right">
                                {cleaningApplied ? 'Verified clean' : dim.detail}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {studioTab === 'forecast' && (
                    <div className="p-5 sm:p-6 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                        <div className="text-xs">
                          <div className="font-semibold text-slate-900">
                            Ordinary Least Squares Revenue Trajectory (95% Confidence Band)
                          </div>
                          <div className="mt-0.5 font-mono-tabular text-slate-500">
                            R² = 0.941 · Monthly Slope = +$17,480 / period
                          </div>
                        </div>
                        <div className="flex items-center gap-1 border border-slate-200 rounded-md p-0.5 text-xs">
                          {([3, 6] as const).map((h) => (
                            <button
                              key={h}
                              type="button"
                              onClick={() => setForecastHorizon(h)}
                              className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                                forecastHorizon === h
                                  ? 'bg-slate-900 text-white'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              +{h} Months
                            </button>
                          ))}
                        </div>
                      </div>

                      <DataraChart
                        type="forecast"
                        forecastPoints={forecastPoints}
                        format="currency"
                        height={240}
                      />
                    </div>
                  )}
                </div>

                {/* Inline Provenance Drawer inside the Studio Preview */}
                {activeTrace && (
                  <aside className="lg:col-span-4 bg-[#F8FAFC] p-5 flex flex-col justify-between gap-4">
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
                        <div>
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                            {activeTrace.label}
                          </div>
                          <div className="mt-0.5 text-sm font-semibold text-slate-900">
                            {activeTrace.title}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTrace(null)}
                          className="rounded p-1 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 cursor-pointer"
                          aria-label="Close provenance preview"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="space-y-2.5 text-xs">
                        <div>
                          <div className="text-[11px] text-slate-500">Source Dataset</div>
                          <div className="font-mono-tabular font-medium text-slate-900">{activeTrace.dataset}</div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">Rows Considered</div>
                          <div className="font-mono-tabular font-medium text-slate-900">{activeTrace.rows}</div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">Columns Referenced</div>
                          <div className="mt-0.5 font-mono-tabular text-slate-700">
                            {activeTrace.columns.join(' · ')}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">Deterministic Formula</div>
                          <pre className="mt-1 overflow-x-auto rounded border border-slate-200 bg-white p-2.5 font-mono-tabular text-[11px] text-slate-800">
                            {activeTrace.formula}
                          </pre>
                        </div>
                        <p className="text-slate-600 leading-relaxed">{activeTrace.summary}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 border-t border-slate-200 pt-3 text-[11px] text-slate-500">
                      <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>Datara Deterministic Engine v1.0</span>
                    </div>
                  </aside>
                )}
              </div>
            </motion.div>
          </section>

          {/* Editorial Mechanism -> Proof Architecture */}
          <section id="workflow" className="border-t border-slate-200 bg-white py-20">
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
              <motion.div {...revealUp} className="grid grid-cols-1 gap-12 lg:grid-cols-12 items-start">
                <div className="lg:col-span-5 space-y-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                    Analytical Architecture
                  </p>
                  <h2 className="font-serif-display text-3xl sm:text-4xl font-medium tracking-tight text-slate-900 text-balance">
                    Every number stays anchored to its source rows.
                  </h2>
                  <p className="text-sm leading-relaxed text-slate-600">
                    Upload raw CSV, Excel workbooks, or JSON arrays once. Datara separates exact statistical calculation from natural-language explanation so nothing is guessed or fabricated.
                  </p>
                  <div className="border-t border-slate-200 pt-4 font-mono-tabular text-xs text-slate-700">
                    Score = 0.30·Completeness + 0.25·Validity + 0.20·Consistency + 0.15·Uniqueness + 0.10·Freshness
                  </div>
                </div>

                <div className="lg:col-span-7 divide-y divide-slate-200 border-y border-slate-200">
                  {[
                    {
                      step: '01',
                      title: 'Non-Destructive Ingestion & Cleaning',
                      detail:
                        'Every import preserves an immutable original snapshot. Fill nulls, trim whitespace, standardize casing, cast types, and deduplicate with full before/after audit history.',
                      meta: 'CSV · XLSX · XLS · JSON',
                    },
                    {
                      step: '02',
                      title: 'Deterministic KPI & Z-Score Engine',
                      detail:
                        'Define versioned KPIs with filters, period-over-period growth, segment breakdowns, Z-score anomaly sweeps, and Pearson correlation matrices.',
                      meta: 'Zero AI math · Full formula trace',
                    },
                    {
                      step: '03',
                      title: 'Grounded AI Analyst & Story Narratives',
                      detail:
                        'Natural-language queries compile into engine operations first. Gemini explains verified aggregations, outlier drivers, and multi-section executive stories.',
                      meta: 'Schema-aware · Cited rows',
                    },
                    {
                      step: '04',
                      title: 'OLS Forecasting, What-If & Safe Exports',
                      detail:
                        'Model hypothetical price or volume scenarios without mutating source tables, share revocable read-only dashboards, and export formula-safe CSV and PDF reports.',
                      meta: '95% CI trends · Audit-ready PDF',
                    },
                  ].map((item) => (
                    <div key={item.step} className="py-5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-baseline">
                      <div className="sm:col-span-2 font-mono-tabular text-xs font-semibold text-emerald-700">
                        {item.step} ·
                      </div>
                      <div className="sm:col-span-10 space-y-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <h3 className="text-base font-semibold text-slate-900">{item.title}</h3>
                          <span className="font-mono-tabular text-[11px] text-slate-500">{item.meta}</span>
                        </div>
                        <p className="text-xs leading-relaxed text-slate-600">{item.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            </div>
          </section>

          {/* Workspace Plans Matrix */}
          <section id="pricing" className="border-t border-slate-200 bg-[#F7F8FA] py-20">
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
              <motion.div {...revealUp} className="max-w-2xl">
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                  Workspace Plans
                </p>
                <h2 className="mt-2 font-serif-display text-3xl sm:text-4xl font-medium tracking-tight text-slate-900 text-balance">
                  Predictable workspace quotas for individuals and teams.
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  Every quota is enforced per workspace with role-based permissions built in from the start.
                </p>
              </motion.div>

              <motion.div
                {...revealUp}
                className="mt-10 overflow-hidden rounded-xl border border-slate-200 bg-white divide-y lg:divide-y-0 lg:divide-x divide-slate-200 grid grid-cols-1 lg:grid-cols-3"
              >
                {[
                  {
                    tier: 'Free',
                    audience: 'For students & solo analysts',
                    price: '$0',
                    cadence: 'per workspace / month',
                    featured: false,
                    limits: [
                      '3 active datasets (25 MB storage)',
                      '2 interactive dashboards',
                      '50 AI Data Analyst requests / month',
                      '2 workspace members with RBAC',
                    ],
                  },
                  {
                    tier: 'Pro',
                    audience: 'For scaling analytics teams',
                    price: '$49',
                    cadence: 'per workspace / month',
                    featured: true,
                    limits: [
                      '25 active datasets (500 MB storage)',
                      '20 interactive dashboards & version history',
                      '1,000 AI Data Analyst & Story requests',
                      '15 workspace members (Owner, Admin, Editor, Viewer)',
                    ],
                  },
                  {
                    tier: 'Business',
                    audience: 'For multi-workspace organizations',
                    price: '$149',
                    cadence: 'per workspace / month',
                    featured: false,
                    limits: [
                      '250 active datasets (5,000 MB storage)',
                      '200 dashboards & revocable share links',
                      '10,000 AI Data Analyst & Story requests',
                      '100 workspace members & full activity logs',
                    ],
                  },
                ].map((plan) => (
                  <div
                    key={plan.tier}
                    className={`flex flex-col justify-between p-7 ${
                      plan.featured ? 'bg-[#F8FAFC]' : 'bg-white'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-emerald-700">{plan.audience}</span>
                        {plan.featured && (
                          <span className="font-semibold uppercase tracking-wider text-slate-900">
                            Recommended
                          </span>
                        )}
                      </div>
                      <div className="mt-3 flex items-baseline justify-between border-b border-slate-200 pb-5">
                        <h3 className="text-xl font-semibold text-slate-900">{plan.tier}</h3>
                        <div className="text-right">
                          <span className="font-mono-tabular text-3xl font-semibold text-slate-900">{plan.price}</span>
                          <span className="block text-[11px] text-slate-500">{plan.cadence}</span>
                        </div>
                      </div>
                      <ul className="mt-5 space-y-2.5 text-xs text-slate-600">
                        {plan.limits.map((lim) => (
                          <li key={lim} className="flex items-start gap-2">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                            <span>{lim}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-8">
                      <button
                        type="button"
                        onClick={() => onEnterWorkspace(undefined, plan.tier as 'Free' | 'Pro' | 'Business')}
                        className={`w-full rounded-lg px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                          plan.featured
                            ? 'bg-slate-900 text-white hover:bg-slate-800'
                            : 'border border-slate-300 bg-white text-slate-900 hover:bg-slate-50'
                        }`}
                      >
                        Start With {plan.tier}
                      </button>
                    </div>
                  </div>
                ))}
              </motion.div>
            </div>
          </section>

          {/* Minimalist Account Access Split */}
          <section id="access" className="border-t border-slate-200 bg-white py-20">
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
              <motion.div
                {...revealUp}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200"
              >
                <div className="lg:col-span-6 p-7 sm:p-10 flex flex-col justify-between gap-6">
                  <div className="space-y-4">
                    <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                      Account Access
                    </p>
                    <h2 className="font-serif-display text-3xl sm:text-4xl font-medium tracking-tight text-slate-900 text-balance">
                      Create your workspace or sign in immediately.
                    </h2>
                    <p className="text-sm leading-relaxed text-slate-600">
                      Register a private workspace, sign in with your password or 6-digit Email OTP, or jump straight into the pre-loaded Executive Analytics workspace.
                    </p>
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={() => onEnterWorkspace()}
                      className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-900 hover:border-emerald-600 hover:text-emerald-700 transition-colors cursor-pointer"
                    >
                      Explore Demo Workspace Without Sign-Up
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-6 bg-[#F8FAFC] p-7 sm:p-10 space-y-5">
                  <div className="flex items-center gap-1 border-b border-slate-200 pb-3 text-xs">
                    {(
                      [
                        ['register', 'Sign Up'],
                        ['login', 'Sign In'],
                        ['otp', 'Email OTP'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          setAuthTab(key);
                          setPassword('');
                          setOtpCode('');
                          setPreviewOtp(null);
                          setAuthError(null);
                          setAuthSuccess(null);
                        }}
                        className={`px-3.5 py-1.5 font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          authTab === key
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <form onSubmit={handleAuthSubmit} className="space-y-4 text-xs">
                    {authTab === 'register' && (
                      <div>
                        <label htmlFor="marketing-auth-name" className="block font-medium text-slate-700 mb-1">Full Name</label>
                        <input
                          id="marketing-auth-name"
                          name="name"
                          type="text"
                          required
                          autoComplete="name"
                          placeholder="Alex Mercer"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                    )}

                    <div>
                      <label htmlFor="marketing-auth-email" className="block font-medium text-slate-700 mb-1">Work Email</label>
                      <input
                        id="marketing-auth-email"
                        name="email"
                        type="email"
                        required
                        autoComplete="email"
                        placeholder="name@company.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                      />
                    </div>

                    {authTab !== 'otp' ? (
                      <div>
                        <label htmlFor={`marketing-auth-password-${authTab}`} className="block font-medium text-slate-700 mb-1">
                          {authTab === 'register' ? 'Password (min 6 characters)' : 'Password'}
                        </label>
                        <input
                          key={`marketing-auth-password-${authTab}`}
                          id={`marketing-auth-password-${authTab}`}
                          name="password"
                          type="password"
                          required
                          minLength={authTab === 'register' ? 6 : 1}
                          autoComplete={authTab === 'register' ? 'new-password' : 'current-password'}
                          placeholder="••••••••"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <label className="block font-medium text-slate-700">One-Time Passcode</label>
                        {!otpAvailable && (
                          <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-800">
                            Email OTP is currently unavailable because no external email delivery service is configured. Please use Sign Up or Sign In with your password.
                          </div>
                        )}
                        <div className="flex flex-col sm:flex-row gap-2">
                          <button
                            type="button"
                            disabled={!otpAvailable || otpLoading || authLoading}
                            onClick={handleSendOtp}
                            className="rounded-lg border border-emerald-600 bg-white px-4 py-2.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
                          >
                            {otpLoading ? 'Sending…' : 'Request 6-Digit Code'}
                          </button>
                          <input
                            type="text"
                            required
                            disabled={!otpAvailable}
                            placeholder="Enter 6-digit code"
                            value={otpCode}
                            onChange={(e) => setOtpCode(e.target.value)}
                            className="flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono-tabular text-sm text-slate-900 placeholder:text-slate-400 disabled:opacity-50 focus:border-emerald-600 focus:outline-none"
                          />
                        </div>
                        {previewOtp && (
                          <p className="font-mono-tabular text-[11px] text-emerald-700">
                            Preview Verification Code: {previewOtp}
                          </p>
                        )}
                      </div>
                    )}

                    {authError && (
                      <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-red-700">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{authError}</span>
                      </div>
                    )}

                    {authSuccess && (
                      <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-800">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>{authSuccess}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={authLoading}
                      className="w-full rounded-lg bg-slate-900 px-4 py-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {authLoading
                        ? 'Verifying…'
                        : authTab === 'register'
                          ? 'Create Workspace Account'
                          : authTab === 'login'
                            ? 'Sign In to Workspace'
                            : 'Verify OTP & Sign In'}
                    </button>
                  </form>
                </div>
              </motion.div>
            </div>
          </section>
        </main>

        {/* Quiet Footer */}
        <footer className="border-t border-slate-200 bg-white">
          <div className="mx-auto flex max-w-7xl flex-col sm:flex-row items-start sm:items-center justify-between gap-4 px-4 py-8 sm:px-6 lg:px-8 text-xs text-slate-500">
            <div className="flex items-center gap-4">
              <DataraLogo compact />
              <span>Datara Business Intelligence Platform</span>
            </div>
            <div className="flex flex-wrap items-center gap-6">
              <a href="#capabilities" className="hover:text-slate-900 transition-colors">
                Studio Preview
              </a>
              <a href="#pricing" className="hover:text-slate-900 transition-colors">
                Pricing
              </a>
              <button
                type="button"
                onClick={() => onEnterWorkspace()}
                className="hover:text-slate-900 transition-colors cursor-pointer"
              >
                Workspace
              </button>
            </div>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
};
