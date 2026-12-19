import { useState } from 'react';
import { UploadCloud, AlertCircle, CheckCircle2, AlertTriangle } from 'lucide-react';
import {
  buildDatasetMetadataFromUpload,
  scoreBaselineSentiment,
  validateAndDeduplicateRows,
  type ValidationReport,
} from '../lib/nlpPipeline';
import { evaluateAccess } from '../lib/policyEngine';
import type {
  DataClassification,
  DatasetMetadata,
  FeedbackRecord,
  RegionCode,
  RoleDefinition,
  UserSubject,
} from '../types/platform';

interface DatasetsViewProps {
  datasets: DatasetMetadata[];
  activeUser: UserSubject;
  roleCatalog: RoleDefinition[];
  onIngestDataset: (dataset: DatasetMetadata, newRecords: FeedbackRecord[]) => void;
  onAuditEvent: (entry: {
    action: string;
    resource: string;
    decision: 'ALLOW' | 'DENY';
    outcome: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
    reason: string;
  }) => void;
}

const SAMPLE_CSV = `text,sentiment,source,product,category,date,email
"Fast checkout and accurate delivery tracking! Loved the packaging.",Positive,Shopify,NovaPhone X5,E-Commerce,2026-12-18,buyer1@example.com
"Fast checkout and accurate delivery tracking! Loved the packaging.",Positive,Shopify,NovaPhone X5,E-Commerce,2026-12-18,buyer1@example.com
"App crashed twice when downloading my invoice PDF.",Negative,Zendesk,CloudSync Pro,Banking,2026-12-18,ops@bank.test
"   ",Neutral,Survey,General,Feedback,2026-12-18,
"Standard interface, works as advertised with no surprises.",Neutral,Survey,CloudSync Pro,SaaS,2026-12-19,`;

function parseSimpleCsv(raw: string): Array<Record<string, unknown>> {
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const parseLine = (line: string) => {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        result.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    result.push(current.trim());
    return result;
  };
  const headers = parseLine(lines[0]).map((h) => h.toLowerCase());
  return lines.slice(1).map((line) => {
    const cols = parseLine(line);
    const obj: Record<string, unknown> = {};
    headers.forEach((h, i) => {
      obj[h] = cols[i] ?? '';
    });
    return obj;
  });
}

