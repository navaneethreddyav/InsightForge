// Shape of the structured report payload the n8n pipeline's "Quality
// Controller" node produces (see n8n/workflows/insightforge-pipeline.json,
// nodes "Assemble Report JSON" / "Quality Controller"). This is what the
// `result` internal-callback payload now carries (Phase 4) instead of a
// pre-rendered `reportHtml` string -- see docs/decisions.md "Phase 4" entry.

export type FindingTag = 'FACT' | 'INFERENCE' | 'ASSUMPTION';

export interface ReportFinding {
  claim: string;
  tag: FindingTag;
  sourceId?: string;
  sourceUrl?: string | null;
  date?: string | null;
  // Present when the Quality Controller downgraded a FACT lacking a
  // sourceUrl -- see docs/decisions.md fix #3. Rendered as a small note so a
  // downgrade is visible rather than silently reclassified.
  originalTag?: string;
  downgradeReason?: string;
}

export interface ReportSwot {
  strengths: string[];
  weaknesses: string[];
  opportunities: string[];
  threats: string[];
}

export type CustomQuestionBasis = 'FACT' | 'INFERENCE' | 'ASSUMPTION' | 'SUGGESTED_ACTION' | 'INSUFFICIENT_EVIDENCE';

export interface CustomQuestionAnswer {
  questionId?: string;
  question: string;
  answer: string;
  basis: CustomQuestionBasis;
  sourceId?: string;
  evidence?: { sourceId: string; passage: string }[];
  nextStep?: string;
}

export interface ProviderContact {
  organisation: string;
  role: string;
  location: string;
  channel: string;
  email?: string;
  ask: string;
}

export interface DecisionAnswer {
  question: string;
  answer: string;
  basis: 'Verified evidence' | 'Suggested action' | 'Evidence gap';
  sourceIds: string[];
}

export interface ReportEvidenceSource {
  sourceId: string;
  sourceUrl: string;
  title: string;
  fetchedAt: string;
  passage: string;
  questionIds?: string[];
  market?: { kind: 'product'; brand: string; product: string; amount: number; from: boolean } | { kind: 'store'; city: string };
  contact?: ProviderContact;
}

export interface CompetitorPrice {
  brand: string;
  product: string;
  amount: number;
  from: boolean;
  productSourceId: string;
  storeSourceId?: string;
}

export const PLAYBOOK_SECTIONS = [
  'industry', 'customers', 'competition', 'strategy', 'sourcing', 'economics', 'risks', 'operations', 'coverage',
] as const;

export interface BusinessPlaybook {
  topic: string;
  geography: string;
  sections: {
    id: typeof PLAYBOOK_SECTIONS[number];
    title: string;
    status: 'complete' | 'partial' | 'insufficient' | 'not_applicable';
    points: string[];
    sourceIds: string[];
  }[];
  roadmap: { stage: number; title: string; work: string; gate: string }[];
  contactSourceIds?: string[];
  decisionAnswers?: DecisionAnswer[];
}

export type RecommendationPriority = string; // e.g. "High" | "Medium" | "Low"

export interface ReportRecommendation {
  observation: string;
  evidence: string;
  interpretation: string;
  action: string;
  priority: RecommendationPriority;
  expectedOutcome: string;
  measurement: string;
}

// What the research stage actually tried, surfaced so a genuinely thin
// public footprint (an honest 0 findings) can never be mistaken for the
// pipeline silently failing -- see docs/decisions.md 2026-08-17 entry.
// Optional/loosely-typed since it's diagnostic display data, not something
// downstream logic depends on.
export interface ResearchDiagnostics {
  queriesRun: number;
  ddgBlocked: boolean;
  wikipediaRejectedForRelevance: number;
  providerResponses?: { ddg: number; wikipedia: number; googlenews: number };
  newsLinks?: number;
  pagesCollected?: number;
  synthesisUnavailable?: boolean;
}

