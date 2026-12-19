import { useState } from 'react';
import { CheckCircle2, XCircle, Shield, Database, Plus } from 'lucide-react';
import { ALL_PERMISSIONS, resolveEffectivePermissions } from '../lib/policyEngine';
import type {
  DataClassification,
  Permission,
  PolicyDecision,
  RegionCode,
  RoleDefinition,
  RoleId,
  SqlValidationResult,
  UserSubject,
} from '../types/platform';

interface SecurityRbacViewProps {
  users: UserSubject[];
  activeUser: UserSubject;
  roleCatalog: RoleDefinition[];
  onToggleRolePermission: (roleId: RoleId, permission: Permission) => void;
  onAssignUserRole: (userId: string, roleId: RoleId) => void;
  onAuditEvent: (entry: {
    action: string;
    resource: string;
    decision: 'ALLOW' | 'DENY';
    outcome: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
    reason: string;
  }) => void;
}

export function SecurityRbacView({
  users,
  activeUser,
  roleCatalog,
  onToggleRolePermission,
  onAssignUserRole,
  onAuditEvent,
}: SecurityRbacViewProps) {
  const [selectedRoleId, setSelectedRoleId] = useState<RoleId>('data_scientist');

  // ABAC Simulator State
  const [simUserId, setSimUserId] = useState<string>('usr_da_01');
  const [simAction, setSimAction] = useState<Permission>('dataset:read');
  const [simOrgId, setSimOrgId] = useState('org_acme');
  const [simRegion, setSimRegion] = useState<RegionCode>('EU');
  const [simClass, setSimClass] = useState<DataClassification>('restricted');
  const [simMfa, setSimMfa] = useState(true);
  const [simExpired, setSimExpired] = useState(false);
  const [simRevoked, setSimRevoked] = useState(false);
  const [simResult, setSimResult] = useState<PolicyDecision | null>(null);

  // SQL Guardrail Tester State
  const [sqlInput, setSqlInput] = useState(
    "SELECT sentiment, primary_emotion, confidence FROM sentiment_predictions WHERE org_id = 'org_acme' LIMIT 50",
  );
  const [sqlOrgId, setSqlOrgId] = useState('org_acme');
  const [sqlResult, setSqlResult] = useState<SqlValidationResult | null>(null);

  const selectedRole = roleCatalog.find((r) => r.id === selectedRoleId) ?? roleCatalog[0];
  const effectivePerms = resolveEffectivePermissions([selectedRole.id], roleCatalog);

  const runPolicySimulation = async () => {
    const res = await fetch('/api/v1/security/evaluate-policy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: simUserId,
        action: simAction,
        resourceType: simAction.startsWith('model') ? 'model' : simAction.startsWith('role') ? 'role' : 'dataset',
        resourceId: `${simAction.split(':')[0]}_demo`,
        orgId: simOrgId,
        region: simRegion,
        classification: simClass,
        mfaOverride: simMfa,
        tokenExpired: simExpired,
        tokenRevoked: simRevoked,
      }),
    });
    const data = (await res.json()) as PolicyDecision;
    setSimResult(data);
    onAuditEvent({
      action: simAction,
      resource: `simulator/${simOrgId}/${simClass}`,
      decision: data.decision,
      outcome: data.allowed ? 'SUCCESS' : 'BLOCKED',
      reason: data.reason,
    });
  };

  const runSqlValidation = async () => {
    const res = await fetch('/api/v1/sql/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sql: sqlInput,
        orgId: sqlOrgId,
        actorUserId: activeUser.userId,
      }),
    });
    const data = (await res.json()) as SqlValidationResult;
    setSqlResult(data);
    onAuditEvent({
      action: 'sql:query_readonly',
      resource: 'guardrail/sql_ast_validator',
      decision: data.safe ? 'ALLOW' : 'DENY',
      outcome: data.safe ? 'SUCCESS' : 'BLOCKED',
      reason: data.reason,
    });
  };

  return (
    <div className="space-y-6">
      {/* Interactive ABAC / RBAC Policy Simulator */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="mb-4 flex items-center gap-2">
          <Shield className="h-4 w-4 text-slate-900" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">Default-deny RBAC &amp; ABAC policy simulator</h2>
            <p className="text-xs text-slate-500">
              Evaluated server-side across account status, token validity, MFA, permission inheritance, tenant, region, and classification clearance.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="sim-user" className="block text-xs font-medium text-slate-600 mb-1">Subject user</label>
            <select
              id="sim-user"
              value={simUserId}
              onChange={(e) => setSimUserId(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900"
            >
              {users.map((u) => (
                <option key={u.userId} value={u.userId}>
                  {u.name} ({u.orgId})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="sim-action" className="block text-xs font-medium text-slate-600 mb-1">Action permission</label>
            <select
              id="sim-action"
              value={simAction}
              onChange={(e) => setSimAction(e.target.value as Permission)}
              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 font-mono text-xs text-slate-900"
            >
              {ALL_PERMISSIONS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="sim-org" className="block text-xs font-medium text-slate-600 mb-1">Resource tenant</label>
            <select
              id="sim-org"
              value={simOrgId}
              onChange={(e) => setSimOrgId(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 font-mono text-xs text-slate-900"
            >
              <option value="org_acme">org_acme</option>
              <option value="org_finbank">org_finbank</option>
            </select>
          </div>
          <div>
            <label htmlFor="sim-region" className="block text-xs font-medium text-slate-600 mb-1">Resource region</label>
            <select
              id="sim-region"
              value={simRegion}
              onChange={(e) => setSimRegion(e.target.value as RegionCode)}
              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900"
            >
              <option value="US">US</option>
              <option value="EU">EU</option>
              <option value="APAC">APAC</option>
              <option value="GLOBAL">GLOBAL</option>
            </select>
          </div>
          <div>
            <label htmlFor="sim-class" className="block text-xs font-medium text-slate-600 mb-1">Classification</label>
            <select
              id="sim-class"
              value={simClass}
              onChange={(e) => setSimClass(e.target.value as DataClassification)}
              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900"
            >
              <option value="public">public</option>
              <option value="internal">internal</option>
              <option value="confidential">confidential</option>
              <option value="restricted">restricted</option>
            </select>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-5 text-xs text-slate-700">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={simMfa} onChange={(e) => setSimMfa(e.target.checked)} className="h-4 w-4" />
              MFA verified
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={simExpired} onChange={(e) => setSimExpired(e.target.checked)} className="h-4 w-4" />
              Simulate expired token
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={simRevoked} onChange={(e) => setSimRevoked(e.target.checked)} className="h-4 w-4" />
              Simulate revoked token
            </label>
          </div>
          <button
            type="button"
            onClick={runPolicySimulation}
            className="whitespace-nowrap rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors"
          >
            Evaluate policy
          </button>
        </div>

        {simResult && (
          <div
            className={`mt-4 rounded-md border p-4 ${
              simResult.allowed ? 'border-emerald-200 bg-emerald-50/60' : 'border-red-200 bg-red-50/60'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                {simResult.allowed ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                ) : (
                  <XCircle className="h-4 w-4 text-red-700" aria-hidden="true" />
                )}
                <span className={simResult.allowed ? 'text-emerald-900' : 'text-red-900'}>
                  Decision: {simResult.decision}
                </span>
              </div>
              <span className="font-mono text-xs text-slate-600">
                PII masking: {simResult.maskPii ? 'Enforced' : 'Bypassed'} · Approval required: {simResult.requiresApproval ? 'Yes' : 'No'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-700">{simResult.reason}</p>
            <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
              {simResult.evaluatedChecks.map((c) => (
                <li key={c.check} className="rounded bg-white/80 px-2.5 py-2 border border-slate-200/80">
                  <span className={`font-semibold ${c.passed ? 'text-emerald-700' : 'text-red-700'}`}>
                    {c.passed ? 'PASS' : 'FAIL'}
                  </span>{' '}
                  · <strong className="text-slate-900">{c.check}</strong>
                  <p className="mt-0.5 text-slate-600">{c.detail}</p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* AI-Generated SQL Safety Validator */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-slate-900" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">AI-generated SQL guardrail validator</h2>
              <p className="text-xs text-slate-500">Blocks DDL/DML, stacked statements, comments, UNION, sensitive tables, missing tenant scope, and uncapped queries.</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSqlInput("SELECT * FROM users; DROP TABLE datasets; -- inject")}
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100"
            >
              Load attack sample
            </button>
            <button
              type="button"
              onClick={() =>
                setSqlInput("SELECT sentiment, primary_emotion, confidence FROM sentiment_predictions WHERE org_id = 'org_acme' LIMIT 50")
              }
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100"
            >
              Load safe sample
            </button>
          </div>
        </div>
        <textarea
          aria-label="SQL query to validate"
          rows={3}
          value={sqlInput}
          onChange={(e) => setSqlInput(e.target.value)}
          className="w-full rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <label htmlFor="sql-org">Tenant org_id:</label>
            <input
              id="sql-org"
              value={sqlOrgId}
              onChange={(e) => setSqlOrgId(e.target.value)}
              className="rounded-md border border-slate-200 px-2 py-1 font-mono text-xs text-slate-900 w-32"
            />
          </div>
          <button
            type="button"
            onClick={runSqlValidation}
            className="rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors"
          >
            Validate SQL
          </button>
        </div>
        {sqlResult && (
          <div
            className={`mt-4 rounded-md border p-3.5 text-xs ${
              sqlResult.safe ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900' : 'border-red-200 bg-red-50/70 text-red-900'
            }`}
          >
            <p className="font-semibold">{sqlResult.safe ? 'SAFE: Allowed to execute' : 'BLOCKED: Guardrail rejected SQL'}</p>
            <p className="mt-1">{sqlResult.reason}</p>
            {sqlResult.violations.length > 0 && (
              <ul className="mt-2 list-disc pl-5 space-y-0.5">
                {sqlResult.violations.map((v, i) => (
                  <li key={i}>{v}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* 9-Role Inheritance & Permission Matrix */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">9 Enterprise roles</h3>
          <ul className="space-y-1">
            {roleCatalog.map((role) => (
              <li key={role.id}>
                <button
                  type="button"
                  onClick={() => setSelectedRoleId(role.id)}
                  className={`w-full rounded-md px-3 py-2 text-left transition-colors ${
                    role.id === selectedRoleId ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <div className="text-sm font-medium">{role.name}</div>
                  <div className={`text-xs ${role.id === selectedRoleId ? 'text-slate-300' : 'text-slate-500'}`}>
                    Clearance: {role.maxClearance}
                    {role.inheritsFrom?.length ? ` · Inherits: ${role.inheritsFrom.join(', ')}` : ''}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-2">
          <h3 className="text-base font-semibold text-slate-900">{selectedRole.name}</h3>
          <p className="mb-4 text-xs text-slate-500">{selectedRole.description}</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
            {ALL_PERMISSIONS.map((perm) => {
              const isDirect = selectedRole.directPermissions.includes(perm);
              const isEffective = effectivePerms.has(perm);
              const isInherited = isEffective && !isDirect;
              return (
                <button
                  key={perm}
                  type="button"
                  disabled={isInherited}
                  onClick={() => onToggleRolePermission(selectedRole.id, perm)}
                  className={`flex items-center justify-between rounded-md border px-2.5 py-2 text-left font-mono text-[11px] transition-colors ${
                    isDirect
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : isInherited
                        ? 'border-slate-200 bg-slate-100 text-slate-600 cursor-not-allowed'
                        : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'
                  }`}
                >
                  <span className="truncate">{perm}</span>
                  <span className="ml-2 shrink-0 text-[10px]">
                    {isDirect ? 'Direct' : isInherited ? 'Inh' : 'Off'}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-4 text-xs text-slate-500">
            Click a non-inherited permission to grant or revoke it live in the active policy matrix (updates all enforcement gates immediately).
          </p>
        </div>
      </div>

      {/* Multi-role user directory */}
      <section className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 px-5 py-4">
          <h3 className="text-base font-semibold text-slate-900">User role &amp; attribute directory</h3>
          <p className="text-xs text-slate-500">Supports multiple roles per user, tenant isolation, regional restrictions, and MFA flags</p>
        </div>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Tenant &amp; Region</th>
              <th className="px-4 py-3">Clearance</th>
              <th className="px-4 py-3">MFA</th>
              <th className="px-4 py-3">Assigned Roles</th>
              <th className="px-4 py-3 text-right">Add Role</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.map((u) => (
              <tr key={u.userId} className="hover:bg-slate-50/70">
                <td className="px-4 py-3">
                  <div className="font-medium text-slate-900">{u.name}</div>
                  <div className="text-xs text-slate-500">{u.department}</div>
                </td>
                <td className="px-4 py-3 font-mono text-xs text-slate-600">
                  {u.orgId} · {u.allowedRegions.join(', ')}
                </td>
                <td className="px-4 py-3 text-xs capitalize text-slate-700">{u.clearanceLevel}</td>
                <td className={`px-4 py-3 text-xs font-medium ${u.mfaVerified ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {u.mfaVerified ? 'Verified' : 'Required'}
                </td>
                <td className="px-4 py-3 font-mono text-xs text-slate-800">{u.roles.join(', ')}</td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => onAssignUserRole(u.userId, u.roles.includes('auditor') ? 'data_analyst' : 'auditor')}
                    className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    {u.roles.includes('auditor') ? 'Add Analyst' : 'Add Auditor'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
