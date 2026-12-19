import { useState } from 'react';
import { Check, Copy, Download, FileCode } from 'lucide-react';
import { PYTHON_BLUEPRINTS } from '../data/pythonBlueprints';

export function BlueprintView() {
  const [selectedPath, setSelectedPath] = useState(PYTHON_BLUEPRINTS[0].path);
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [copied, setCopied] = useState(false);

  const categories = ['ALL', ...Array.from(new Set(PYTHON_BLUEPRINTS.map((f) => f.category)))];
  const visibleFiles = PYTHON_BLUEPRINTS.filter(
    (f) => categoryFilter === 'ALL' || f.category === categoryFilter,
  );
  const activeFile =
    visibleFiles.find((f) => f.path === selectedPath) ?? visibleFiles[0] ?? PYTHON_BLUEPRINTS[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.path.split('/').pop() || 'module.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white px-5 py-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Production Python, PostgreSQL RLS &amp; FastAPI blueprint</h2>
          <p className="text-xs text-slate-500">
            Downloadable reference implementation covering RBAC/ABAC, AI guardrails, RLS policies, MLflow training, Pytest security tests, and Docker.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                categoryFilter === cat ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {cat === 'ALL' ? 'All files' : cat}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <ul className="space-y-1">
            {visibleFiles.map((file) => (
              <li key={file.path}>
                <button
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
                  className={`flex w-full items-start gap-2.5 rounded-md px-3 py-2.5 text-left transition-colors ${
                    file.path === activeFile.path ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <FileCode className="mt-0.5 h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="truncate font-mono text-xs font-medium">{file.path}</div>
                    <div className={`text-[11px] ${file.path === activeFile.path ? 'text-slate-300' : 'text-slate-500'}`}>
                      {file.category}
                    </div>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate font-mono text-xs font-semibold text-slate-900">{activeFile.path}</p>
              <p className="text-xs text-slate-500">{activeFile.description}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 transition-colors"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Download
              </button>
            </div>
          </div>
          <pre className="max-h-[540px] overflow-auto bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
            <code>{activeFile.content}</code>
          </pre>
        </div>
      </div>
    </div>
  );
}