export interface ReportJson {
  businessName: string;
  industry: string;
  location: string;
  generatedAt: string;
  executiveSummary: string;
  insufficientEvidence: boolean;
  findings: ReportFinding[];
  swot: ReportSwot;
  recommendations: ReportRecommendation[];
  evidenceSourceCount: number;
  evidenceSources?: ReportEvidenceSource[];
  competitorPrices?: CompetitorPrice[];
  businessPlaybook?: BusinessPlaybook;
  evidenceGaps?: { topic: string; nextStep: string }[];
  rejectedSourceCount: number;
  droppedRecommendationsCount: number;
  customQuestionAnswers: CustomQuestionAnswer[];
  // Added by the Quality Controller node; optional here since older
  // payloads / fixtures may not set them.
  qcIssues?: string[];
  qcPassed?: boolean;
  researchDiagnostics?: ResearchDiagnostics;
}

export type ReportJsonValidation =
  | { ok: true; value: ReportJson }
  | { ok: false; errors: Record<string, string> };

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

const VALID_TAGS: FindingTag[] = ['FACT', 'INFERENCE', 'ASSUMPTION'];
const REQUIRED_REC_FIELDS = [
  'observation',
  'evidence',
  'interpretation',
  'action',
  'priority',
  'expectedOutcome',
  'measurement',
] as const;

/**
 * Validates the `reportJson` field of a `result` internal-callback payload.
 * Deliberately strict on shape (this crosses a trust boundary -- n8n calls
 * this endpoint, but the callback route is also token-guarded and the same
 * defense-in-depth posture applied to `pdfPath` in Phase 1/3 applies here:
 * never trust a cross-process payload's shape blindly before writing files
 * or rendering HTML from it).
 */
