import type {
  DataClassification,
  Permission,
  PolicyDecision,
  ResourceContext,
  RoleDefinition,
  RoleId,
  UserSubject,
} from '../types/platform';

const CLEARANCE_RANK: Record<DataClassification, number> = {
  public: 0,
  internal: 1,
  confidential: 2,
  restricted: 3,
};

export const APPROVAL_REQUIRED_PERMISSIONS = new Set<Permission>([
  'model:deploy:prod',
  'model:delete',
  'model:rollback',
  'role:manage',
  'user:assign_role',
]);

export const DEFAULT_ROLES: RoleDefinition[] = [
  {
    id: 'viewer',
    name: 'Viewer',
    description: 'Read-only access to public and internal aggregated sentiment dashboards.',
    directPermissions: ['analytics:read', 'model:read'],
    maxClearance: 'internal',
    isSystem: true,
  },
  {
    id: 'data_analyst',
    name: 'Data Analyst',
    description: 'Inspects masked datasets, runs trend queries, and exports anonymized reports.',
    inheritsFrom: ['viewer'],
    directPermissions: ['dataset:read', 'analytics:trends', 'dataset:export', 'sql:query_readonly'],
    maxClearance: 'confidential',
    isSystem: true,
  },
  {
    id: 'business_analyst',
    name: 'Business Analyst',
    description: 'Runs interactive sentiment analysis and accesses executive summaries.',
    inheritsFrom: ['viewer'],
    directPermissions: ['sentiment:analyze', 'analytics:trends', 'dataset:read', 'tool:execute_analysis'],
    maxClearance: 'internal',
    isSystem: true,
  },
  {
    id: 'data_scientist',
    name: 'Data Scientist',
    description: 'Uploads datasets, trains and evaluates ML/DL models, and executes batch NLP.',
    inheritsFrom: ['data_analyst'],
    directPermissions: [
      'dataset:upload',
      'sentiment:analyze',
      'sentiment:batch',
      'model:train',
      'model:evaluate',
      'model:register',
      'tool:execute_analysis',
      'approval:request',
    ],
    maxClearance: 'confidential',
    isSystem: true,
  },
  {
    id: 'ml_engineer',
    name: 'ML Engineer',
    description: 'Promotes models to staging, requests production deploys and rollbacks, manages pipelines.',
    inheritsFrom: ['data_scientist'],
    directPermissions: ['model:deploy:staging', 'model:deploy:prod', 'model:rollback', 'model:delete'],
    maxClearance: 'confidential',
    isSystem: true,
  },
  {
    id: 'auditor',
    name: 'Auditor',
    description: 'Independent read-only access to immutable audit trails, roles, and model cards.',
    directPermissions: ['audit:read', 'role:read', 'model:read', 'analytics:read'],
    maxClearance: 'restricted',
    isSystem: true,
  },
  {
    id: 'api_service_account',
    name: 'API Service Account',
    description: 'Least-privilege machine identity scoped to automated sentiment inference endpoints.',
    directPermissions: ['sentiment:analyze', 'sentiment:batch', 'model:read'],
    maxClearance: 'internal',
    isSystem: true,
  },
  {
    id: 'org_admin',
    name: 'Organization Admin',
    description: 'Manages roles, dataset lifecycle, unmasked exports, and approval decisions within one tenant.',
    inheritsFrom: ['business_analyst', 'data_analyst'],
    directPermissions: [
      'dataset:upload',
      'dataset:delete',
      'dataset:export:unmasked',
      'role:read',
      'role:manage',
      'user:assign_role',
      'audit:read',
      'guardrail:configure',
      'tool:execute_export',
      'approval:request',
      'approval:decide',
    ],
    maxClearance: 'restricted',
    isSystem: true,
  },
  {
    id: 'super_admin',
    name: 'Super Admin',
    description: 'Global platform administrator with cross-tenant oversight and emergency governance.',
    inheritsFrom: ['org_admin', 'ml_engineer', 'auditor'],
    directPermissions: ['dataset:export:unmasked', 'model:deploy:prod', 'model:delete', 'model:rollback'],
    maxClearance: 'restricted',
    isSystem: true,
  },
];

