import React, { useEffect, useState } from 'react';
import { Send, ShieldCheck, Sparkles, AlertCircle } from 'lucide-react';
import type { AIAnalystMessage, Dataset, ProvenanceRecord } from '../types/datara';
import { dataraApi } from '../services/apiClient';
import { DataraChart } from '../components/DataraChart';
import { makeId } from '../engine/analyticsEngine';

interface AIAnalystViewProps {
  workspaceId: string;
  datasets: Dataset[];
  activeDatasetId: string;
  onSelectDataset: (id: string) => void;
  onInspectProvenance: (prov: ProvenanceRecord) => void;
  onAiUsageIncrement: () => void;
}

const STARTER_PROMPTS = [
  'Summarize the dataset and overall data quality',
  'Which segment or category generates the highest total revenue?',
  'Show monthly growth trend over time',
  'Are there unusual anomalies or outliers in the data?',
  'What are the strongest correlations across numeric columns?',
  'Forecast the primary revenue metric for the next 6 periods',
];

export const AIAnalystView: React.FC<AIAnalystViewProps> = ({
  workspaceId,
  datasets,
  activeDatasetId,
  onSelectDataset,
  onInspectProvenance,
  onAiUsageIncrement,
}) => {
  const dataset = datasets.find((d) => d.id === activeDatasetId) ?? datasets[0] ?? null;
  const [messagesByDataset, setMessagesByDataset] = useState<Record<string, AIAnalystMessage[]>>({});
  const [question, setQuestion] = useState('');
  const [format, setFormat] = useState<'Quick Answer' | 'Analysis' | 'Deep Analysis'>('Analysis');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setQuestion('');
    setErrorMsg(null);
  }, [dataset?.id]);

  if (!dataset) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-12 text-center">
        <p className="text-sm text-slate-700">Import or select a dataset to start querying with Datara AI Analyst.</p>
      </div>
    );
  }

  const messages = messagesByDataset[dataset.id] ?? [];
  const safeMessages = messages.filter(
    (m): m is AIAnalystMessage => Boolean(m && typeof m.role === 'string')
  );

  const submitQuestion = async (qText: string) => {
    const trimmed = qText.trim();
    if (!trimmed || loading) return;
    setErrorMsg(null);
    const targetDsId = dataset.id;

    const userMsg: AIAnalystMessage = {
      id: makeId('u'),
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString(),
    };
    const nextHistory = [...safeMessages, userMsg];
    setMessagesByDataset((prev) => ({
      ...prev,
      [targetDsId]: nextHistory,
    }));
    setQuestion('');
    setLoading(true);

    try {
      const res = await dataraApi.askAnalyst({
        workspaceId,
        datasetId: targetDsId,
        question: trimmed,
        format,
        history: nextHistory.map((m) => ({ role: m.role, content: m.content })),
      });
      if (!res?.message || typeof res.message.role !== 'string' || typeof res.message.content !== 'string') {
        throw new Error('AI Data Analyst returned an incomplete response. Please try again.');
      }
      setMessagesByDataset((prev) => ({
        ...prev,
        [targetDsId]: [
          ...(prev[targetDsId] ?? []).filter((m): m is AIAnalystMessage => Boolean(m && typeof m.role === 'string')),
          res.message,
        ],
      }));
      onAiUsageIncrement();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach AI Data Analyst.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 min-h-[640px]">
      {/* Context Sidebar */}
      <aside className="lg:col-span-4 bg-[#F8FAFC] flex flex-col divide-y divide-slate-200">
        <div className="p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">AI Data Analyst</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Natural-language questions compile into deterministic calculations before Gemini generates the narrative.
            </p>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Active Dataset Context</label>
            <select
              value={dataset.id}
              onChange={(e) => onSelectDataset(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.rows.length} rows)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Response Depth</label>
            <div className="grid grid-cols-3 gap-0.5 p-0.5 rounded-md bg-white border border-slate-200">
              {(['Quick Answer', 'Analysis', 'Deep Analysis'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setFormat(fmt)}
                  className={`px-2 py-1 text-[11px] rounded transition-colors cursor-pointer ${
                    format === fmt ? 'bg-slate-900 text-white font-medium' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200">
            <div className="text-[11px] font-medium text-slate-600 mb-1">Schema Fields</div>
            <div className="font-mono-tabular text-[11px] text-slate-500 leading-relaxed">
              {dataset.columns.map((c) => `${c.name} (${c.type})`).join(' · ')}
            </div>
          </div>
        </div>

        <div className="p-5 space-y-2 flex-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
            Suggested Queries
          </div>
          {STARTER_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => submitQuestion(prompt)}
              className="w-full text-left px-3 py-2 rounded-md border border-slate-200 bg-white text-xs text-slate-700 hover:border-emerald-600 hover:text-slate-900 transition-colors cursor-pointer"
            >
              {prompt}
            </button>
          ))}
        </div>
      </aside>

      {/* Open Notebook Conversation Stream */}
      <section className="lg:col-span-8 bg-white flex flex-col">
        <div className="flex-1 p-5 sm:p-6 space-y-6 overflow-y-auto max-h-[620px]">
          {safeMessages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-20">
              <Sparkles className="w-7 h-7 text-emerald-600 mb-3" />
              <h3 className="text-base font-semibold text-slate-900">Query {dataset.name}</h3>
              <p className="mt-1.5 max-w-md text-xs text-slate-500 leading-relaxed">
                Ask any analytical question below or select a starter prompt. Every response includes verified figures, tables, charts, and full provenance.
              </p>
            </div>
          ) : (
            safeMessages.map((msg, msgIdx) => (
              <div key={msg.id || `msg-${msgIdx}`} className={msg.role === 'user' ? 'flex justify-end' : ''}>
                {msg.role === 'user' ? (
                  <div className="max-w-xl rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-medium text-white">
                    {msg.content}
                  </div>
                ) : (
                  <div className="border-t border-slate-200 pt-4 space-y-4">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span>
                        AI Interpretation · {msg.format ?? 'Analysis'}
                        {msg.intent ? ` · ${msg.intent}` : ''}
                      </span>
                      {msg.provenance && (
                        <button
                          type="button"
                          onClick={() => onInspectProvenance(msg.provenance!)}
                          className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-medium shrink-0 cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" /> Trace
                        </button>
                      )}
                    </div>

                    {msg.aiWarning && (
                      <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                        <span>{msg.aiWarning}</span>
                      </div>
                    )}

                    <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-line">{msg.content}</p>

                    {msg.chartData && Array.isArray(msg.chartData.points) && msg.chartData.points.length > 0 && (
                      <div className="rounded-md border border-slate-200 bg-white p-4">
                        <DataraChart
                          type={msg.chartData.type}
                          data={msg.chartData.points}
                          height={200}
                          format="compact"
                        />
                      </div>
                    )}

                    {msg.tableData &&
                      Array.isArray(msg.tableData.columns) &&
                      Array.isArray(msg.tableData.rows) &&
                      msg.tableData.rows.length > 0 && (
                        <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-[#F8FAFC] text-slate-600 border-b border-slate-200">
                              <tr>
                                {msg.tableData.columns.map((col, colIdx) => (
                                  <th key={`${col}-${colIdx}`} className="px-3 py-2 font-medium">
                                    {col}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                              {msg.tableData.rows.map((row, rIdx) => (
                                <tr key={rIdx} className="hover:bg-slate-50/70">
                                  {Array.isArray(row) &&
                                    row.map((cell, cIdx) => (
                                      <td key={cIdx} className="px-3 py-1.5 font-mono-tabular text-slate-700">
                                        {typeof cell === 'number' ? cell.toLocaleString() : cell}
                                      </td>
                                    ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                    {Array.isArray(msg.followUpQuestions) && msg.followUpQuestions.length > 0 && (
                      <div className="pt-1 flex flex-wrap gap-1.5">
                        {msg.followUpQuestions
                          .filter((fq): fq is string => typeof fq === 'string' && fq.trim().length > 0)
                          .map((fq) => (
                            <button
                              key={fq}
                              type="button"
                              onClick={() => submitQuestion(fq)}
                              className="text-xs px-2.5 py-1 rounded-md border border-slate-200 bg-[#F8FAFC] text-slate-700 hover:border-emerald-600 hover:text-slate-900 text-left transition-colors cursor-pointer"
                            >
                              {fq}
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          )}

          {loading && (
            <div className="border-t border-slate-200 pt-4 text-xs text-slate-500">
              Executing deterministic calculation and verifying explanation…
            </div>
          )}

          {errorMsg && (
            <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(question);
          }}
          className="p-3.5 border-t border-slate-200 bg-[#F8FAFC] flex items-center gap-2.5"
        >
          <input
            type="text"
            placeholder={`Ask about ${dataset.name}…`}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" /> Analyze
          </button>
        </form>
      </section>
    </div>
  );
};