export function validateReportJson(input: unknown): ReportJsonValidation {
  const errors: Record<string, string> = {};
  if (typeof input !== 'object' || input === null) {
    return { ok: false, errors: { reportJson: 'reportJson must be an object' } };
  }
  const r = input as Record<string, unknown>;

  if (typeof r.businessName !== 'string' || !r.businessName.trim()) {
    errors.businessName = 'businessName is required';
  }
  if (typeof r.industry !== 'string' || !r.industry.trim()) {
    errors.industry = 'industry is required';
  }
  if (typeof r.location !== 'string' || !r.location.trim()) {
    errors.location = 'location is required';
  }
  if (typeof r.generatedAt !== 'string' || !r.generatedAt.trim()) {
    errors.generatedAt = 'generatedAt is required';
  }
  if (typeof r.executiveSummary !== 'string' || !r.executiveSummary.trim()) {
    errors.executiveSummary = 'executiveSummary is required';
  }
  if (typeof r.insufficientEvidence !== 'boolean') {
    errors.insufficientEvidence = 'insufficientEvidence must be a boolean';
  }

  if (!Array.isArray(r.findings)) {
    errors.findings = 'findings must be an array';
  } else {
    for (const [i, f] of r.findings.entries()) {
      if (typeof f !== 'object' || f === null) {
        errors[`findings[${i}]`] = 'must be an object';
        continue;
      }
      const finding = f as Record<string, unknown>;
      if (typeof finding.claim !== 'string' || !finding.claim.trim()) {
        errors[`findings[${i}].claim`] = 'claim is required';
      }
      if (typeof finding.tag !== 'string' || !VALID_TAGS.includes(finding.tag as FindingTag)) {
        errors[`findings[${i}].tag`] = `tag must be one of: ${VALID_TAGS.join(', ')}`;
      }
    }
  }

  if (typeof r.swot !== 'object' || r.swot === null) {
    errors.swot = 'swot is required';
  } else {
    const swot = r.swot as Record<string, unknown>;
    for (const key of ['strengths', 'weaknesses', 'opportunities', 'threats']) {
      if (!isStringArray(swot[key])) {
        errors[`swot.${key}`] = `${key} must be a string array`;
      }
    }
  }

  if (!Array.isArray(r.recommendations)) {
    errors.recommendations = 'recommendations must be an array';
  } else {
    for (const [i, rec] of r.recommendations.entries()) {
      if (typeof rec !== 'object' || rec === null) {
        errors[`recommendations[${i}]`] = 'must be an object';
        continue;
      }
      const recommendation = rec as Record<string, unknown>;
      for (const field of REQUIRED_REC_FIELDS) {
        if (typeof recommendation[field] !== 'string' || !(recommendation[field] as string).trim()) {
          errors[`recommendations[${i}].${field}`] = `${field} is required`;
        }
      }
    }
  }

  const VALID_BASIS: CustomQuestionBasis[] = ['FACT', 'INFERENCE', 'ASSUMPTION', 'SUGGESTED_ACTION', 'INSUFFICIENT_EVIDENCE'];
  if (!Array.isArray(r.customQuestionAnswers)) {
    errors.customQuestionAnswers = 'customQuestionAnswers must be an array (empty if no questions were submitted)';
  } else {
    for (const [i, a] of r.customQuestionAnswers.entries()) {
      if (typeof a !== 'object' || a === null) {
        errors[`customQuestionAnswers[${i}]`] = 'must be an object';
        continue;
      }
      const item = a as Record<string, unknown>;
      if (typeof item.question !== 'string' || !item.question.trim()) {
        errors[`customQuestionAnswers[${i}].question`] = 'question is required';
      }
      if (typeof item.answer !== 'string' || !item.answer.trim()) {
        errors[`customQuestionAnswers[${i}].answer`] = 'answer is required';
      }
      if (typeof item.basis !== 'string' || !VALID_BASIS.includes(item.basis as CustomQuestionBasis)) {
        errors[`customQuestionAnswers[${i}].basis`] = `basis must be one of: ${VALID_BASIS.join(', ')}`;
      }
      if (item.nextStep !== undefined && (typeof item.nextStep !== 'string' || !item.nextStep.trim())) errors[`customQuestionAnswers[${i}].nextStep`] = 'A next step must be text.';
      if (item.evidence !== undefined && (!Array.isArray(item.evidence) || !item.evidence.length || item.evidence.length > 6 || item.evidence.some(entry =>
        !entry || typeof entry.sourceId !== 'string' || typeof entry.passage !== 'string'))) errors[`customQuestionAnswers[${i}].evidence`] = 'Evidence must cite up to six source passages.';
    }
  }

  if (typeof r.evidenceSourceCount !== 'number') {
    errors.evidenceSourceCount = 'evidenceSourceCount must be a number';
  }
  if (typeof r.rejectedSourceCount !== 'number') {
    errors.rejectedSourceCount = 'rejectedSourceCount must be a number';
  }
  if (typeof r.droppedRecommendationsCount !== 'number') {
    errors.droppedRecommendationsCount = 'droppedRecommendationsCount must be a number';
  }

  if (r.evidenceSources !== undefined) {
    if (!Array.isArray(r.evidenceSources)) {
      errors.evidenceSources = 'evidenceSources must be an array';
    } else {
      const ids = new Set<string>();
      for (const [index, source] of r.evidenceSources.entries()) {
        const key = `evidenceSources[${index}]`;
        if (!source || typeof source !== 'object' || typeof source.sourceId !== 'string' ||
            !/^S[1-9]\d*$/.test(source.sourceId) || ids.has(source.sourceId) ||
            typeof source.title !== 'string' || typeof source.passage !== 'string' ||
            source.passage.trim().length < 25 || typeof source.fetchedAt !== 'string' ||
            !Number.isFinite(Date.parse(source.fetchedAt)) || !isHttpReference(source.sourceUrl)) {
          errors[key] = 'Source must have a unique ID, web URL, passage and retrieval timestamp';
          continue;
        }
        ids.add(source.sourceId);
        const contact = source.contact;
        if (contact !== undefined && (!contact ||
            ['organisation', 'role', 'location', 'channel', 'ask'].some(field => typeof contact[field] !== 'string' || !contact[field].trim()) ||
            (contact.email !== undefined && (typeof contact.email !== 'string' || !/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(contact.email))))) {
          errors[`${key}.contact`] = 'A contact must identify an organisation, public channel and proposed request.';
        }
      }
    }
  }
  if (r.competitorPrices !== undefined && (!Array.isArray(r.competitorPrices) || r.competitorPrices.some(row =>
    !row || typeof row.brand !== 'string' || !row.brand.trim() || typeof row.product !== 'string' || !row.product.trim() ||
    !Number.isFinite(row.amount) || row.amount <= 0 || typeof row.from !== 'boolean' ||
    typeof row.productSourceId !== 'string' || (row.storeSourceId !== undefined && typeof row.storeSourceId !== 'string')))) {
    errors.competitorPrices = 'Price rows require verified evidence and a positive amount.';
  }
  if (r.evidenceGaps !== undefined && (!Array.isArray(r.evidenceGaps) || !r.evidenceGaps.length || r.evidenceGaps.length > 15 ||
      r.evidenceGaps.some(gap => !gap || typeof gap.topic !== 'string' || !gap.topic.trim() || gap.topic.length > 350 ||
        typeof gap.nextStep !== 'string' || !gap.nextStep.trim() || gap.nextStep.length > 600))) {
    errors.evidenceGaps = 'Each evidence gap requires a topic and a concrete next step.';
  }
  if (r.businessPlaybook !== undefined) {
    const plan = r.businessPlaybook as BusinessPlaybook | null;
    if (!plan || typeof plan.topic !== 'string' || !plan.topic.trim() || typeof plan.geography !== 'string' ||
        !Array.isArray(plan.sections) || plan.sections.length !== PLAYBOOK_SECTIONS.length ||
        plan.sections.some((section, index) => !section || section.id !== PLAYBOOK_SECTIONS[index] ||
          typeof section.title !== 'string' || !section.title.trim() || !['complete', 'partial', 'insufficient', 'not_applicable'].includes(section.status) ||
          !isStringArray(section.points) || section.points.length < 2 || section.points.some(point => !point.trim()) ||
          !isStringArray(section.sourceIds)) ||
        (plan.contactSourceIds !== undefined && !isStringArray(plan.contactSourceIds)) ||
        (plan.decisionAnswers !== undefined && (!Array.isArray(plan.decisionAnswers) || plan.decisionAnswers.length !== 4 ||
          plan.decisionAnswers.some(row => !row || typeof row.question !== 'string' || typeof row.answer !== 'string' ||
            !['Verified evidence', 'Suggested action', 'Evidence gap'].includes(row.basis) || !isStringArray(row.sourceIds)))) ||
        !Array.isArray(plan.roadmap) || plan.roadmap.length !== 7 || plan.roadmap.some((step, index) =>
          !step || step.stage !== index || [step.title, step.work, step.gate].some(text => typeof text !== 'string' || !text.trim()))) {
      errors.businessPlaybook = 'The business plan requires all coverage sections and stages 0–6.';
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, value: input as unknown as ReportJson };
}

function isHttpReference(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function validateReportCompleteness(
  report: ReportJson,
  submitted: readonly { question: string }[],
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (report.qcPassed === false) errors.qcPassed = 'The workflow rejected this report';
  const sources = new Map((report.evidenceSources ?? []).map(source => [source.sourceId, source]));
  const cited = new Set<string>();
  const supports = (sourceId: string | undefined, passage: string, expectedUrl?: string | null) => {
    const source = sourceId ? sources.get(sourceId) : undefined;
    if (!source || passage.length < 25 || !source.passage.includes(passage) ||
        (expectedUrl !== undefined && source.sourceUrl !== expectedUrl)) return false;
    cited.add(source.sourceId);
    return true;
  };
  if (report.customQuestionAnswers.length !== submitted.length) {
    errors.customQuestionAnswers = 'Every submitted question must have exactly one disposition';
  }
  for (const [index, answer] of report.customQuestionAnswers.entries()) {
    if (answer.question !== submitted[index]?.question ||
        (report.evidenceSources !== undefined && answer.questionId !== `Q${index + 1}`) ||
        (answer.basis === 'SUGGESTED_ACTION' && (answer.sourceId || answer.evidence?.length)) ||
        (answer.basis !== 'INSUFFICIENT_EVIDENCE' && answer.basis !== 'SUGGESTED_ACTION' && (answer.evidence?.length
          ? !answer.evidence.every(item => supports(item.sourceId, item.passage))
          : !supports(answer.sourceId, answer.answer)))) {
      errors[`customQuestionAnswers[${index}]`] = 'Question identity or evidence passage does not match';
    }
  }
  for (const [index, finding] of report.findings.entries()) {
    if (finding.tag !== 'ASSUMPTION' && (!finding.sourceUrl ||
        !supports(finding.sourceId, finding.claim, finding.sourceUrl))) {
      errors[`findings[${index}]`] = 'Finding does not match its cited source passage';
    }
  }
  const findingReferences = new Set(report.findings.filter(finding => finding.sourceId && finding.tag !== 'ASSUMPTION')
    .map(finding => `${finding.sourceId}: ${finding.claim}`));
  for (const [index, recommendation] of report.recommendations.entries()) {
    if (!findingReferences.has(recommendation.evidence)) {
      errors[`recommendations[${index}]`] = 'Proposed action must reference a sourced finding';
    }
  }
  for (const [index, row] of (report.competitorPrices ?? []).entries()) {
    const offer = sources.get(row.productSourceId);
    const store = row.storeSourceId ? sources.get(row.storeSourceId) : undefined;
    const info = offer?.market;
    const samePublisher = offer && store && store.market?.kind === 'store' &&
      new URL(offer.sourceUrl).hostname.replace(/^www\./, '') === new URL(store.sourceUrl).hostname.replace(/^www\./, '');
    if (info?.kind !== 'product' || info.brand !== row.brand || info.product !== row.product ||
        info.amount !== row.amount || info.from !== row.from || !cited.has(row.productSourceId) ||
        (row.storeSourceId && (!samePublisher || !cited.has(row.storeSourceId)))) {
      errors[`competitorPrices[${index}]`] = 'Price and local presence must match their cited first-party sources.';
    }
  }
  for (const section of report.businessPlaybook?.sections ?? []) {
    for (const id of section.sourceIds) {
      const source = sources.get(id);
      if (!source || (!cited.has(id) && !source.title.startsWith('Verified resource · '))) {
        errors[`businessPlaybook.${section.id}`] = 'Section citations must point to verified evidence.';
      } else cited.add(id);
    }
  }
  for (const id of report.businessPlaybook?.contactSourceIds ?? []) {
    if (!sources.get(id)?.contact || !cited.has(id)) errors.businessContacts = 'Contact leads must cite the validated public contact source.';
  }
  for (const row of report.businessPlaybook?.decisionAnswers ?? []) {
    if ((row.basis === 'Verified evidence' && !row.sourceIds.length) || row.sourceIds.some(id => !cited.has(id))) {
      errors.decisionAnswers = 'Decision answers must use cited evidence for factual claims.';
    }
  }
  if (sources.size !== report.evidenceSourceCount || cited.size !== sources.size) {
    errors.evidenceSources = 'Source count must match the sources cited in findings and answers';
  }
  if (report.insufficientEvidence !== (cited.size === 0) || (cited.size === 0 && report.recommendations.length)) {
    errors.insufficientEvidence = 'Report coverage does not match the validated evidence';
  }
  if (report.insufficientEvidence && (!report.evidenceGaps?.length || !report.businessPlaybook?.roadmap.length ||
      report.findings.length > 0 || Object.values(report.swot).some(items => items.length > 0))) {
    errors.insufficientEvidence = 'A report without sources must provide evidence gaps and a roadmap without findings.';
  }
  return errors;
}