export const ALL_PERMISSIONS: Permission[] = [
  'dataset:read',
  'dataset:upload',
  'dataset:delete',
  'dataset:export',
  'dataset:export:unmasked',
  'sentiment:analyze',
  'sentiment:batch',
  'analytics:read',
  'analytics:trends',
  'model:read',
  'model:train',
  'model:evaluate',
  'model:register',
  'model:deploy:staging',
  'model:deploy:prod',
  'model:rollback',
  'model:delete',
  'role:read',
  'role:manage',
  'user:assign_role',
  'audit:read',
  'guardrail:configure',
  'sql:query_readonly',
  'tool:execute_analysis',
  'tool:execute_export',
  'approval:request',
  'approval:decide',
];

export function resolveEffectivePermissions(
  roleIds: RoleId[],
  roleCatalog: RoleDefinition[] = DEFAULT_ROLES,
): Set<Permission> {
  const catalogMap = new Map(roleCatalog.map((r) => [r.id, r]));
  const visited = new Set<RoleId>();
  const permissions = new Set<Permission>();

  const visit = (id: RoleId) => {
    if (visited.has(id)) return;
    visited.add(id);
    const def = catalogMap.get(id);
    if (!def) return;
    def.directPermissions.forEach((p) => permissions.add(p));
    def.inheritsFrom?.forEach((parent) => visit(parent));
  };

  roleIds.forEach((r) => visit(r));
  return permissions;
}

export function isSuperAdmin(roles: RoleId[]): boolean {
  return roles.includes('super_admin');
}

/**
 * Default-Deny RBAC + ABAC Policy Decision Point (PDP).
 * Enforces: active identity, token validity, MFA for privileged actions, RBAC permission,
 * tenant isolation (orgId), geographic residency, data classification clearance,
 * project/department scope, PII masking, and two-person approval requirements.
 */
