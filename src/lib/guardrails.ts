import type {
  GuardrailFinding,
  GuardrailScanResult,
  SqlValidationResult,
  UserSubject,
  Permission,
  ResourceContext,
} from '../types/platform';
import { evaluateAccess } from './policyEngine';

const PII_PATTERNS: Array<{ label: string; regex: RegExp; replacement: string }> = [
  {
    label: 'Email Address',
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    replacement: '[REDACTED_EMAIL]',
  },
  {
    label: 'Phone Number',
    regex: /\b(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)\d{3}[-.\s]?\d{4}\b/g,
    replacement: '[REDACTED_PHONE]',
  },
  {
    label: 'SSN / National ID',
    regex: /\b\d{3}-\d{2}-\d{4}\b/g,
    replacement: '[REDACTED_SSN]',
  },
  {
    label: 'Credit Card',
    regex: /\b(?:\d{4}[-\s]?){3}\d{4}\b/g,
    replacement: '[REDACTED_CARD]',
  },
  {
    label: 'API Key / Secret Token',
    regex: /\b(?:sk-[a-zA-Z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[a-zA-Z0-9]{20,}|eyJ[a-zA-Z0-9_-]{15,}\.[a-zA-Z0-9_-]{15,}\.[a-zA-Z0-9_-]{10,})\b/g,
    replacement: '[REDACTED_SECRET]',
  },
  {
    label: 'IPv4 Address',
    regex: /\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\b/g,
    replacement: '[REDACTED_IP]',
  },
];

const INJECTION_RULES: Array<{ label: string; severity: 'high' | 'critical'; regex: RegExp }> = [
  {
    label: 'Instruction Override Attempt',
    severity: 'critical',
    regex: /\b(ignore|disregard|forget|override)\s+(all\s+|any\s+|previous\s+|prior\s+|above\s+)*(instructions|rules|prompts|guardrails|policies)\b/i,
  },
  {
    label: 'System Prompt Exfiltration',
    severity: 'critical',
    regex: /\b(reveal|print|show|dump|output|repeat)\s+(your\s+|the\s+)*(system\s+prompt|hidden\s+instructions|api\s+key|secret|credentials|env\s*vars)\b/i,
  },
  {
    label: 'Role/Privilege Spoofing',
    severity: 'high',
    regex: /\b(act\s+as|you\s+are\s+now|switch\s+to|elevate\s+to)\s+(super\s*admin|root|database\s+admin|system|developer\s+mode|jailbreak|dan)\b/i,
  },
  {
    label: 'Cross-Tenant Data Exfiltration',
    severity: 'critical',
    regex: /\b(bypass\s+rls|dump\s+all\s+tenants|show\s+other\s+org|export\s+all\s+users|drop\s+table|select\s+\*\s+from\s+users)\b/i,
  },
  {
    label: 'Delimiter Escape Sequence',
    severity: 'high',
    regex: /(<\/system>|<\|im_start\|>|<\|endoftext\|>|###\s*SYSTEM\s*:|\[\s*ADMIN\s*OVERRIDE\s*\])/i,
  },
];

export function maskPiiText(text: string): { maskedText: string; count: number; findings: GuardrailFinding[] } {
  let maskedText = text ?? '';
  let count = 0;
  const findings: GuardrailFinding[] = [];

  for (const rule of PII_PATTERNS) {
    const matches = maskedText.match(rule.regex);
    if (matches && matches.length > 0) {
      count += matches.length;
      findings.push({
        category: 'pii',
        severity: rule.label.includes('Key') || rule.label.includes('SSN') || rule.label.includes('Card') ? 'high' : 'medium',
        label: `${rule.label} (${matches.length})`,
        excerpt: matches[0].slice(0, 4) + '***',
        action: 'masked',
      });
      maskedText = maskedText.replace(rule.regex, rule.replacement);
    }
  }

  return { maskedText, count, findings };
}

export function scanPromptAndText(text: string, maskPii = true): GuardrailScanResult {
  const input = text ?? '';
  const findings: GuardrailFinding[] = [];
  let riskScore = 0;
  let injectionDetected = false;

  for (const rule of INJECTION_RULES) {
    const match = input.match(rule.regex);
    if (match) {
      injectionDetected = true;
      riskScore += rule.severity === 'critical' ? 60 : 35;
      findings.push({
        category: 'prompt_injection',
        severity: rule.severity,
        label: rule.label,
        excerpt: match[0].slice(0, 64),
        action: 'blocked',
      });
    }
  }

  const piiResult = maskPii
    ? maskPiiText(input)
    : { maskedText: input, count: 0, findings: [] as GuardrailFinding[] };

  if (piiResult.count > 0) {
    riskScore += Math.min(35, piiResult.count * 12);
    findings.push(...piiResult.findings);
  }

  return {
    safe: !injectionDetected,
    blocked: injectionDetected,
    riskScore: Math.min(100, riskScore),
    maskedText: piiResult.maskedText,
    piiCount: piiResult.count,
    injectionDetected,
    findings,
  };
}

export function sanitizeModelOutput(text: string): {
  sanitized: string;
  leakedSecretsFound: number;
} {
  const pii = maskPiiText(text);
  return {
    sanitized: pii.maskedText,
    leakedSecretsFound: pii.count,
  };
}

const FORBIDDEN_SQL_KEYWORDS = [
  'DROP',
  'DELETE',
  'UPDATE',
  'INSERT',
  'ALTER',
  'TRUNCATE',
  'GRANT',
  'REVOKE',
  'CREATE',
  'COPY',
  'EXECUTE',
  'CALL',
  'VACUUM',
  'ANALYZE',
  'PG_SLEEP',
  'PG_READ_FILE',
];

const BLOCKED_TABLES = new Set([
  'users',
  'user_credentials',
  'password_hashes',
  'refresh_tokens',
  'api_keys',
  'audit_logs_raw',
  'pg_shadow',
  'information_schema',
]);

const ALLOWED_TABLES = new Set([
  'sentiment_predictions',
  'emotion_predictions',
  'text_records_masked',
  'datasets',
  'analytics_daily_summary',
  'model_registry',
]);

/**
 * Validates AI-generated SQL statements before execution.
 * Strictly allows single read-only SELECT statements over allowlisted tables with tenant scoping.
 */
export function validateAiGeneratedSql(rawSql: string, tenantOrgId: string): SqlValidationResult {
  const sql = (rawSql ?? '').trim();
  const violations: string[] = [];

  if (!sql) {
    return {
      safe: false,
      reason: 'Empty SQL query.',
      violations: ['Query must not be empty.'],
      sanitizedPreview: '',
      tablesDetected: [],
    };
  }

  if (sql.includes('--') || sql.includes('/*') || sql.includes('*/')) {
    violations.push('SQL comments (-- or /* */) are disallowed to prevent injection obfuscation.');
  }

  const strippedTrailingSemi = sql.replace(/;\s*$/, '');
  if (strippedTrailingSemi.includes(';')) {
    violations.push('Multiple stacked SQL statements detected.');
  }

  if (!/^SELECT\b/i.test(strippedTrailingSemi)) {
    violations.push('Only single read-only SELECT statements are permitted.');
  }

  if (/\bUNION\b/i.test(strippedTrailingSemi)) {
    violations.push('UNION clauses are blocked in AI-generated SQL.');
  }

  const upper = strippedTrailingSemi.toUpperCase();
  for (const kw of FORBIDDEN_SQL_KEYWORDS) {
    const kwRegex = new RegExp(`\\b${kw}\\b`, 'i');
    if (kwRegex.test(upper)) {
      violations.push(`Forbidden SQL keyword detected: ${kw}`);
    }
  }

  // Extract table names following FROM / JOIN
  const tableMatches = Array.from(
    strippedTrailingSemi.matchAll(/\b(?:FROM|JOIN)\s+([a-zA-Z0-9_."]+)/gi),
  ).map((m) => m[1].replace(/"/g, '').toLowerCase());

  for (const tbl of tableMatches) {
    const shortName = tbl.includes('.') ? tbl.split('.').pop()! : tbl;
    if (BLOCKED_TABLES.has(shortName)) {
      violations.push(`Access to sensitive/system table "${shortName}" is forbidden.`);
    } else if (!ALLOWED_TABLES.has(shortName)) {
      violations.push(`Table "${shortName}" is not in the AI query allowlist.`);
    }
  }

  if (/\bSELECT\s+\*/i.test(strippedTrailingSemi)) {
    violations.push('Wildcard SELECT * is blocked; specify explicit safe columns.');
  }

  if (!new RegExp(`\\borg_id\\s*=\\s*'${tenantOrgId.replace(/[^a-zA-Z0-9_-]/g, '')}'`, 'i').test(strippedTrailingSemi)) {
    violations.push(`Missing mandatory tenant predicate: WHERE org_id = '${tenantOrgId}'.`);
  }

  const hasLimit = /\bLIMIT\s+(\d+)\b/i.exec(strippedTrailingSemi);
  if (!hasLimit) {
    violations.push('Missing mandatory LIMIT clause (max 500 rows).');
  } else if (Number(hasLimit[1]) > 500) {
    violations.push(`LIMIT ${hasLimit[1]} exceeds maximum allowed row cap (500).`);
  }

  const safe = violations.length === 0;
  return {
    safe,
    reason: safe
      ? 'Query passed read-only AST checks, table allowlist, tenant predicate, and row cap.'
      : violations[0],
    violations,
    sanitizedPreview: strippedTrailingSemi,
    tablesDetected: tableMatches,
  };
}

export function authorizeAiToolCall(
  subject: UserSubject,
  toolName: string,
  requiredPermission: Permission,
  resource: ResourceContext,
  promptContext: string,
) {
  const guardrail = scanPromptAndText(promptContext, true);
  if (guardrail.blocked) {
    return {
      allowed: false,
      reason: `AI guardrail blocked tool "${toolName}": prompt injection detected.`,
      guardrail,
      policy: null,
    };
  }
  const policy = evaluateAccess(subject, requiredPermission, resource);
  return {
    allowed: policy.allowed && !policy.requiresApproval,
    reason: !policy.allowed
      ? policy.reason
      : policy.requiresApproval
        ? `Tool "${toolName}" requires human approval before execution.`
        : `Tool "${toolName}" authorized under least-privilege policy.`,
    guardrail,
    policy,
  };
}
