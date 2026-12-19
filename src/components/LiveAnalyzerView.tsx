import { useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import { AlertCircle, CheckCircle2, Loader2, ShieldAlert, ShieldCheck, Sparkles } from 'lucide-react';
import { SAMPLE_ANALYZER_PRESETS } from '../data/seedData';
import type { AnalysisResult, UserSubject } from '../types/platform';
import { savePredictionToFirestore } from '../lib/firebase';

interface LiveAnalyzerViewProps {
  activeUser: UserSubject;
  isSignedIn: boolean;
  onResultAdded: (result: AnalysisResult) => void;
  onAuditEvent: (entry: {
    action: string;
    resource: string;
    decision: 'ALLOW' | 'DENY';
    outcome: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
    reason: string;
  }) => void;
}

export function LiveAnalyzerView({
  activeUser,
  isSignedIn,
  onResultAdded,
  onAuditEvent,
}: LiveAnalyzerViewProps) {
  const [mode, setMode] = useState<'single' | 'batch'>('single');
  const [inputText, setInputText] = useState(SAMPLE_ANALYZER_PRESETS[0].text);
  const [batchText, setBatchText] = useState(
    [
      'The phone camera is excellent, but the battery backup is terrible.',
      'Customer support solved my billing issue in 5 minutes—very satisfied!',
      'Not sure if SSO is included in my plan, documentation is confusing.',
    ].join('\n'),
  );
  const [maskPii, setMaskPii] = useState(true);
  const [blockInjection, setBlockInjection] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [batchResults, setBatchResults] = useState<Array<{ text: string; status: number; data: any }>>([]);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const runSingleAnalysis = async () => {
    setError(null);
    setSavedNotice(null);
    if (inputText.trim().length < 2) {
      setError('Enter at least 2 characters of feedback text to analyze.');
      return;
    }
    setLoading(true);
    try {
      const response = await fetch('/api/v1/sentiment/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: inputText,
          actorUserId: activeUser.userId,
          maskPii,
          blockInjection,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setResult(null);
        setError(data.error || `Request denied (${response.status}).`);
        onAuditEvent({
          action: 'sentiment:analyze',
          resource: response.status === 400 ? 'guardrail/input_scan' : 'prediction/live_inference',
          decision: 'DENY',
          outcome: 'BLOCKED',
          reason: data.error || `HTTP ${response.status}`,
        });
        return;
      }

      const typed = data as AnalysisResult;
      setResult(typed);
      onResultAdded(typed);
      onAuditEvent({
        action: 'sentiment:analyze',
        resource: `prediction/${typed.id}`,
        decision: 'ALLOW',
        outcome: 'SUCCESS',
        reason: `Analyzed (${typed.sentiment}, ${typed.primaryEmotion}) with ${typed.guardrails.piiCount} PII field(s) masked.`,
      });

      if (isSignedIn) {
        try {
          await savePredictionToFirestore({
            orgId: activeUser.orgId,
            datasetId: 'ds_live',
            textMasked: typed.maskedText,
            sentiment: typed.sentiment,
            confidence: typed.confidence,
            primaryEmotion: typed.primaryEmotion,
            modelVersion: typed.modelUsed,
            injectionBlocked: typed.guardrails.injectionDetected,
            piiMaskedCount: typed.guardrails.piiCount,
          });
          setSavedNotice('Saved masked prediction to Firestore.');
        } catch {
          setSavedNotice('Analyzed successfully (Firestore save skipped due to rule or network state).');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error calling sentiment API.');
    } finally {
      setLoading(false);
    }
  };

  const runBatchAnalysis = async () => {
    setError(null);
    setBatchResults([]);
    const lines = batchText
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length >= 2)
      .slice(0, 10);
    if (lines.length === 0) {
      setError('Enter at least 1 line of feedback text (max 10 lines per batch).');
      return;
    }
    setLoading(true);
    try {
      const response = await fetch('/api/v1/sentiment/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          texts: lines,
          actorUserId: activeUser.userId,
          maskPii,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || `Batch request failed (${response.status}).`);
        return;
      }
      setBatchResults(data.results || []);
      onAuditEvent({
        action: 'sentiment:batch',
        resource: `batch/${lines.length}_items`,
        decision: 'ALLOW',
        outcome: 'SUCCESS',
        reason: `Executed batch analysis for ${lines.length} records.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error during batch analysis.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Input Workspace */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Live sentiment, emotion &amp; aspect analyzer</h2>
            <p className="text-xs text-slate-500">
              Server-side Gemini inference protected by RBAC authorization, prompt injection defense, and PII masking.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setMode('single')}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === 'single' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Single text
            </button>
            <button
              type="button"
              onClick={() => setMode('batch')}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === 'batch' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Batch queue (up to 10)
            </button>
          </div>
        </div>

        {mode === 'single' ? (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500">Samples:</span>
              {SAMPLE_ANALYZER_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setInputText(preset.text);
                    setError(null);
                  }}
                  className="whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <label htmlFor="live-text-input" className="sr-only">
              Customer feedback text to analyze
            </label>
            <textarea
              id="live-text-input"
              rows={4}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Paste a customer review, social media comment, support ticket, or email..."
              className="w-full rounded-md border border-slate-200 bg-slate-50 p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
            />
          </>
        ) : (
          <>
            <label htmlFor="batch-text-input" className="block text-xs font-medium text-slate-600 mb-1.5">
              One feedback record per line (max 10 per run)
            </label>
            <textarea
              id="batch-text-input"
              rows={5}
              value={batchText}
              onChange={(e) => setBatchText(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
            />
          </>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-5 text-xs text-slate-700">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={maskPii}
                onChange={(e) => setMaskPii(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-slate-900"
              />
              Mask PII before inference
            </label>
            {mode === 'single' && (
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={blockInjection}
                  onChange={(e) => setBlockInjection(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-slate-900"
                />
                Block prompt injections
              </label>
            )}
            <span className="text-slate-500">
              Acting as: <strong className="text-slate-800">{activeUser.name}</strong> ({activeUser.roles.join(', ')})
            </span>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={mode === 'single' ? runSingleAnalysis : runBatchAnalysis}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 transition-colors"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
            {loading ? 'Analyzing...' : mode === 'single' ? 'Analyze text' : 'Run batch'}
          </button>
        </div>

        {error && (
          <div role="alert" className="mt-4 flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {savedNotice && (
          <div className="mt-4 flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
            <span>{savedNotice}</span>
          </div>
        )}
      </section>

      {/* Single Analysis Result */}
      {mode === 'single' && result && (
        <div className="space-y-6">
          {/* Core Verdict Row */}
          <section className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Overall sentiment</p>
              <p
                className={`mt-2 text-2xl font-semibold ${
                  result.sentiment === 'Positive'
                    ? 'text-emerald-700'
                    : result.sentiment === 'Negative'
                      ? 'text-red-700'
                      : 'text-amber-700'
                }`}
              >
                {result.sentiment}
              </p>
              <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
                Confidence: {(result.confidence * 100).toFixed(1)}%
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Primary emotion</p>
              <p className="mt-2 text-2xl font-semibold text-slate-900">{result.primaryEmotion}</p>
              <p className="mt-1 text-xs text-slate-500">10-class emotion scoring</p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Guardrail risk score</p>
              <p
                className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${
                  result.guardrails.riskScore >= 40 ? 'text-red-700' : result.guardrails.riskScore > 0 ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {result.guardrails.riskScore}/100
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {result.guardrails.piiCount} PII field(s) masked
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Inference latency</p>
              <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {result.latencyMs} ms
              </p>
              <p className="mt-1 text-xs text-slate-500">{result.modelUsed}</p>
            </div>
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Emotion Distribution Chart */}
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="text-base font-semibold text-slate-900">10-emotion probability scores</h3>
              <p className="mb-4 text-xs text-slate-500">{result.summary}</p>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={result.emotions} layout="vertical" margin={{ top: 0, right: 20, left: 24, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                    <XAxis type="number" domain={[0, 1]} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis type="category" dataKey="emotion" tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} width={86} />
                    <Tooltip formatter={(val) => `${(Number(val) * 100).toFixed(1)}%`} />
                    <Bar dataKey="score" radius={[0, 4, 4, 0]}>
                      {result.emotions.map((em) => (
                        <Cell key={em.emotion} fill={em.emotion === result.primaryEmotion ? '#2563eb' : '#94a3b8'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Aspect-Based Sentiment + Guardrail Summary */}
            <div className="space-y-6">
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <h3 className="mb-3 text-base font-semibold text-slate-900">Aspect-based sentiment</h3>
                {result.aspects.length === 0 ? (
                  <p className="text-sm text-slate-500">No distinct product or service aspects identified.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {result.aspects.map((asp, idx) => (
                      <li key={`${asp.aspect}-${idx}`} className="flex items-start justify-between gap-4 py-2.5 text-sm">
                        <div>
                          <span className="font-medium text-slate-900">{asp.aspect}</span>
                          <p className="text-xs text-slate-500">&ldquo;{asp.evidence}&rdquo;</p>
                        </div>
                        <span
                          className={`whitespace-nowrap font-mono text-xs font-semibold tabular-nums ${
                            asp.sentiment === 'Positive'
                              ? 'text-emerald-700'
                              : asp.sentiment === 'Negative'
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }`}
                        >
                          {asp.sentiment} · {(asp.confidence * 100).toFixed(0)}%
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-600">
                  <strong className="text-slate-800">Key indicators:</strong> {result.keyIndicators.join(' · ') || 'None'}
                </div>
                <div className="mt-1 text-xs text-slate-600">
                  <strong className="text-slate-800">Topics:</strong> {result.topics.join(' · ') || 'General'}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <div className="mb-2 flex items-center gap-2">
                  {result.guardrails.safe ? (
                    <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 text-red-600" aria-hidden="true" />
                  )}
                  <h3 className="text-base font-semibold text-slate-900">Guardrail &amp; PII redaction trace</h3>
                </div>
                <p className="rounded-md bg-slate-50 p-3 font-mono text-xs text-slate-700">
                  {result.maskedText}
                </p>
                {result.guardrails.findings.length > 0 && (
                  <ul className="mt-3 divide-y divide-slate-100 text-xs">
                    {result.guardrails.findings.map((f, i) => (
                      <li key={i} className="flex items-center justify-between py-1.5">
                        <span className="text-slate-700">
                          {f.label} <span className="text-slate-400">({f.excerpt})</span>
                        </span>
                        <span className="font-mono font-semibold text-amber-700">{f.action}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>

          {/* NLP Preprocessing Trace */}
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="mb-3 text-base font-semibold text-slate-900">NLP preprocessing pipeline trace</h3>
            <div className="grid grid-cols-2 gap-4 text-xs sm:grid-cols-3 lg:grid-cols-6">
              <div>
                <p className="text-slate-500">Language</p>
                <p className="mt-1 font-mono font-medium text-slate-900">{result.preprocessing.detectedLanguage}</p>
              </div>
              <div>
                <p className="text-slate-500">HTML stripped</p>
                <p className="mt-1 font-mono font-medium text-slate-900 tabular-nums">{result.preprocessing.htmlTagsRemoved}</p>
              </div>
              <div>
                <p className="text-slate-500">URLs removed</p>
                <p className="mt-1 font-mono font-medium text-slate-900 tabular-nums">{result.preprocessing.urlsRemoved}</p>
              </div>
              <div>
                <p className="text-slate-500">Contractions</p>
                <p className="mt-1 font-mono font-medium text-slate-900 tabular-nums">{result.preprocessing.contractionsExpanded}</p>
              </div>
              <div>
                <p className="text-slate-500">Stopwords dropped</p>
                <p className="mt-1 font-mono font-medium text-slate-900 tabular-nums">{result.preprocessing.stopwordsRemoved}</p>
              </div>
              <div>
                <p className="text-slate-500">Negations kept</p>
                <p className="mt-1 font-mono font-medium text-slate-900">
                  {result.preprocessing.negationsPreserved.join(', ') || 'None'}
                </p>
              </div>
            </div>
            <div className="mt-4 border-t border-slate-100 pt-3">
              <p className="text-xs text-slate-500 mb-1">Lemmatized tokens ({result.preprocessing.lemmatizedTokens.length})</p>
              <p className="font-mono text-xs text-slate-800 break-words">
                {result.preprocessing.lemmatizedTokens.join(' · ')}
              </p>
            </div>
          </section>
        </div>
      )}

      {/* Batch Results Table */}
      {mode === 'batch' && batchResults.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
          <div className="border-b border-slate-200 px-5 py-4">
            <h3 className="text-base font-semibold text-slate-900">Batch inference results ({batchResults.length})</h3>
          </div>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="px-4 py-3">Text</th>
                <th className="px-4 py-3">Sentiment</th>
                <th className="px-4 py-3">Emotion</th>
                <th className="px-4 py-3">Confidence</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {batchResults.map((row, idx) => (
                <tr key={idx}>
                  <td className="max-w-md px-4 py-3 text-slate-700">{row.data?.maskedText || row.text}</td>
                  <td className="px-4 py-3 font-semibold text-slate-900">
                    {row.status === 200 ? row.data.sentiment : 'Blocked'}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {row.status === 200 ? row.data.primaryEmotion : '—'}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums">
                    {row.status === 200 ? `${(row.data.confidence * 100).toFixed(1)}%` : '—'}
                  </td>
                  <td className={`px-4 py-3 text-xs font-medium ${row.status === 200 ? 'text-emerald-700' : 'text-red-700'}`}>
                    {row.status === 200 ? 'OK' : row.data?.error || `HTTP ${row.status}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
