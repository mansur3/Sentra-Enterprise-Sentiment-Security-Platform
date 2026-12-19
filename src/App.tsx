/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Activity,
  BarChart3,
  Database,
  FileCode2,
  LogIn,
  LogOut,
  Menu,
  ScrollText,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { OverviewView } from './components/OverviewView';
import { LiveAnalyzerView } from './components/LiveAnalyzerView';
import { DatasetsView } from './components/DatasetsView';
import { ModelsView } from './components/ModelsView';
import { SecurityRbacView } from './components/SecurityRbacView';
import { AuditView } from './components/AuditView';
import { BlueprintView } from './components/BlueprintView';
import {
  SEED_APPROVALS,
  SEED_AUDIT_LOGS,
  SEED_DATASETS,
  SEED_RECORDS,
  SEED_USERS,
} from './data/seedData';
import { DEFAULT_ROLES } from './lib/policyEngine';
import {
  appendAuditLogToFirestore,
  auth,
  signInWithGoogle,
  signOutUser,
  testConnection,
} from './lib/firebase';
import type {
  AnalysisResult,
  ApprovalRequestItem,
  AuditLogEntry,
  DatasetMetadata,
  FeedbackRecord,
  Permission,
  RoleDefinition,
  RoleId,
  UserSubject,
} from './types/platform';

