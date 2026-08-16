export interface CustomQuestion {
  question: string;
  answer: string;
}

export interface CreateReportInput {
  businessName: string;
  industry: string;
  location: string;
  recipientEmail: string;
  websiteUrl?: string | null;
  competitors?: string[];
  targetMarketDescription?: string | null;
  customQuestions?: CustomQuestion[];
}

const MAX_CUSTOM_QUESTIONS = 10;
const MAX_QUESTION_LENGTH = 300;
const MAX_ANSWER_LENGTH = 1000;

export interface FieldErrors {
  [field: string]: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

/**
 * Validates a raw JSON body for POST /api/reports. Returns either the
 * cleaned, typed input or a map of field -> error message. This is real
 * validation (not a stub) -- it doesn't depend on any of the AI/n8n
 * integrations that are stubbed elsewhere in Phase 1.
 */
export function validateCreateReportInput(
  body: unknown,
): { ok: true; value: CreateReportInput } | { ok: false; errors: FieldErrors } {
  const errors: FieldErrors = {};

  if (typeof body !== 'object' || body === null) {
    return { ok: false, errors: { _root: 'Request body must be a JSON object' } };
  }
  const b = body as Record<string, unknown>;

  if (!isNonEmptyString(b.businessName)) {
    errors.businessName = 'businessName is required and must be a non-empty string';
  }
  if (!isNonEmptyString(b.industry)) {
    errors.industry = 'industry is required and must be a non-empty string';
  }
  if (!isNonEmptyString(b.location)) {
    errors.location = 'location is required and must be a non-empty string';
  }
  if (!isNonEmptyString(b.recipientEmail)) {
    errors.recipientEmail = 'recipientEmail is required and must be a non-empty string';
  } else if (!EMAIL_RE.test(b.recipientEmail.trim())) {
    errors.recipientEmail = 'recipientEmail must be a valid email address';
  }

  let websiteUrl: string | null = null;
  if (b.websiteUrl !== undefined && b.websiteUrl !== null && b.websiteUrl !== '') {
    if (typeof b.websiteUrl !== 'string') {
      errors.websiteUrl = 'websiteUrl must be a string';
    } else {
      try {
        const parsed = new URL(b.websiteUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          errors.websiteUrl = 'websiteUrl must use http or https';
        } else {
          websiteUrl = b.websiteUrl;
        }
      } catch {
        errors.websiteUrl = 'websiteUrl must be a valid URL';
      }
    }
  }

  let competitors: string[] = [];
  if (b.competitors !== undefined && b.competitors !== null) {
    if (!Array.isArray(b.competitors) || b.competitors.some((c) => typeof c !== 'string')) {
      errors.competitors = 'competitors must be an array of strings';
    } else {
      competitors = b.competitors as string[];
    }
  }

  let targetMarketDescription: string | null = null;
  if (
    b.targetMarketDescription !== undefined &&
    b.targetMarketDescription !== null &&
    b.targetMarketDescription !== ''
  ) {
    if (typeof b.targetMarketDescription !== 'string') {
      errors.targetMarketDescription = 'targetMarketDescription must be a string';
    } else {
      targetMarketDescription = b.targetMarketDescription;
    }
  }

  let customQuestions: CustomQuestion[] = [];
  if (b.customQuestions !== undefined && b.customQuestions !== null) {
    if (!Array.isArray(b.customQuestions)) {
      errors.customQuestions = 'customQuestions must be an array';
    } else if (b.customQuestions.length > MAX_CUSTOM_QUESTIONS) {
      errors.customQuestions = `customQuestions must contain at most ${MAX_CUSTOM_QUESTIONS} items`;
    } else {
      const cleaned: CustomQuestion[] = [];
      b.customQuestions.forEach((raw, i) => {
        if (typeof raw !== 'object' || raw === null) {
          errors[`customQuestions[${i}]`] = 'must be an object with question/answer';
          return;
        }
        const item = raw as Record<string, unknown>;
        if (!isNonEmptyString(item.question)) {
          errors[`customQuestions[${i}].question`] = 'question is required and must be a non-empty string';
        } else if (item.question.trim().length > MAX_QUESTION_LENGTH) {
          errors[`customQuestions[${i}].question`] = `question must be at most ${MAX_QUESTION_LENGTH} characters`;
        }
        let answer = '';
        if (item.answer !== undefined && item.answer !== null && item.answer !== '') {
          if (typeof item.answer !== 'string') {
            errors[`customQuestions[${i}].answer`] = 'answer must be a string';
          } else if (item.answer.trim().length > MAX_ANSWER_LENGTH) {
            errors[`customQuestions[${i}].answer`] = `answer must be at most ${MAX_ANSWER_LENGTH} characters`;
          } else {
            answer = item.answer.trim();
          }
        }
        if (isNonEmptyString(item.question) && item.question.trim().length <= MAX_QUESTION_LENGTH) {
          cleaned.push({ question: item.question.trim(), answer });
        }
      });
      customQuestions = cleaned;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      businessName: (b.businessName as string).trim(),
      industry: (b.industry as string).trim(),
      location: (b.location as string).trim(),
      recipientEmail: (b.recipientEmail as string).trim(),
      websiteUrl,
      competitors,
      targetMarketDescription,
      customQuestions,
    },
  };
}
