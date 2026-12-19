import type {
  DatasetMetadata,
  FeedbackRecord,
  PreprocessingTrace,
  RegionCode,
  DataClassification,
  SentimentLabel,
} from '../types/platform';

const CONTRACTIONS: Record<string, string> = {
  "don't": 'do not',
  "doesn't": 'does not',
  "didn't": 'did not',
  "can't": 'cannot',
  "couldn't": 'could not',
  "won't": 'will not',
  "wouldn't": 'would not',
  "shouldn't": 'should not',
  "isn't": 'is not',
  "aren't": 'are not',
  "wasn't": 'was not',
  "weren't": 'were not',
  "haven't": 'have not',
  "hasn't": 'has not',
  "hadn't": 'had not',
  "it's": 'it is',
  "i'm": 'i am',
  "we're": 'we are',
  "they're": 'they are',
  "you're": 'you are',
  "that's": 'that is',
  "what's": 'what is',
  "there's": 'there is',
  "i've": 'i have',
  "we've": 'we have',
  "they've": 'they have',
  "ain't": 'is not',
};

const EMOJI_MAP: Record<string, string> = {
  '😍': 'love_amazing',
  '😊': 'happy_smile',
  '😄': 'happy_joy',
  '😁': 'excited_grin',
  '❤️': 'love_heart',
  '❤': 'love_heart',
  '👍': 'thumbs_up_positive',
  '🔥': 'fire_excellent',
  '⭐': 'star_rating',
  '🎉': 'celebrate_excited',
  '😡': 'angry_furious',
  '🤬': 'angry_rage',
  '😠': 'annoyed_angry',
  '👎': 'thumbs_down_negative',
  '😢': 'sad_crying',
  '😭': 'devastated_crying',
  '😞': 'disappointed_sad',
  '😤': 'frustrated_upset',
  '😨': 'fearful_worried',
  '😕': 'confused_unsure',
  '🙄': 'sarcastic_eyeroll',
  '💔': 'heartbroken_negative',
  ':)': 'happy_smile',
  ':-)': 'happy_smile',
  ':D': 'excited_grin',
  ':(': 'sad_frown',
  ':-(': 'sad_frown',
};

const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'of', 'at', 'by',
  'for', 'with', 'about', 'against', 'between', 'into', 'through', 'during', 'before',
  'after', 'above', 'below', 'to', 'from', 'up', 'down', 'in', 'out', 'on', 'off', 'over',
  'under', 'again', 'further', 'then', 'once', 'here', 'there', 'when', 'where', 'why',
  'how', 'all', 'any', 'both', 'each', 'few', 'more', 'most', 'other', 'some', 'such',
  'only', 'own', 'same', 'so', 'than', 'too', 'very', 's', 't', 'just', 'now', 'and',
  'or', 'but', 'if', 'while', 'as', 'this', 'that', 'these', 'those', 'it', 'its', 'my',
  'our', 'your', 'their', 'we', 'i', 'you', 'they', 'he', 'she', 'have', 'has', 'had',
]);

// Negation tokens MUST be preserved for accurate sentiment polarity
const NEGATION_TOKENS = new Set([
  'not', 'no', 'never', 'none', 'neither', 'nor', 'nothing', 'nowhere', 'hardly', 'barely', 'cannot',
]);

const SPELLING_NORMALIZATIONS: Record<string, string> = {
  excellant: 'excellent',
  recieve: 'receive',
  terible: 'terrible',
  awsum: 'awesome',
  batery: 'battery',
  custmer: 'customer',
  disapointed: 'disappointed',
  delivry: 'delivery',
  supprt: 'support',
  greate: 'great',
  wrk: 'work',
  gud: 'good',
};

const LEMMA_SUFFIXES: Array<[string, string]> = [
  ['ing', ''],
  ['ed', ''],
  ['ies', 'y'],
  ['es', ''],
  ['s', ''],
];

