import { useMemo, useState } from 'react';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import { AlertTriangle, RotateCcw, Search } from 'lucide-react';
import { detectNegativeAnomalies, extractTopKeywords } from '../lib/nlpPipeline';
import { maskPiiText } from '../lib/guardrails';
import { evaluateAccess } from '../lib/policyEngine';
import type {
  EmotionLabel,
  FeedbackRecord,
  RoleDefinition,
  SentimentLabel,
  UserSubject,
} from '../types/platform';
import { ALL_EMOTIONS } from '../types/platform';

interface OverviewViewProps {
  records: FeedbackRecord[];
  activeUser: UserSubject;
  roleCatalog: RoleDefinition[];
  onNavigateAnalyze: () => void;
}

export function OverviewView({
  records,
  activeUser,
  roleCatalog,
  onNavigateAnalyze,
}: OverviewViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sentimentFilter, setSentimentFilter] = useState<'ALL' | SentimentLabel>('ALL');
  const [emotionFilter, setEmotionFilter] = useState<'ALL' | EmotionLabel>('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [productFilter, setProductFilter] = useState('ALL');
  const [datasetFilter, setDatasetFilter] = useState('ALL');

  const accessibleRecords = useMemo(() => {
    return records.filter((rec) => {
      const decision = evaluateAccess(
        activeUser,
        'analytics:read',
        {
          resourceType: 'dataset',
          resourceId: rec.datasetId,
          orgId: rec.orgId,
          department: rec.department,
          region: rec.region,
          classification: rec.classification,
          containsPii: Boolean(rec.customerEmail),
        },
        roleCatalog,
      );
      return decision.allowed;
    });
  }, [records, activeUser, roleCatalog]);

  const canSeeUnmaskedPii = useMemo(() => {
    const decision = evaluateAccess(
      activeUser,
      'dataset:export:unmasked',
      {
        resourceType: 'dataset',
        resourceId: 'ds_support',
        orgId: activeUser.orgId,
        classification: 'restricted',
        containsPii: true,
      },
      roleCatalog,
    );
    return decision.allowed && !decision.maskPii;
  }, [activeUser, roleCatalog]);

  const categories = useMemo(
    () => Array.from(new Set(accessibleRecords.map((r) => r.category))),
    [accessibleRecords],
  );
  const products = useMemo(
    () => Array.from(new Set(accessibleRecords.map((r) => r.product))),
    [accessibleRecords],
  );
  const datasets = useMemo(
    () => Array.from(new Set(accessibleRecords.map((r) => r.datasetName))),
    [accessibleRecords],
  );

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accessibleRecords.filter((r) => {
      if (sentimentFilter !== 'ALL' && r.sentiment !== sentimentFilter) return false;
      if (emotionFilter !== 'ALL' && r.primaryEmotion !== emotionFilter) return false;
      if (categoryFilter !== 'ALL' && r.category !== categoryFilter) return false;
      if (productFilter !== 'ALL' && r.product !== productFilter) return false;
      if (datasetFilter !== 'ALL' && r.datasetName !== datasetFilter) return false;
      if (q && !`${r.text} ${r.product} ${r.source} ${r.primaryEmotion}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [
    accessibleRecords,
    sentimentFilter,
    emotionFilter,
    categoryFilter,
    productFilter,
    datasetFilter,
    searchQuery,
  ]);

  const stats = useMemo(() => {
    const total = filteredRecords.length;
    const pos = filteredRecords.filter((r) => r.sentiment === 'Positive').length;
    const neg = filteredRecords.filter((r) => r.sentiment === 'Negative').length;
    const neu = filteredRecords.filter((r) => r.sentiment === 'Neutral' || r.sentiment === 'Mixed').length;
    const pct = (n: number) => (total === 0 ? '0.0' : ((n / total) * 100).toFixed(1));
    return { total, pos, neg, neu, posPct: pct(pos), negPct: pct(neg), neuPct: pct(neu) };
  }, [filteredRecords]);

  const trendData = useMemo(() => {
    const byDate = new Map<string, { date: string; Positive: number; Negative: number; Neutral: number }>();
    for (const r of filteredRecords) {
      const entry = byDate.get(r.date) ?? { date: r.date.slice(5), Positive: 0, Negative: 0, Neutral: 0 };
      if (r.sentiment === 'Positive') entry.Positive += 1;
      else if (r.sentiment === 'Negative') entry.Negative += 1;
      else entry.Neutral += 1;
      byDate.set(r.date, entry);
    }
    return Array.from(byDate.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([, val]) => val);
  }, [filteredRecords]);

  const emotionData = useMemo(() => {
    const counts = new Map<EmotionLabel, number>();
    for (const r of filteredRecords) {
      counts.set(r.primaryEmotion, (counts.get(r.primaryEmotion) ?? 0) + 1);
    }
    return ALL_EMOTIONS.map((emotion) => ({
      emotion,
      count: counts.get(emotion) ?? 0,
    }))
      .filter((d) => d.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [filteredRecords]);

  const aspectData = useMemo(() => {
    const map = new Map<string, { aspect: string; Positive: number; Negative: number; Neutral: number }>();
    for (const r of filteredRecords) {
      for (const a of r.aspects) {
        const entry = map.get(a.aspect) ?? { aspect: a.aspect, Positive: 0, Negative: 0, Neutral: 0 };
        entry[a.sentiment] += 1;
        map.set(a.aspect, entry);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.Positive + b.Negative + b.Neutral - (a.Positive + a.Negative + a.Neutral))
      .slice(0, 7);
  }, [filteredRecords]);

  const positiveKeywords = useMemo(() => extractTopKeywords(filteredRecords, 'Positive', 6), [filteredRecords]);
  const negativeKeywords = useMemo(() => extractTopKeywords(filteredRecords, 'Negative', 6), [filteredRecords]);
  const anomalies = useMemo(() => detectNegativeAnomalies(filteredRecords), [filteredRecords]);

  const hiddenByPolicyCount = records.length - accessibleRecords.length;

  const resetFilters = () => {
    setSearchQuery('');
    setSentimentFilter('ALL');
    setEmotionFilter('ALL');
    setCategoryFilter('ALL');
    setProductFilter('ALL');
    setDatasetFilter('ALL');
  };

  return (
    <div className="space-y-6">
      {/* Scope Context Notice when ABAC restricts rows */}
      {hiddenByPolicyCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900">
          <span>
            ABAC policy filtered <strong className="tabular-nums">{hiddenByPolicyCount}</strong> restricted record(s) outside{' '}
            <strong>{activeUser.name}</strong>&apos;s tenant, region ({activeUser.allowedRegions.join(', ')}), or clearance ({activeUser.clearanceLevel}).
          </span>
          <span className="font-mono text-xs text-amber-800">
            PII Mode: {canSeeUnmaskedPii ? 'Unmasked (Restricted Clearance)' : 'Masked'}
          </span>
        </div>
      )}

      {/* Negative Spike Alert */}
      {anomalies.length > 0 && (
        <div className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-red-200 bg-red-50/60 px-4 py-3.5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-red-900">Negative sentiment anomaly detected</h2>
              <p className="mt-0.5 text-sm text-red-800">
                Spike on <strong className="font-mono tabular-nums">{anomalies[0].date}</strong>:{' '}
                <strong className="tabular-nums">{anomalies[0].negative}</strong> of{' '}
                <strong className="tabular-nums">{anomalies[0].total}</strong> records negative (
                <span className="font-mono tabular-nums">{(anomalies[0].negativeRate * 100).toFixed(0)}%</span>, z-score{' '}
                <span className="font-mono tabular-nums">{anomalies[0].zScore}</span>). Review outages and battery complaints.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSentimentFilter('Negative')}
            className="whitespace-nowrap shrink-0 rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-50 transition-colors"
          >
            Inspect negative feedback
          </button>
        </div>
      )}

      {/* KPI Row */}
      <section aria-label="Sentiment key metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Records Analyzed</p>
          <p className="mt-2 font-mono text-3xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {stats.total}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Authorized scope · {datasets.length} dataset{datasets.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Positive Sentiment</p>
          <p className="mt-2 font-mono text-3xl font-semibold tracking-tight text-emerald-700 tabular-nums">
            {stats.posPct}%
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">{stats.pos} positive records</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Negative Sentiment</p>
          <p className="mt-2 font-mono text-3xl font-semibold tracking-tight text-red-700 tabular-nums">
            {stats.negPct}%
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">{stats.neg} negative records</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Neutral / Mixed</p>
          <p className="mt-2 font-mono text-3xl font-semibold tracking-tight text-amber-700 tabular-nums">
            {stats.neuPct}%
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">{stats.neu} neutral or mixed</p>
        </div>
      </section>

      {/* Filter Toolbar */}
      <section aria-label="Dashboard filters" className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-[minmax(180px,1.5fr)_repeat(5,minmax(0,1fr))_auto] xl:items-end">
          <div className="sm:col-span-2 md:col-span-4 xl:col-span-1">
            <label htmlFor="overview-search" className="block text-xs font-medium text-slate-600 mb-1">
              Search feedback
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
              <input
                id="overview-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search text, product, or emotion"
                className="w-full rounded-md border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="filter-sentiment" className="block text-xs font-medium text-slate-600 mb-1">
              Sentiment
            </label>
            <select
              id="filter-sentiment"
              value={sentimentFilter}
              onChange={(e) => setSentimentFilter(e.target.value as 'ALL' | SentimentLabel)}
              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
            >
              <option value="ALL">All sentiments</option>
              <option value="Positive">Positive</option>
              <option value="Negative">Negative</option>
              <option value="Neutral">Neutral</option>
              <option value="Mixed">Mixed</option>
            </select>
          </div>

          <div>
            <label htmlFor="filter-emotion" className="block text-xs font-medium text-slate-600 mb-1">
              Emotion
            </label>
            <select
              id="filter-emotion"
              value={emotionFilter}
              onChange={(e) => setEmotionFilter(e.target.value as 'ALL' | EmotionLabel)}
              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
            >
              <option value="ALL">All emotions</option>
              {ALL_EMOTIONS.map((em) => (
                <option key={em} value={em}>
                  {em}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-category" className="block text-xs font-medium text-slate-600 mb-1">
              Category
            </label>
            <select
              id="filter-category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
            >
              <option value="ALL">All categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-product" className="block text-xs font-medium text-slate-600 mb-1">
              Product
            </label>
            <select
              id="filter-product"
              value={productFilter}
              onChange={(e) => setProductFilter(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
            >
              <option value="ALL">All products</option>
              {products.map((prod) => (
                <option key={prod} value={prod}>
                  {prod}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-dataset" className="block text-xs font-medium text-slate-600 mb-1">
              Dataset
            </label>
            <select
              id="filter-dataset"
              value={datasetFilter}
              onChange={(e) => setDatasetFilter(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
            >
              <option value="ALL">All datasets</option>
              {datasets.map((ds) => (
                <option key={ds} value={ds}>
                  {ds}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex h-[34px] items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset
          </button>
        </div>
      </section>

      {/* Primary Charts Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Sentiment trend over time</h2>
              <p className="text-xs text-slate-500">Daily counts across authorized feedback channels</p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span>Positive (Green)</span>
              <span>Neutral (Amber)</span>
              <span>Negative (Red)</span>
            </div>
          </div>
          <div className="h-64 w-full">
            {trendData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-slate-500">
                No trend data matches your current filters.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderColor: '#cbd5e1',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Area type="monotone" dataKey="Positive" stackId="1" stroke="#16a34a" fill="#bbf7d0" strokeWidth={2} />
                  <Area type="monotone" dataKey="Neutral" stackId="1" stroke="#d97706" fill="#fde68a" strokeWidth={2} />
                  <Area type="monotone" dataKey="Negative" stackId="1" stroke="#dc2626" fill="#fecaca" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-slate-900">Emotion distribution</h2>
          <p className="mb-4 text-xs text-slate-500">Primary detected emotional signal</p>
          <div className="h-64 w-full">
            {emotionData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-slate-500">
                No emotions recorded for filter scope.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={emotionData} layout="vertical" margin={{ top: 0, right: 16, left: 24, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} domain={[0, 'dataMax + 1']} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="emotion" tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} width={84} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderColor: '#cbd5e1',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" radius={[0, 4, 4, 0]}>
                    {emotionData.map((entry) => {
                      const neg = ['Angry', 'Frustrated', 'Disappointed', 'Fearful', 'Sad', 'Sarcastic'].includes(entry.emotion);
                      const neu = entry.emotion === 'Confused';
                      return (
                        <Cell
                          key={entry.emotion}
                          fill={neg ? '#dc2626' : neu ? '#d97706' : '#16a34a'}
                        />
                      );
                    })}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Aspect-Based Sentiment + Top Keywords */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-slate-900">Aspect-based sentiment</h2>
          <p className="mb-4 text-xs text-slate-500">Mentions broken down by product or service attribute</p>
          <div className="h-60 w-full">
            {aspectData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-slate-500">
                No aspect data available.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={aspectData} margin={{ top: 4, right: 8, left: -16, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="aspect" tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip />
                  <Bar dataKey="Positive" stackId="a" fill="#16a34a" />
                  <Bar dataKey="Neutral" stackId="a" fill="#d97706" />
                  <Bar dataKey="Negative" stackId="a" fill="#dc2626" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-slate-900">Top TF-IDF sentiment keywords</h2>
          <p className="mb-4 text-xs text-slate-500">Computed live from lemmatized active records</p>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <div>
              <h3 className="mb-2 text-xs font-semibold text-emerald-700">Positive drivers</h3>
              <ul className="divide-y divide-slate-100">
                {positiveKeywords.length === 0 && (
                  <li className="py-2 text-xs text-slate-400">No positive keywords</li>
                )}
                {positiveKeywords.map((kw) => (
                  <li key={kw.term} className="flex items-center justify-between py-2 text-sm">
                    <span className="font-medium text-slate-800">{kw.term}</span>
                    <span className="font-mono text-xs text-slate-500 tabular-nums">
                      {kw.count} · {kw.tfidfScore.toFixed(1)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-2 text-xs font-semibold text-red-700">Negative drivers</h3>
              <ul className="divide-y divide-slate-100">
                {negativeKeywords.length === 0 && (
                  <li className="py-2 text-xs text-slate-400">No negative keywords</li>
                )}
                {negativeKeywords.map((kw) => (
                  <li key={kw.term} className="flex items-center justify-between py-2 text-sm">
                    <span className="font-medium text-slate-800">{kw.term}</span>
                    <span className="font-mono text-xs text-slate-500 tabular-nums">
                      {kw.count} · {kw.tfidfScore.toFixed(1)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>

      {/* Customer Feedback Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Customer feedback explorer</h2>
            <p className="text-xs text-slate-500 tabular-nums">
              Showing {filteredRecords.length} of {accessibleRecords.length} authorized records · Column PII masking {canSeeUnmaskedPii ? 'off (restricted access)' : 'active'}
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateAnalyze}
            className="whitespace-nowrap shrink-0 rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors"
          >
            Analyze new text
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Product & Source</th>
                <th className="px-4 py-3">Feedback excerpt</th>
                <th className="px-4 py-3">Contact (PII)</th>
                <th className="px-4 py-3">Sentiment</th>
                <th className="px-4 py-3">Emotion</th>
                <th className="px-4 py-3 text-right">Confidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">
                    No feedback records match the selected filters or access policy.
                  </td>
                </tr>
              ) : (
                filteredRecords.slice(0, 20).map((rec) => {
                  const displayText = canSeeUnmaskedPii ? rec.text : maskPiiText(rec.text).maskedText;
                  const displayEmail = rec.customerEmail
                    ? canSeeUnmaskedPii
                      ? rec.customerEmail
                      : '[REDACTED_EMAIL]'
                    : '—';
                  const sentimentColor =
                    rec.sentiment === 'Positive'
                      ? 'text-emerald-700'
                      : rec.sentiment === 'Negative'
                        ? 'text-red-700'
                        : 'text-amber-700';

                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-500 tabular-nums">
                        {rec.date}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="font-medium text-slate-900">{rec.product}</div>
                        <div className="text-xs text-slate-500">
                          {rec.source} · {rec.classification}
                        </div>
                      </td>
                      <td className="max-w-md px-4 py-3 text-slate-700">
                        <p className="line-clamp-2">{displayText}</p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-500">
                        {displayEmail}
                      </td>
                      <td className={`whitespace-nowrap px-4 py-3 text-xs font-semibold ${sentimentColor}`}>
                        {rec.sentiment}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-700">
                        {rec.primaryEmotion}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {(rec.confidence * 100).toFixed(1)}%
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