export function DatasetsView({
  datasets,
  activeUser,
  roleCatalog,
  onIngestDataset,
  onAuditEvent,
}: DatasetsViewProps) {
  const [dsName, setDsName] = useState('Q4 Support Feedback Batch');
  const [category, setCategory] = useState('Support');
  const [classification, setClassification] = useState<DataClassification>('internal');
  const [region, setRegion] = useState<RegionCode>(activeUser.region === 'GLOBAL' ? 'US' : activeUser.region);
  const [rawInput, setRawInput] = useState(SAMPLE_CSV);
  const [report, setReport] = useState<ValidationReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleFileChange = (file: File | null) => {
    if (!file) return;
    setError(null);
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!ext || !['csv', 'json', 'txt'].includes(ext)) {
      setError('Unsupported file format. Upload .csv, .json, or .txt files only.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('File exceeds 2 MB browser ingestion limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setRawInput(String(reader.result || ''));
      setDsName(file.name.replace(/\.[^.]+$/, ''));
    };
    reader.readAsText(file);
  };

  const runValidationAndIngest = () => {
    setError(null);
    setNotice(null);

    const decision = evaluateAccess(
      activeUser,
      'dataset:upload',
      {
        resourceType: 'dataset',
        resourceId: 'new_upload',
        orgId: activeUser.orgId,
        department: activeUser.department,
        region,
        classification,
      },
      roleCatalog,
    );

    if (!decision.allowed) {
      setError(decision.reason);
      onAuditEvent({
        action: 'dataset:upload',
        resource: `dataset/${dsName}`,
        decision: 'DENY',
        outcome: 'BLOCKED',
        reason: decision.reason,
      });
      return;
    }

    let rows: Array<Record<string, unknown>> = [];
    const trimmed = rawInput.trim();
    try {
      if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
        const parsed = JSON.parse(trimmed);
        rows = Array.isArray(parsed) ? parsed : [parsed];
      } else {
        rows = parseSimpleCsv(trimmed);
      }
    } catch {
      setError('Could not parse input as valid JSON or CSV.');
      return;
    }

    if (rows.length === 0) {
      setError('No rows detected. Include a CSV header row or a JSON array of objects with a "text" field.');
      return;
    }

    const validation = validateAndDeduplicateRows(rows);
    setReport(validation);

    if (validation.validRows.length === 0) {
      setError('All rows were filtered out as blank or invalid.');
      return;
    }

    const meta = buildDatasetMetadataFromUpload(
      dsName.trim() || 'Uploaded Dataset',
      category.trim() || 'Feedback',
      classification,
      activeUser.department,
      region,
      activeUser.orgId,
      activeUser.userId,
      validation,
    );

    const records: FeedbackRecord[] = validation.validRows.map((row, idx) => {
      const scored = scoreBaselineSentiment(row.text);
      const sentiment = row.groundTruth ?? scored.sentiment;
      return {
        id: `${meta.id}_r${idx}`,
        date: row.date,
        datasetId: meta.id,
        datasetName: meta.name,
        source: row.source,
        product: row.product,
        category: row.category,
        orgId: activeUser.orgId,
        department: activeUser.department,
        region,
        classification,
        customerEmail: row.customerEmail,
        text: row.text,
        sentiment,
        groundTruth: row.groundTruth,
        confidence: scored.confidence,
        primaryEmotion: sentiment === 'Positive' ? 'Satisfied' : sentiment === 'Negative' ? 'Frustrated' : 'Confused',
        aspects: [],
        keywords: scored.indicators,
      };
    });

    onIngestDataset(meta, records);
    setNotice(
      `Ingested ${records.length} clean records (${validation.duplicatesRemoved} duplicate(s) and ${validation.invalidRemoved} invalid row(s) removed).`,
    );
    onAuditEvent({
      action: 'dataset:upload',
      resource: `dataset/${meta.id}`,
      decision: 'ALLOW',
      outcome: 'SUCCESS',
      reason: `Validated & ingested ${records.length} records (${classification}, ${region}).`,
    });
  };

  return (
    <div className="space-y-6">
      {/* Ingestion Form */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Dataset ingestion &amp; validation</h2>
            <p className="text-xs text-slate-500">
              Validates schemas, strips blanks, removes duplicates, checks class imbalance, and enforces tenant classification.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer transition-colors">
            <UploadCloud className="h-4 w-4" aria-hidden="true" />
            Load CSV / JSON file
            <input
              type="file"
              accept=".csv,.json,.txt"
              className="sr-only"
              onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
            />
          </label>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-4">
          <div>
            <label htmlFor="ds-name" className="block text-xs font-medium text-slate-600 mb-1">
              Dataset name
            </label>
            <input
              id="ds-name"
              type="text"
              value={dsName}
              onChange={(e) => setDsName(e.target.value)}
              className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="ds-category" className="block text-xs font-medium text-slate-600 mb-1">
              Category
            </label>
            <input
              id="ds-category"
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="ds-class" className="block text-xs font-medium text-slate-600 mb-1">
              Data classification
            </label>
            <select
              id="ds-class"
              value={classification}
              onChange={(e) => setClassification(e.target.value as DataClassification)}
              className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
            >
              <option value="public">Public</option>
              <option value="internal">Internal</option>
              <option value="confidential">Confidential</option>
              <option value="restricted">Restricted</option>
            </select>
          </div>
          <div>
            <label htmlFor="ds-region" className="block text-xs font-medium text-slate-600 mb-1">
              Data residency region
            </label>
            <select
              id="ds-region"
              value={region}
              onChange={(e) => setRegion(e.target.value as RegionCode)}
              className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
            >
              <option value="US">US</option>
              <option value="EU">EU</option>
              <option value="APAC">APAC</option>
              <option value="GLOBAL">GLOBAL</option>
            </select>
          </div>
        </div>

        <label htmlFor="ds-raw-input" className="block text-xs font-medium text-slate-600 mb-1">
          CSV or JSON payload
        </label>
        <textarea
          id="ds-raw-input"
          rows={6}
          value={rawInput}
          onChange={(e) => setRawInput(e.target.value)}
          className="w-full rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
        />

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500">
            Requires <span className="font-mono">dataset:upload</span> permission and clearance matching classification.
          </p>
          <button
            type="button"
            onClick={runValidationAndIngest}
            className="whitespace-nowrap shrink-0 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 transition-colors"
          >
            Validate &amp; ingest dataset
          </button>
        </div>

        {error && (
          <div role="alert" className="mt-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="mt-4 flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        {report && (
          <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-5 text-xs">
            <div>
              <p className="text-slate-500">Valid rows</p>
              <p className="mt-1 font-mono text-lg font-semibold text-emerald-700 tabular-nums">{report.validRows.length}</p>
            </div>
            <div>
              <p className="text-slate-500">Duplicates removed</p>
              <p className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">{report.duplicatesRemoved}</p>
            </div>
            <div>
              <p className="text-slate-500">Invalid / blank</p>
              <p className="mt-1 font-mono text-lg font-semibold text-red-700 tabular-nums">{report.invalidRemoved}</p>
            </div>
            <div>
              <p className="text-slate-500">Missing optional</p>
              <p className="mt-1 font-mono text-lg font-semibold text-amber-700 tabular-nums">{report.missingValues}</p>
            </div>
            <div>
              <p className="text-slate-500">Class balance</p>
              <p className="mt-1 font-mono text-xs font-medium text-slate-800 tabular-nums">
                +{report.classBalance.positive} / ~{report.classBalance.neutral} / -{report.classBalance.negative}
              </p>
              {report.imbalanceWarning && (
                <p className="mt-1 inline-flex items-center gap-1 text-amber-700">
                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                  Imbalance warning
                </p>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Active Datasets Inventory */}
      <section className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">Registered datasets ({datasets.length})</h2>
          <p className="text-xs text-slate-500">Tenant-scoped dataset inventory with validation metrics</p>
        </div>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
              <th className="px-4 py-3">Dataset</th>
              <th className="px-4 py-3">Classification</th>
              <th className="px-4 py-3">Region</th>
              <th className="px-4 py-3 text-right">Records</th>
              <th className="px-4 py-3 text-right">Dupes Removed</th>
              <th className="px-4 py-3 text-right">Invalid</th>
              <th className="px-4 py-3">Created</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {datasets.map((ds) => (
              <tr key={ds.id} className="hover:bg-slate-50/80 transition-colors">
                <td className="px-4 py-3">
                  <div className="font-medium text-slate-900">{ds.name}</div>
                  <div className="text-xs text-slate-500">
                    {ds.source} · {ds.category}
                  </div>
                </td>
                <td className="px-4 py-3 text-xs font-medium text-slate-700 capitalize">
                  {ds.classification}
                </td>
                <td className="px-4 py-3 font-mono text-xs text-slate-600">{ds.region}</td>
                <td className="px-4 py-3 text-right font-mono text-xs text-slate-900 tabular-nums">{ds.recordCount}</td>
                <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">{ds.duplicatesRemoved}</td>
                <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">{ds.invalidRemoved}</td>
                <td className="px-4 py-3 font-mono text-xs text-slate-500 tabular-nums">{ds.createdAt}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