const POSITIVE_LEXICON = new Set([
  'love', 'excellent', 'great', 'amazing', 'awesome', 'fast', 'reliable', 'helpful',
  'smooth', 'intuitive', 'impressed', 'recommend', 'worth', 'happy', 'satisfied',
  'responsive', 'seamless', 'clean', 'superb', 'outstanding', 'brilliant', 'best',
  'fantastic', 'wonderful', 'easy', 'crisp', 'secure', 'helpful', 'good', 'nice',
  'love_amazing', 'happy_smile', 'happy_joy', 'excited_grin', 'love_heart',
  'thumbs_up_positive', 'fire_excellent', 'celebrate_excited',
]);

const NEGATIVE_LEXICON = new Set([
  'terrible', 'horrible', 'bad', 'worst', 'broken', 'slow', 'crash', 'crashes',
  'freeze', 'bug', 'bugs', 'error', 'delay', 'delayed', 'rude', 'useless', 'waste',
  'scam', 'fraud', 'disappointed', 'frustrated', 'angry', 'expensive', 'overpriced',
  'poor', 'awful', 'fail', 'failed', 'refund', 'drain', 'drains', 'overheat',
  'angry_furious', 'angry_rage', 'annoyed_angry', 'thumbs_down_negative',
  'sad_crying', 'devastated_crying', 'disappointed_sad', 'frustrated_upset',
  'fearful_worried', 'heartbroken_negative', 'sad_frown',
]);

export function detectLanguageSimple(text: string): string {
  const sample = text.toLowerCase();
  if (/[\u0980-\u09FF]/.test(text)) return 'bn (Bengali)';
  if (/[\u0600-\u06FF]/.test(text)) return 'ar (Arabic)';
  if (/[\u4E00-\u9FFF]/.test(text)) return 'zh (Chinese)';
  if (/[\u3040-\u30FF]/.test(text)) return 'ja (Japanese)';
  if (/\b(el|la|los|las|muy|bueno|malo|gracias|pero|servicio|producto)\b/.test(sample)) return 'es (Spanish)';
  if (/\b(le|la|les|très|bon|mauvais|merci|mais|produit)\b/.test(sample)) return 'fr (French)';
  if (/\b(der|die|das|und|sehr|gut|schlecht|danke|aber)\b/.test(sample)) return 'de (German)';
  return 'en (English)';
}

const IRREGULAR_LEMMAS: Record<string, string> = {
  arrived: 'arrive',
  resolved: 'resolve',
  freezing: 'freeze',
  crashes: 'crash',
  drains: 'drain',
  overheats: 'overheat',
  breaks: 'break',
  flagged: 'flag',
  uploaded: 'upload',
  impressed: 'impress',
  solved: 'solve',
  died: 'die',
  losing: 'lose',
};

function lemmatizeToken(token: string): string {
  if (IRREGULAR_LEMMAS[token]) return IRREGULAR_LEMMAS[token];
  if (token.length <= 4 || token.includes('_') || NEGATION_TOKENS.has(token)) {
    return token;
  }
  for (const [suffix, replacement] of LEMMA_SUFFIXES) {
    if (token.endsWith(suffix) && token.length - suffix.length >= 3) {
      const candidate = token.slice(0, -suffix.length) + replacement;
      if (candidate === 'excellen' || candidate.endsWith('iv') || candidate.endsWith('lv')) {
        return candidate + 'e';
      }
      return candidate;
    }
  }
  return token;
}