type TabId =
  | 'overview'
  | 'analyzer'
  | 'datasets'
  | 'models'
  | 'security'
  | 'audit'
  | 'blueprint';

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof BarChart3 }> = [
  { id: 'overview', label: 'Overview', icon: BarChart3 },
  { id: 'analyzer', label: 'Live Analyzer', icon: Sparkles },
  { id: 'datasets', label: 'Datasets', icon: Database },
  { id: 'models', label: 'Models & Approvals', icon: Activity },
  { id: 'security', label: 'Access Control', icon: ShieldCheck },
  { id: 'audit', label: 'Audit Logs', icon: ScrollText },
  { id: 'blueprint', label: 'Python Blueprint', icon: FileCode2 },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Firebase Auth state
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  // Interactive Enterprise State
  const [users, setUsers] = useState<UserSubject[]>(SEED_USERS);
  const [activeUserId, setActiveUserId] = useState<string>(SEED_USERS[0].userId);
  const [roleCatalog, setRoleCatalog] = useState<RoleDefinition[]>(DEFAULT_ROLES);
  const [datasets, setDatasets] = useState<DatasetMetadata[]>(SEED_DATASETS);
  const [records, setRecords] = useState<FeedbackRecord[]>(SEED_RECORDS);
  const [approvals, setApprovals] = useState<ApprovalRequestItem[]>(SEED_APPROVALS);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(SEED_AUDIT_LOGS);

  const activeUser = users.find((u) => u.userId === activeUserId) ?? users[0];
  const currentNav = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];

  useEffect(() => {
    void testConnection();
    if (!auth) return;
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
    });
    return unsubscribe;
  }, []);

  const recordAudit = (entry: {
    action: string;
    resource: string;
    decision: 'ALLOW' | 'DENY';
    outcome: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
    reason: string;
  }) => {
    const newItem: AuditLogEntry = {
      id: `aud_${Date.now().toString(36)}`,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
      userId: activeUser.userId,
      userName: activeUser.name,
      orgId: activeUser.orgId,
      ip: '127.0.0.1',
      ...entry,
    };
    setAuditLogs((prev) => [newItem, ...prev].slice(0, 100));

    if (firebaseUser) {
      void appendAuditLogToFirestore({
        orgId: activeUser.orgId,
        action: entry.action,
        resource: entry.resource,
        decision: entry.decision,
        outcome: entry.outcome,
        reason: entry.reason,
      }).catch(() => {
        // Keep UI responsive if Firestore write is rejected by offline/rules
      });
    }
  };

  const handleRefreshServerAudit = async () => {
    try {
      const res = await fetch('/api/v1/security/audit');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.logs)) {
        setAuditLogs(data.logs);
      }
    } catch {
      // Ignore transient network errors
    }
  };

  const handleGoogleAuth = async () => {
    setAuthError(null);
    try {
      if (firebaseUser) {
        await signOutUser();
      } else {
        await signInWithGoogle();
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in could not complete.');
    }
  };

  const handleResultAdded = (result: AnalysisResult) => {
    const newRec: FeedbackRecord = {
      id: result.id,
      date: new Date().toISOString().slice(0, 10),
      datasetId: 'ds_live',
      datasetName: 'Live Analyzer Submissions',
      source: 'Live API',
      product: 'Live Submission',
      category: 'Live Analysis',
      orgId: activeUser.orgId,
      department: activeUser.department,
      region: activeUser.region === 'GLOBAL' ? 'US' : activeUser.region,
      classification: 'internal',
      text: result.maskedText,
      sentiment: result.sentiment,
      confidence: result.confidence,
      primaryEmotion: result.primaryEmotion,
      aspects: result.aspects,
      keywords: result.keyIndicators,
    };
    setRecords((prev) => [newRec, ...prev]);
  };

  const handleIngestDataset = (meta: DatasetMetadata, newRecords: FeedbackRecord[]) => {
    setDatasets((prev) => [meta, ...prev]);
    setRecords((prev) => [...newRecords, ...prev]);
  };

  const handleToggleRolePermission = (roleId: RoleId, permission: Permission) => {
    setRoleCatalog((prev) =>
      prev.map((role) => {
        if (role.id !== roleId) return role;
        const exists = role.directPermissions.includes(permission);
        return {
          ...role,
          directPermissions: exists
            ? role.directPermissions.filter((p) => p !== permission)
            : [...role.directPermissions, permission],
        };
      }),
    );
    recordAudit({
      action: 'role:manage',
      resource: `role/${roleId}/${permission}`,
      decision: 'ALLOW',
      outcome: 'SUCCESS',
      reason: `Updated direct permission "${permission}" on role "${roleId}".`,
    });
  };

  const handleAssignUserRole = (userId: string, roleId: RoleId) => {
    setUsers((prev) =>
      prev.map((u) => {
        if (u.userId !== userId) return u;
        if (u.roles.includes(roleId)) return u;
        return { ...u, roles: [...u.roles, roleId] };
      }),
    );
    recordAudit({
      action: 'user:assign_role',
      resource: `user/${userId}/role/${roleId}`,
      decision: 'ALLOW',
      outcome: 'SUCCESS',
      reason: `Assigned additional role "${roleId}" to user ${userId}.`,
    });
  };

  const handleDecideApproval = (id: string, decision: 'approved' | 'rejected') => {
    const now = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
    setApprovals((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              status: decision,
              approverId: activeUser.userId,
              approverName: activeUser.name,
              updatedAt: now,
            }
          : item,
      ),
    );
    recordAudit({
      action: 'approval:decide',
      resource: `approval/${id}`,
      decision: 'ALLOW',
      outcome: 'SUCCESS',
      reason: `Approval request ${id} ${decision} under four-eyes governance.`,
    });
  };

  const handleRequestApproval = (
    actionType: ApprovalRequestItem['actionType'],
    targetResource: string,
    justification: string,
  ) => {
    const now = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
    const item: ApprovalRequestItem = {
      id: `apr_${Date.now().toString(36)}`,
      requesterId: activeUser.userId,
      requesterName: activeUser.name,
      orgId: activeUser.orgId,
      actionType,
      targetResource,
      justification,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    setApprovals((prev) => [item, ...prev]);
    recordAudit({
      action: 'approval:request',
      resource: `approval/${item.id}`,
      decision: 'ALLOW',
      outcome: 'SUCCESS',
      reason: `Requested ${actionType} approval for ${targetResource}.`,
    });
  };

  const selectTab = (tab: TabId) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 bg-white">
        <div className="flex h-16 items-center px-6 border-b border-slate-200">
          <button
            type="button"
            onClick={() => selectTab('overview')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap"
          >
            Sentra Analytics
          </button>
        </div>

        <nav aria-label="Workspace navigation" className="flex-1 space-y-1 p-3 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 space-y-3">
          <div>
            <label htmlFor="role-perspective" className="block text-xs font-medium text-slate-500 mb-1">
              Active policy identity
            </label>
            <select
              id="role-perspective"
              value={activeUserId}
              onChange={(e) => setActiveUserId(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
            >
              {users.map((u) => (
                <option key={u.userId} value={u.userId}>
                  {u.name} · {u.roles[0]}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-[11px] text-slate-500">
              {activeUser.orgId} · {activeUser.clearanceLevel} · {activeUser.allowedRegions.join(', ')}
            </p>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation menu"
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-72 flex-col bg-white border-r border-slate-200 shadow-xl">
            <div className="flex h-16 items-center justify-between px-5 border-b border-slate-200">
              <span className="font-display text-lg font-bold text-slate-900">Sentra Analytics</span>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <nav aria-label="Mobile navigation" className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectTab(item.id)}
                    className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium ${
                      active ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-slate-200 p-4">
              <label htmlFor="mobile-role-perspective" className="block text-xs font-medium text-slate-500 mb-1">
                Active policy identity
              </label>
              <select
                id="mobile-role-perspective"
                value={activeUserId}
                onChange={(e) => setActiveUserId(e.target.value)}
                className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-900"
              >
                {users.map((u) => (
                  <option key={u.userId} value={u.userId}>
                    {u.name} · {u.roles[0]}
                  </option>
                ))}
              </select>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 backdrop-blur px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 whitespace-nowrap">Sentra</span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">/</span>
              <h1 className="truncate font-display text-base font-semibold text-slate-900">
                {currentNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleGoogleAuth}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              {firebaseUser ? (
                <>
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">{firebaseUser.email?.split('@')[0]}</span>
                  <span className="sm:hidden">Sign out</span>
                </>
              ) : (
                <>
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign in</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => selectTab('analyzer')}
              className="whitespace-nowrap shrink-0 rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors"
            >
              Analyze text
            </button>
          </div>
        </header>

        {authError && (
          <div className="mx-4 mt-4 sm:mx-6 lg:mx-8 rounded-md border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">
            {authError}
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activeTab === 'overview' && (
            <OverviewView
              records={records}
              activeUser={activeUser}
              roleCatalog={roleCatalog}
              onNavigateAnalyze={() => selectTab('analyzer')}
            />
          )}
          {activeTab === 'analyzer' && (
            <LiveAnalyzerView
              activeUser={activeUser}
              isSignedIn={Boolean(firebaseUser)}
              onResultAdded={handleResultAdded}
              onAuditEvent={recordAudit}
            />
          )}
          {activeTab === 'datasets' && (
            <DatasetsView
              datasets={datasets}
              activeUser={activeUser}
              roleCatalog={roleCatalog}
              onIngestDataset={handleIngestDataset}
              onAuditEvent={recordAudit}
            />
          )}
          {activeTab === 'models' && (
            <ModelsView
              records={records}
              activeUser={activeUser}
              roleCatalog={roleCatalog}
              approvals={approvals}
              onDecideApproval={handleDecideApproval}
              onRequestApproval={handleRequestApproval}
              onAuditEvent={recordAudit}
            />
          )}
          {activeTab === 'security' && (
            <SecurityRbacView
              users={users}
              activeUser={activeUser}
              roleCatalog={roleCatalog}
              onToggleRolePermission={handleToggleRolePermission}
              onAssignUserRole={handleAssignUserRole}
              onAuditEvent={recordAudit}
            />
          )}
          {activeTab === 'audit' && (
            <AuditView logs={auditLogs} onRefreshFromServer={handleRefreshServerAudit} />
          )}
          {activeTab === 'blueprint' && <BlueprintView />}
        </main>
      </div>
    </div>
  );
}