export function evaluateAccess(
  subject: UserSubject,
  action: Permission,
  resource: ResourceContext,
  roleCatalog: RoleDefinition[] = DEFAULT_ROLES,
): PolicyDecision {
  const checks: PolicyDecision['evaluatedChecks'] = [];
  const deny = (reason: string): PolicyDecision => ({
    allowed: false,
    decision: 'DENY',
    reason,
    matchedRoles: subject.roles,
    requiresApproval: APPROVAL_REQUIRED_PERMISSIONS.has(action),
    maskPii: true,
    evaluatedChecks: checks,
  });

  // 1. Account & token integrity
  if (!subject.active) {
    checks.push({ check: 'Account Active', passed: false, detail: 'Account is suspended or locked.' });
    return deny('Account is suspended or locked.');
  }
  checks.push({ check: 'Account Active', passed: true, detail: `Subject ${subject.userId} active.` });

  if (subject.tokenExpired) {
    checks.push({ check: 'Token Validity', passed: false, detail: 'Access token has expired.' });
    return deny('Access token expired; re-authentication required.');
  }
  if (subject.tokenRevoked) {
    checks.push({ check: 'Token Validity', passed: false, detail: 'Access token is on revocation list.' });
    return deny('Access token has been revoked.');
  }
  checks.push({ check: 'Token Validity', passed: true, detail: 'Token active and not revoked.' });

  // 2. RBAC Permission check (default deny)
  const effectivePermissions = resolveEffectivePermissions(subject.roles, roleCatalog);
  const hasPerm = effectivePermissions.has(action);
  checks.push({
    check: 'RBAC Permission',
    passed: hasPerm,
    detail: hasPerm ? `Granted via roles [${subject.roles.join(', ')}].` : `Missing required permission "${action}".`,
  });
  if (!hasPerm) {
    return deny(`Default-deny: roles [${subject.roles.join(', ')}] lack permission "${action}".`);
  }

  // 3. MFA check for sensitive/destructive operations
  const requiresApproval = APPROVAL_REQUIRED_PERMISSIONS.has(action);
  if (requiresApproval && !subject.mfaVerified && !subject.roles.includes('api_service_account')) {
    checks.push({ check: 'MFA Verification', passed: false, detail: 'Privileged action requires verified MFA.' });
    return deny(`Action "${action}" requires step-up MFA verification.`);
  }
  checks.push({
    check: 'MFA Verification',
    passed: true,
    detail: requiresApproval ? 'MFA verified for privileged operation.' : 'Standard session accepted.',
  });

  // 4. ABAC: Multi-tenant isolation
  const superAdmin = isSuperAdmin(subject.roles);
  const tenantOk = superAdmin || subject.orgId === resource.orgId;
  checks.push({
    check: 'Tenant Isolation',
    passed: tenantOk,
    detail: tenantOk
      ? superAdmin
        ? 'Cross-tenant access permitted for Super Admin.'
        : `Same tenant (${subject.orgId}).`
      : `Cross-tenant denial: subject ${subject.orgId} ≠ resource ${resource.orgId}.`,
  });
  if (!tenantOk) {
    return deny(`Cross-tenant access blocked (${subject.orgId} cannot access ${resource.orgId}).`);
  }

  // 5. ABAC: Geographic residency check
  if (resource.region && resource.region !== 'GLOBAL' && !superAdmin) {
    const geoOk =
      subject.allowedRegions.includes('GLOBAL') || subject.allowedRegions.includes(resource.region);
    checks.push({
      check: 'Geographic Residency',
      passed: geoOk,
      detail: geoOk
        ? `Region ${resource.region} permitted.`
        : `Data residency blocked: ${resource.region} not in [${subject.allowedRegions.join(', ')}].`,
    });
    if (!geoOk) {
      return deny(`Geographic policy denies access to ${resource.region} data.`);
    }
  } else {
    checks.push({ check: 'Geographic Residency', passed: true, detail: 'Global or matching region.' });
  }

  // 6. ABAC: Classification clearance check
  if (resource.classification) {
    const reqRank = CLEARANCE_RANK[resource.classification];
    const userRank = CLEARANCE_RANK[subject.clearanceLevel];
    const clearanceOk = superAdmin || userRank >= reqRank;
    checks.push({
      check: 'Data Classification',
      passed: clearanceOk,
      detail: clearanceOk
        ? `Clearance "${subject.clearanceLevel}" satisfies "${resource.classification}".`
        : `Insufficient clearance: "${subject.clearanceLevel}" < "${resource.classification}".`,
    });
    if (!clearanceOk) {
      return deny(`Clearance "${subject.clearanceLevel}" cannot access "${resource.classification}" resources.`);
    }
  }

  // 7. ABAC: Department isolation for confidential/restricted datasets
  if (
    resource.resourceType === 'dataset' &&
    resource.classification === 'restricted' &&
    resource.department &&
    !superAdmin &&
    !subject.roles.includes('auditor') &&
    !subject.roles.includes('org_admin') &&
    resource.ownerId !== subject.userId &&
    resource.department !== subject.department
  ) {
    checks.push({
      check: 'Department Ownership',
      passed: false,
      detail: `Restricted dataset belongs to "${resource.department}", subject is in "${subject.department}".`,
    });
    return deny(`Restricted department isolation: ${subject.department} cannot read ${resource.department} dataset.`);
  }

  // 8. Column-level PII masking policy
  const canSeeUnmasked = effectivePermissions.has('dataset:export:unmasked') && subject.clearanceLevel === 'restricted';
  const maskPii = Boolean(resource.containsPii !== false && !canSeeUnmasked);

  return {
    allowed: true,
    decision: 'ALLOW',
    reason: requiresApproval
      ? 'Permitted pending two-person approval workflow.'
      : 'Authorized by RBAC + ABAC policy checks.',
    matchedRoles: subject.roles,
    requiresApproval,
    maskPii,
    evaluatedChecks: checks,
  };
}
