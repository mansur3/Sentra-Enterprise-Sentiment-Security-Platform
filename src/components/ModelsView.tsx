import { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { AlertCircle, CheckCircle2, Play } from 'lucide-react';
import { FEATURE_EXTRACTION_COMPARISON, REFERENCE_MODEL_BENCHMARKS } from '../data/seedData';
import { evaluateBaselineOnRecords } from '../lib/nlpPipeline';
import { evaluateAccess } from '../lib/policyEngine';
import type {
  ApprovalRequestItem,
  FeedbackRecord,
  ModelBenchmark,
  RoleDefinition,
  UserSubject,
} from '../types/platform';

interface ModelsViewProps {
  records: FeedbackRecord[];
  activeUser: UserSubject;
  roleCatalog: RoleDefinition[];
  approvals: ApprovalRequestItem[];
  onDecideApproval: (id: string, decision: 'approved' | 'rejected') => void;
  onRequestApproval: (actionType: ApprovalRequestItem['actionType'], targetResource: string, justification: string) => void;
  onAuditEvent: (entry: {
    action: string;
    resource: string;
    decision: 'ALLOW' | 'DENY';
    outcome: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
    reason: string;
  }) => void;
}

type OptimizationMetric = 'macroF1' | 'weightedF1' | 'prAuc' | 'accuracy' | 'latencyMs';

export function ModelsView({
  records,
  activeUser,
  roleCatalog,
  approvals,
  onDecideApproval,
  onRequestApproval,
  onAuditEvent,
}: ModelsViewProps) {
  const [optMetric, setOptMetric] = useState<OptimizationMetric>('macroF1');
  const [selectedModelId, setSelectedModelId] = useState<string>(REFERENCE_MODEL_BENCHMARKS[0].id);
  const [liveEval, setLiveEval] = useState<ReturnType<typeof evaluateBaselineOnRecords> | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newTarget, setNewTarget] = useState('RoBERTa-large v2.4.0 -> Production (100%)');
  const [newJustification, setNewJustification] = useState('Rollout validated on holdout dataset with zero drift spikes.');

  const sortedModels = useMemo(() => {
    const list = [...REFERENCE_MODEL_BENCHMARKS];
    list.sort((a, b) => (optMetric === 'latencyMs' ? a.latencyMs - b.latencyMs : b[optMetric] - a[optMetric]));
    return list;
  }, [optMetric]);

  const bestModel: ModelBenchmark = sortedModels[0];
  const selectedModel: ModelBenchmark =
    REFERENCE_MODEL_BENCHMARKS.find((m) => m.id === selectedModelId) ?? bestModel;

  const runLiveBaseline = () => {
    const result = evaluateBaselineOnRecords(records);
    setLiveEval(result);
    setNotice(
      `Executed live lexicon + negation-scope baseline on ${result.evaluatedCount} labeled records (${(result.accuracy * 100).toFixed(1)}% accuracy, ${(result.macroF1 * 100).toFixed(1)}% Macro F1).`,
    );
    onAuditEvent({
      action: 'model:evaluate',
      resource: 'model/baseline_lexicon_live',
      decision: 'ALLOW',
      outcome: 'SUCCESS',
      reason: `Measured live baseline over ${result.evaluatedCount} records.`,
    });
  };

  const handleApprovalAction = (item: ApprovalRequestItem, decision: 'approved' | 'rejected') => {
    setError(null);
    setNotice(null);
    const access = evaluateAccess(
      activeUser,
      'approval:decide',
      {
        resourceType: 'model',
        resourceId: item.id,
        orgId: item.orgId,
        classification: 'restricted',
      },
      roleCatalog,
    );
    if (!access.allowed) {
      setError(access.reason);
      onAuditEvent({
        action: 'approval:decide',
        resource: `approval/${item.id}`,
        decision: 'DENY',
        outcome: 'BLOCKED',
        reason: access.reason,
      });
      return;
    }
    if (item.requesterId === activeUser.userId) {
      const msg = 'Four-eyes separation of duties: requester cannot approve or reject their own request.';
      setError(msg);
      onAuditEvent({
        action: 'approval:decide',
        resource: `approval/${item.id}`,
        decision: 'DENY',
        outcome: 'BLOCKED',
        reason: msg,
      });
      return;
    }
    onDecideApproval(item.id, decision);
    setNotice(`Request ${item.id} marked as ${decision} by ${activeUser.name}.`);
  };

  const submitDeployRequest = () => {
    setError(null);
    setNotice(null);
    const access = evaluateAccess(
      activeUser,
      'model:deploy:prod',
      { resourceType: 'model', resourceId: 'prod_gate', orgId: activeUser.orgId },
      roleCatalog,
    );
    if (!access.allowed) {
      setError(access.reason);
      onAuditEvent({
        action: 'model:deploy:prod',
        resource: `model/${newTarget}`,
        decision: 'DENY',
        outcome: 'BLOCKED',
        reason: access.reason,
      });
      return;
    }
    if (newJustification.trim().length < 8) {
      setError('Provide a justification of at least 8 characters.');
      return;
    }
    onRequestApproval('model_deploy_prod', newTarget.trim(), newJustification.trim());
    setNotice('Created pending production deployment approval request (requires second approver).');
  };

  const labels = ['Positive', 'Neutral', 'Negative'];

  return (
    <div className="space-y-6">
      {/* Honesty / Evaluation Distinction Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white px-5 py-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Model benchmarks &amp; live evaluation</h2>
          <p className="text-xs text-slate-500">
            Table metrics below are <strong>documented reference benchmarks</strong> reproducible via the included Python MLflow training scripts.
            Click &ldquo;Run live baseline&rdquo; to execute genuine measured evaluation in-app.
          </p>
        </div>
        <button
          type="button"
          onClick={runLiveBaseline}
          className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors"
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          Run live baseline
        </button>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Live Measured Evaluation Result */}
      {liveEval && (
        <section className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-emerald-950">
              Live measured evaluation · Lexicon + negation baseline ({liveEval.evaluatedCount} labeled records)
            </h3>
            <span className="font-mono text-xs text-emerald-800 tabular-nums">
              {liveEval.latencyMsPerRecord} ms / record
            </span>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-5 text-sm">
            <div>
              <p className="text-xs text-emerald-800">Accuracy</p>
              <p className="font-mono text-xl font-semibold text-emerald-950 tabular-nums">{(liveEval.accuracy * 100).toFixed(1)}%</p>
            </div>
            <div>
              <p className="text-xs text-emerald-800">Precision</p>
              <p className="font-mono text-xl font-semibold text-emerald-950 tabular-nums">{(liveEval.precision * 100).toFixed(1)}%</p>
            </div>
            <div>
              <p className="text-xs text-emerald-800">Recall</p>
              <p className="font-mono text-xl font-semibold text-emerald-950 tabular-nums">{(liveEval.recall * 100).toFixed(1)}%</p>
            </div>
            <div>
              <p className="text-xs text-emerald-800">Macro F1</p>
              <p className="font-mono text-xl font-semibold text-emerald-950 tabular-nums">{(liveEval.macroF1 * 100).toFixed(1)}%</p>
            </div>
            <div>
              <p className="text-xs text-emerald-800">Weighted F1</p>
              <p className="font-mono text-xl font-semibold text-emerald-950 tabular-nums">{(liveEval.weightedF1 * 100).toFixed(1)}%</p>
            </div>
          </div>
        </section>
      )}

      {/* Best Model Auto-Selection + Optimization Selector */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Selected winner by metric</h3>
              <p className="text-xs text-slate-500">
                Top candidate: <strong className="text-slate-900">{bestModel.name}</strong> ({bestModel.framework})
              </p>
            </div>
            <select
              aria-label="Optimization metric"
              value={optMetric}
              onChange={(e) => setOptMetric(e.target.value as OptimizationMetric)}
              className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none"
            >
              <option value="macroF1">Optimize: Macro F1</option>
              <option value="weightedF1">Optimize: Weighted F1</option>
              <option value="prAuc">Optimize: PR-AUC</option>
              <option value="accuracy">Optimize: Accuracy</option>
              <option value="latencyMs">Optimize: Lowest Latency</option>
            </select>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={FEATURE_EXTRACTION_COMPARISON} margin={{ top: 8, right: 16, left: -16, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="method" tick={{ fontSize: 10, fill: '#475569' }} angle={-18} textAnchor="end" interval={0} axisLine={false} tickLine={false} />
                <YAxis domain={[0.7, 0.95]} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip formatter={(val) => `${(Number(val) * 100).toFixed(1)}%`} />
                <Bar dataKey="macroF1" name="Macro F1 (Ref)" fill="#2563eb" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Confusion Matrix for selected model */}
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h3 className="text-base font-semibold text-slate-900">Confusion matrix (ref)</h3>
          <p className="mb-3 text-xs text-slate-500 truncate">{selectedModel.name}</p>
          <div className="grid grid-cols-4 gap-1.5 text-center text-xs">
            <div />
            {labels.map((l) => (
              <div key={l} className="font-medium text-slate-500 py-1">
                {l.slice(0, 3)}
              </div>
            ))}
            {selectedModel.confusionMatrix.map((row, ri) => (
              <>
                <div key={`lbl-${ri}`} className="flex items-center justify-end pr-2 font-medium text-slate-500">
                  {labels[ri].slice(0, 3)}
                </div>
                {row.map((val, ci) => {
                  const isDiag = ri === ci;
                  return (
                    <div
                      key={`${ri}-${ci}`}
                      className={`rounded-md py-3 font-mono font-semibold tabular-nums ${
                        isDiag ? 'bg-blue-600 text-white' : val > 30 ? 'bg-red-100 text-red-900' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {val}
                    </div>
                  );
                })}
              </>
            ))}
          </div>
          <p className="mt-4 text-xs leading-relaxed text-slate-600">{selectedModel.rationale}</p>
        </div>
      </div>

      {/* 12-Model Reference Comparison Table */}
      <section className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 px-5 py-4">
          <h3 className="text-base font-semibold text-slate-900">12-model comparison matrix (reference benchmarks)</h3>
          <p className="text-xs text-slate-500">Click any row to inspect its confusion matrix and selection rationale</p>
        </div>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
              <th className="px-4 py-3">Model</th>
              <th className="px-4 py-3">Family &amp; Features</th>
              <th className="px-4 py-3 text-right">Accuracy</th>
              <th className="px-4 py-3 text-right">Macro F1</th>
              <th className="px-4 py-3 text-right">Weighted F1</th>
              <th className="px-4 py-3 text-right">PR-AUC</th>
              <th className="px-4 py-3 text-right">Latency</th>
              <th className="px-4 py-3">Stage</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sortedModels.map((m) => (
              <tr
                key={m.id}
                onClick={() => setSelectedModelId(m.id)}
                className={`cursor-pointer transition-colors ${
                  m.id === selectedModelId ? 'bg-blue-50/60' : 'hover:bg-slate-50/80'
                }`}
              >
                <td className="whitespace-nowrap px-4 py-3">
                  <div className="font-medium text-slate-900">{m.name}</div>
                  <div className="font-mono text-xs text-slate-500">{m.version} · {m.paramsLabel}</div>
                </td>
                <td className="px-4 py-3 text-xs text-slate-600">
                  <div>{m.family}</div>
                  <div className="text-slate-400">{m.featureExtractor}</div>
                </td>
                <td className="px-4 py-3 text-right font-mono text-xs text-slate-800 tabular-nums">{(m.accuracy * 100).toFixed(1)}%</td>
                <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">{(m.macroF1 * 100).toFixed(1)}%</td>
                <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">{(m.weightedF1 * 100).toFixed(1)}%</td>
                <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">{m.prAuc.toFixed(3)}</td>
                <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">{m.latencyMs.toFixed(1)} ms</td>
                <td className="px-4 py-3 text-xs font-medium text-slate-700">{m.stage}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Two-Person Model Governance Approval Queue */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <h3 className="text-base font-semibold text-slate-900">Production deployment &amp; rollback approvals</h3>
        <p className="mb-4 text-xs text-slate-500">
          Four-eyes governance: production deploys, deletions, rollbacks, and role grants require MFA plus independent approval.
        </p>

        <div className="mb-5 grid grid-cols-1 gap-3 md:grid-cols-3">
          <input
            type="text"
            aria-label="Target deployment resource"
            value={newTarget}
            onChange={(e) => setNewTarget(e.target.value)}
            className="rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
          />
          <input
            type="text"
            aria-label="Deployment justification"
            value={newJustification}
            onChange={(e) => setNewJustification(e.target.value)}
            className="rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={submitDeployRequest}
            className="whitespace-nowrap rounded-md border border-slate-900 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50 transition-colors"
          >
            Request prod deploy
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Target &amp; Justification</th>
                <th className="px-4 py-2.5">Requester</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {approvals.map((item) => (
                <tr key={item.id}>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-700">{item.actionType}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{item.targetResource}</div>
                    <div className="text-xs text-slate-500">{item.justification}</div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">{item.requesterName}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs font-semibold capitalize">
                    <span
                      className={
                        item.status === 'approved'
                          ? 'text-emerald-700'
                          : item.status === 'rejected'
                            ? 'text-red-700'
                            : 'text-amber-700'
                      }
                    >
                      {item.status}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {item.status === 'pending' ? (
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleApprovalAction(item, 'approved')}
                          className="rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-800 transition-colors"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApprovalAction(item, 'rejected')}
                          className="rounded-md border border-red-300 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 transition-colors"
                        >
                          Reject
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">
                        {item.approverName ? `By ${item.approverName}` : 'Finalized'}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