export function preprocessText(rawText: string): PreprocessingTrace {
  const originalText = rawText ?? '';
  const htmlMatches = originalText.match(/<[^>]+>/g) ?? [];
  let text = originalText.replace(/<[^>]+>/g, ' ');

  const urlMatches = text.match(/https?:\/\/[^\s]+|www\.[^\s]+/gi) ?? [];
  text = text.replace(/https?:\/\/[^\s]+|www\.[^\s]+/gi, ' ');

  const emojisDecoded: string[] = [];
  for (const [symbol, token] of Object.entries(EMOJI_MAP)) {
    if (text.includes(symbol)) {
      emojisDecoded.push(`${symbol} -> ${token}`);
      text = text.split(symbol).join(` ${token} `);
    }
  }

  let contractionsExpanded = 0;
  text = text.toLowerCase();
  for (const [contraction, expansion] of Object.entries(CONTRACTIONS)) {
    const regex = new RegExp(`\\b${contraction.replace("'", "'")}\\b`, 'gi');
    const matches = text.match(regex);
    if (matches) {
      contractionsExpanded += matches.length;
      text = text.replace(regex, expansion);
    }
  }

  // Keep letters, digits, underscores (emoji tags), exclamation, question marks
  text = text
    .replace(/[^a-z0-9_\s!?'-]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const rawTokens = text
    .split(/\s+/)
    .map((t) => t.replace(/^[-']+|[-']+$/g, ''))
    .filter((t) => t.length > 0)
    .map((t) => SPELLING_NORMALIZATIONS[t] ?? t);

  const negationsPreserved: string[] = [];
  const filteredTokens: string[] = [];
  let stopwordsRemoved = 0;

  for (const tok of rawTokens) {
    if (NEGATION_TOKENS.has(tok)) {
      negationsPreserved.push(tok);
      filteredTokens.push(tok);
    } else if (STOPWORDS.has(tok)) {
      stopwordsRemoved += 1;
    } else {
      filteredTokens.push(tok);
    }
  }

  const lemmatizedTokens = filteredTokens.map(lemmatizeToken);

  return {
    originalText,
    cleanedText: text,
    detectedLanguage: detectLanguageSimple(originalText),
    emojisDecoded,
    contractionsExpanded,
    urlsRemoved: urlMatches.length,
    htmlTagsRemoved: htmlMatches.length,
    negationsPreserved: Array.from(new Set(negationsPreserved)),
    tokens: filteredTokens,
    lemmatizedTokens,
    stopwordsRemoved,
  };
}

/**
 * Deterministic lexicon + negation-scope baseline classifier used for:
 * (1) Fast local batch baseline evaluation (genuinely measured against groundTruth labels)
 * (2) Comparison benchmark against Gemini LLM inference.
 */
export function scoreBaselineSentiment(text: string): {
  sentiment: 'Positive' | 'Negative' | 'Neutral';
  score: number;
  confidence: number;
  indicators: string[];
} {
  const trace = preprocessText(text);
  let score = 0;
  let hits = 0;
  const indicators: string[] = [];
  let negateWindow = 0;

  for (const tok of trace.tokens) {
    if (NEGATION_TOKENS.has(tok)) {
      negateWindow = 3;
      continue;
    }
    const baseVal = POSITIVE_LEXICON.has(tok) ? 1 : NEGATIVE_LEXICON.has(tok) ? -1 : 0;
    if (baseVal !== 0) {
      const adjusted = negateWindow > 0 ? -baseVal * 0.9 : baseVal;
      score += adjusted;
      hits += 1;
      indicators.push(negateWindow > 0 ? `not ${tok}` : tok);
    }
    if (negateWindow > 0) negateWindow -= 1;
  }

  const exclamations = (text.match(/!/g) ?? []).length;
  if (exclamations > 0 && score !== 0) {
    score *= Math.min(1.35, 1 + exclamations * 0.08);
  }

  let sentiment: 'Positive' | 'Negative' | 'Neutral' = 'Neutral';
  if (score >= 0.6) sentiment = 'Positive';
  else if (score <= -0.6) sentiment = 'Negative';

  const confidence =
    hits === 0 ? 0.52 : Math.min(0.96, 0.58 + Math.min(0.38, Math.abs(score) * 0.14));

  return {
    sentiment,
    score: Number(score.toFixed(3)),
    confidence: Number(confidence.toFixed(3)),
    indicators: Array.from(new Set(indicators)).slice(0, 6),
  };
}

export interface ValidationReport {
  validRows: Array<{
    text: string;
    source: string;
    product: string;
    category: string;
    date: string;
    groundTruth?: 'Positive' | 'Negative' | 'Neutral';
    customerEmail?: string;
  }>;
  totalRows: number;
  missingValues: number;
  duplicatesRemoved: number;
  invalidRemoved: number;
  classBalance: { positive: number; negative: number; neutral: number };
  imbalanceWarning: boolean;
}

export function validateAndDeduplicateRows(
  rows: Array<Record<string, unknown>>,
): ValidationReport {
  const seenTexts = new Set<string>();
  const validRows: ValidationReport['validRows'] = [];
  let missingValues = 0;
  let duplicatesRemoved = 0;
  let invalidRemoved = 0;

  let pos = 0;
  let neg = 0;
  let neu = 0;

  for (const row of rows) {
    const rawText = String(row.text ?? row.review ?? row.comment ?? row.feedback ?? '').trim();
    if (!rawText) {
      missingValues += 1;
      invalidRemoved += 1;
      continue;
    }
    if (rawText.length < 4 || /^[^a-zA-Z0-9]+$/.test(rawText)) {
      invalidRemoved += 1;
      continue;
    }

    const normKey = rawText.toLowerCase().replace(/\s+/g, ' ');
    if (seenTexts.has(normKey)) {
      duplicatesRemoved += 1;
      continue;
    }
    seenTexts.add(normKey);

    const rawLabel = String(row.sentiment ?? row.label ?? '').trim().toLowerCase();
    let groundTruth: 'Positive' | 'Negative' | 'Neutral' | undefined;
    if (rawLabel === 'positive' || rawLabel === 'pos') groundTruth = 'Positive';
    else if (rawLabel === 'negative' || rawLabel === 'neg') groundTruth = 'Negative';
    else if (rawLabel === 'neutral' || rawLabel === 'neu') groundTruth = 'Neutral';

    const resolvedSentiment = groundTruth ?? scoreBaselineSentiment(rawText).sentiment;
    if (resolvedSentiment === 'Positive') pos += 1;
    else if (resolvedSentiment === 'Negative') neg += 1;
    else neu += 1;

    const source = String(row.source ?? 'Upload').trim() || 'Upload';
    const product = String(row.product ?? 'General').trim() || 'General';
    const category = String(row.category ?? 'Feedback').trim() || 'Feedback';
    const dateVal = String(row.date ?? new Date().toISOString().slice(0, 10)).slice(0, 10);
    const customerEmail = row.email ? String(row.email).trim() : undefined;

    if (!row.source || !row.product) {
      missingValues += 1;
    }

    validRows.push({
      text: rawText,
      source,
      product,
      category,
      date: /^\d{4}-\d{2}-\d{2}$/.test(dateVal) ? dateVal : new Date().toISOString().slice(0, 10),
      groundTruth,
      customerEmail,
    });
  }

  const totalValid = validRows.length || 1;
  const maxShare = Math.max(pos, neg, neu) / totalValid;
  const imbalanceWarning = validRows.length >= 5 && maxShare >= 0.7;

  return {
    validRows,
    totalRows: rows.length,
    missingValues,
    duplicatesRemoved,
    invalidRemoved,
    classBalance: { positive: pos, negative: neg, neutral: neu },
    imbalanceWarning,
  };
}

export function evaluateBaselineOnRecords(records: FeedbackRecord[]) {
  const labels: Array<'Positive' | 'Neutral' | 'Negative'> = ['Positive', 'Neutral', 'Negative'];
  const matrix = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const labeled = records.filter((r) => r.groundTruth);
  const start = Date.now();

  let correct = 0;
  for (const rec of labeled) {
    const pred = scoreBaselineSentiment(rec.text).sentiment;
    const ti = labels.indexOf(rec.groundTruth!);
    const pi = labels.indexOf(pred);
    if (ti >= 0 && pi >= 0) matrix[ti][pi] += 1;
    if (pred === rec.groundTruth) correct += 1;
  }
  const elapsedMs = Math.max(1, Date.now() - start);
  const total = labeled.length || 1;

  let macroF1Sum = 0;
  let weightedF1Sum = 0;
  let precisionSum = 0;
  let recallSum = 0;

  for (let i = 0; i < 3; i++) {
    const tp = matrix[i][i];
    const fp = matrix[0][i] + matrix[1][i] + matrix[2][i] - tp;
    const fn = matrix[i][0] + matrix[i][1] + matrix[i][2] - tp;
    const support = tp + fn;
    const p = tp + fp === 0 ? 0 : tp / (tp + fp);
    const r = tp + fn === 0 ? 0 : tp / (tp + fn);
    const f1 = p + r === 0 ? 0 : (2 * p * r) / (p + r);
    precisionSum += p;
    recallSum += r;
    macroF1Sum += f1;
    weightedF1Sum += f1 * (support / total);
  }

  return {
    evaluatedCount: labeled.length,
    accuracy: Number((correct / total).toFixed(4)),
    precision: Number((precisionSum / 3).toFixed(4)),
    recall: Number((recallSum / 3).toFixed(4)),
    macroF1: Number((macroF1Sum / 3).toFixed(4)),
    weightedF1: Number(weightedF1Sum.toFixed(4)),
    confusionMatrix: matrix,
    latencyMsPerRecord: Number((elapsedMs / total).toFixed(2)),
  };
}

const KEYWORD_FILLER = new Set([
  'really', 'every', 'sure', 'right', 'great', 'still', 'also', 'already', 'back', 'today',
  'after', 'within', 'made', 'thank', 'team', 'whole', 'hours', 'morning', 'year', 'years',
]);

export function extractTopKeywords(
  records: FeedbackRecord[],
  sentiment: SentimentLabel,
  limit = 10,
): Array<{ term: string; count: number; tfidfScore: number }> {
  const target = records.filter((r) => r.sentiment === sentiment);
  const docCount = Math.max(1, records.length);
  const df = new Map<string, number>();
  const tfTarget = new Map<string, number>();

  for (const rec of records) {
    const unique = new Set(
      preprocessText(rec.text).lemmatizedTokens.filter(
        (t) => t.length >= 3 && !NEGATION_TOKENS.has(t) && !KEYWORD_FILLER.has(t),
      ),
    );
    unique.forEach((tok) => df.set(tok, (df.get(tok) ?? 0) + 1));
  }

  for (const rec of target) {
    const tokens = preprocessText(rec.text).lemmatizedTokens.filter(
      (t) => t.length >= 3 && !NEGATION_TOKENS.has(t) && !KEYWORD_FILLER.has(t),
    );
    for (const tok of tokens) {
      tfTarget.set(tok, (tfTarget.get(tok) ?? 0) + 1);
    }
  }

  return Array.from(tfTarget.entries())
    .map(([term, count]) => {
      const idf = Math.log((docCount + 1) / ((df.get(term) ?? 1) + 1)) + 1;
      return { term, count, tfidfScore: Number((count * idf).toFixed(2)) };
    })
    .sort((a, b) => b.tfidfScore - a.tfidfScore)
    .slice(0, limit);
}

export function detectNegativeAnomalies(records: FeedbackRecord[]) {
  const byDate = new Map<string, { total: number; negative: number }>();
  for (const r of records) {
    const bucket = byDate.get(r.date) ?? { total: 0, negative: 0 };
    bucket.total += 1;
    if (r.sentiment === 'Negative') bucket.negative += 1;
    byDate.set(r.date, bucket);
  }
  const series = Array.from(byDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, stats]) => ({
      date,
      total: stats.total,
      negative: stats.negative,
      negativeRate: stats.total > 0 ? stats.negative / stats.total : 0,
    }));

  if (series.length < 3) return [];
  const mean = series.reduce((acc, s) => acc + s.negativeRate, 0) / series.length;
  const variance = series.reduce((acc, s) => acc + (s.negativeRate - mean) ** 2, 0) / series.length;
  const std = Math.sqrt(variance) || 0.01;

  return series
    .map((point) => ({
      ...point,
      zScore: Number(((point.negativeRate - mean) / std).toFixed(2)),
    }))
    .filter((point) => point.negative >= 2 && point.zScore >= 1.25);
}

export function buildDatasetMetadataFromUpload(
  name: string,
  category: string,
  classification: DataClassification,
  department: string,
  region: RegionCode,
  orgId: string,
  ownerId: string,
  report: ValidationReport,
): DatasetMetadata {
  return {
    id: `ds_${Date.now().toString(36)}`,
    name,
    source: 'CSV / JSON Upload',
    category,
    orgId,
    ownerId,
    department,
    region,
    classification,
    recordCount: report.validRows.length,
    missingValues: report.missingValues,
    duplicatesRemoved: report.duplicatesRemoved,
    invalidRemoved: report.invalidRemoved,
    classBalance: report.classBalance,
    imbalanceWarning: report.imbalanceWarning,
    createdAt: new Date().toISOString().slice(0, 10),
  };
}
