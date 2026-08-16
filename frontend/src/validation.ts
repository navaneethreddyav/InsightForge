// Client-side validation mirroring backend/src/services/validation.ts.
//
// This exists purely for UX (instant feedback, no round trip for obvious
// mistakes). It is NOT a security boundary -- the backend re-validates
// every field independently and is the actual source of truth. A bypass of
// this validation (e.g. a raw fetch with a malformed payload) must still be
// rejected server-side with the 400 shape documented in
// docs/api-contract.md; that's verified separately, not enforced here.

export interface CustomQuestionValue {
  question: string;
  answer: string;
}

export interface NewReportFormValues {
  businessName: string;
  industry: string;
  location: string;
  recipientEmail: string;
  websiteUrl: string;
  competitors: string[];
  targetMarketDescription: string;
  customQuestions: CustomQuestionValue[];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MAX_CUSTOM_QUESTIONS = 10;
export const MAX_CUSTOM_QUESTION_LENGTH = 300;
export const MAX_CUSTOM_ANSWER_LENGTH = 1000;

export function validateNewReportForm(
  values: NewReportFormValues,
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!values.businessName.trim()) {
    errors.businessName = 'Business name is required.';
  }
  if (!values.industry.trim()) {
    errors.industry = 'Industry is required.';
  }
  if (!values.location.trim()) {
    errors.location = 'Location is required.';
  }
  if (!values.recipientEmail.trim()) {
    errors.recipientEmail = 'Recipient email is required.';
  } else if (!EMAIL_RE.test(values.recipientEmail.trim())) {
    errors.recipientEmail = 'Enter a valid email address.';
  }

  if (values.websiteUrl.trim()) {
    try {
      const parsed = new URL(values.websiteUrl.trim());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        errors.websiteUrl = 'Website URL must start with http:// or https://.';
      }
    } catch {
      errors.websiteUrl = 'Enter a valid URL (e.g. https://example.com).';
    }
  }

  if (values.customQuestions.length > MAX_CUSTOM_QUESTIONS) {
    errors.customQuestions = `You can add up to ${MAX_CUSTOM_QUESTIONS} custom questions.`;
  }

  values.customQuestions.forEach((cq, i) => {
    const question = cq.question.trim();
    const answer = cq.answer.trim();

    if (!question) {
      // A pair that's still fully empty (added but never touched) is not an
      // error -- it gets silently dropped on submit. But an answer without a
      // question is an incomplete entry and must be flagged.
      if (answer) {
        errors[`customQuestions.${i}.question`] = 'Add a question, or remove this pair.';
      }
      return;
    }

    if (question.length > MAX_CUSTOM_QUESTION_LENGTH) {
      errors[`customQuestions.${i}.question`] =
        `Question must be ${MAX_CUSTOM_QUESTION_LENGTH} characters or fewer.`;
    }
    if (answer.length > MAX_CUSTOM_ANSWER_LENGTH) {
      errors[`customQuestions.${i}.answer`] =
        `Answer must be ${MAX_CUSTOM_ANSWER_LENGTH} characters or fewer.`;
    }
  });

  return errors;
}
