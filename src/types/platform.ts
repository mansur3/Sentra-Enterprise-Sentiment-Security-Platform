export type SentimentLabel = 'Positive' | 'Negative' | 'Neutral' | 'Mixed';

export type EmotionLabel =
  | 'Happy'
  | 'Angry'
  | 'Sad'
  | 'Frustrated'
  | 'Excited'
  | 'Disappointed'
  | 'Fearful'
  | 'Satisfied'
  | 'Confused'
  | 'Sarcastic';

export const ALL_EMOTIONS: EmotionLabel[] = [
  'Happy',
  'Angry',
  'Sad',
  'Frustrated',
  'Excited',
  'Disappointed',
  'Fearful',
  'Satisfied',
  'Confused',
  'Sarcastic',
];

export type DataClassification = 'public' | 'internal' | 'confidential' | 'restricted';
export type RegionCode = 'US' | 'EU' | 'APAC' | 'GLOBAL';

export type RoleId =
  | 'super_admin'
  | 'org_admin'
  | 'data_scientist'
  | 'ml_engineer'
  | 'business_analyst'
  | 'data_analyst'
  | 'auditor'
  | 'viewer'
  | 'api_service_account';

export type Permission =
  | 'dataset:read'
  | 'dataset:upload'
  | 'dataset:delete'
  | 'dataset:export'
  | 'dataset:export:unmasked'
  | 'sentiment:analyze'
  | 'sentiment:batch'
  | 'analytics:read'
  | 'analytics:trends'
  | 'model:read'
  | 'model:train'
  | 'model:evaluate'
  | 'model:register'
  | 'model:deploy:staging'
  | 'model:deploy:prod'
  | 'model:rollback'
  | 'model:delete'
  | 'role:read'
  | 'role:manage'
  | 'user:assign_role'
  | 'audit:read'
  | 'guardrail:configure'
  | 'sql:query_readonly'
  | 'tool:execute_analysis'
  | 'tool:execute_export'
  | 'approval:request'
  | 'approval:decide';

export interface RoleDefinition {
  id: RoleId;
  name: string;
  description: string;
  inheritsFrom?: RoleId[];
  directPermissions: Permission[];
  maxClearance: DataClassification;
  isSystem?: boolean;
}

export interface UserSubject {
  userId: string;
  name: string;
  email: string;
  orgId: string;
  roles: RoleId[];
  department: string;
  region: RegionCode;
  allowedRegions: RegionCode[];
  clearanceLevel: DataClassification;
  projectIds: string[];
  mfaVerified: boolean;
  tokenExpired?: boolean;
  tokenRevoked?: boolean;
  active: boolean;
}

export interface ResourceContext {
  resourceType: 'dataset' | 'model' | 'analytics' | 'role' | 'audit' | 'tool' | 'sql' | 'prediction';
  resourceId: string;
  orgId: string;
  ownerId?: string;
  projectId?: string;
  department?: string;
  region?: RegionCode;
  classification?: DataClassification;
  containsPii?: boolean;
}

export interface PolicyDecision {
  allowed: boolean;
  decision: 'ALLOW' | 'DENY';
  reason: string;
  matchedRoles: RoleId[];
  requiresApproval: boolean;
  maskPii: boolean;
  evaluatedChecks: {
    check: string;
    passed: boolean;
    detail: string;
  }[];
}

export interface AspectSentimentItem {
  aspect: string;
  sentiment: 'Positive' | 'Negative' | 'Neutral';
  confidence: number;
  evidence: string;
}

export interface EmotionScore {
  emotion: EmotionLabel;
  score: number;
}

export interface PreprocessingTrace {
  originalText: string;
  cleanedText: string;
  detectedLanguage: string;
  emojisDecoded: string[];
  contractionsExpanded: number;
  urlsRemoved: number;
  htmlTagsRemoved: number;
  negationsPreserved: string[];
  tokens: string[];
  lemmatizedTokens: string[];
  stopwordsRemoved: number;
}

export interface GuardrailFinding {
  category: 'prompt_injection' | 'pii' | 'sensitive_leak' | 'sql_safety' | 'tool_auth';
  severity: 'low' | 'medium' | 'high' | 'critical';
  label: string;
  excerpt: string;
  action: 'masked' | 'blocked' | 'flagged';
}

export interface GuardrailScanResult {
  safe: boolean;
  blocked: boolean;
  riskScore: number; // 0-100
  maskedText: string;
  piiCount: number;
  injectionDetected: boolean;
  findings: GuardrailFinding[];
}

export interface AnalysisResult {
  id: string;
  text: string;
  maskedText: string;
  sentiment: SentimentLabel;
  confidence: number;
  keyIndicators: string[];
  aspects: AspectSentimentItem[];
  primaryEmotion: EmotionLabel;
  emotions: EmotionScore[];
  topics: string[];
  summary: string;
  modelUsed: string;
  latencyMs: number;
  preprocessing: PreprocessingTrace;
  guardrails: GuardrailScanResult;
  analyzedAt: string;
}

export interface FeedbackRecord {
  id: string;
  date: string;
  datasetId: string;
  datasetName: string;
  source: string;
  product: string;
  category: string;
  orgId: string;
  department: string;
  region: RegionCode;
  classification: DataClassification;
  customerEmail?: string;
  text: string;
  sentiment: SentimentLabel;
  groundTruth?: 'Positive' | 'Negative' | 'Neutral';
  confidence: number;
  primaryEmotion: EmotionLabel;
  aspects: AspectSentimentItem[];
  keywords: string[];
}

export interface DatasetMetadata {
  id: string;
  name: string;
  source: string;
  category: string;
  orgId: string;
  ownerId: string;
  department: string;
  region: RegionCode;
  classification: DataClassification;
  recordCount: number;
  missingValues: number;
  duplicatesRemoved: number;
  invalidRemoved: number;
  classBalance: { positive: number; negative: number; neutral: number };
  imbalanceWarning: boolean;
  createdAt: string;
}

export interface ModelBenchmark {
  id: string;
  name: string;
  family: 'Classical ML' | 'Deep Learning' | 'Transformer' | 'Live Evaluation';
  featureExtractor: string;
  framework: string;
  datasetBenchmark: string;
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  macroF1: number;
  weightedF1: number;
  rocAuc: number;
  prAuc: number;
  latencyMs: number;
  paramsLabel: string;
  stage: 'Production' | 'Staging' | 'Archived' | 'Experimental';
  version: string;
  isLiveMeasured: boolean;
  confusionMatrix: number[][]; // 3x3: Positive, Neutral, Negative
  rationale: string;
}

export interface ApprovalRequestItem {
  id: string;
  requesterId: string;
  requesterName: string;
  orgId: string;
  actionType: 'model_deploy_prod' | 'model_delete' | 'model_rollback' | 'permission_grant';
  targetResource: string;
  justification: string;
  status: 'pending' | 'approved' | 'rejected';
  approverId?: string;
  approverName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  orgId: string;
  action: string;
  resource: string;
  ip: string;
  decision: 'ALLOW' | 'DENY';
  outcome: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
  reason: string;
}

export interface SqlValidationResult {
  safe: boolean;
  reason: string;
  violations: string[];
  sanitizedPreview: string;
  tablesDetected: string[];
}
