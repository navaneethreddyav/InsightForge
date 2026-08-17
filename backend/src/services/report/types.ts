// Shape of the structured report payload the n8n pipeline's "Quality
// Controller" node produces (see n8n/workflows/insightforge-pipeline.json,
// nodes "Assemble Report JSON" / "Quality Controller"). This is what the
// `result` internal-callback payload now carries (Phase 4) instead of a
// pre-rendered `reportHtml` string -- see docs/decisions.md "Phase 4" entry.

export type FindingTag = 'FACT' | 'INFERENCE' | 'ASSUMPTION';

export interface ReportFinding {
  claim: string;
  tag: FindingTag;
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

export type CustomQuestionBasis = 'FACT' | 'INFERENCE' | 'ASSUMPTION' | 'INSUFFICIENT_EVIDENCE';

export interface CustomQuestionAnswer {
  question: string;
  answer: string;
  basis: CustomQuestionBasis;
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

  const VALID_BASIS: CustomQuestionBasis[] = ['FACT', 'INFERENCE', 'ASSUMPTION', 'INSUFFICIENT_EVIDENCE'];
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

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, value: input as unknown as ReportJson };
}
