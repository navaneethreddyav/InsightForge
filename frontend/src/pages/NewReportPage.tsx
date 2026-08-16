import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, createReport, isValidationFailedBody } from '../api/client';
import {
  validateNewReportForm,
  MAX_CUSTOM_QUESTIONS,
  MAX_CUSTOM_QUESTION_LENGTH,
  MAX_CUSTOM_ANSWER_LENGTH,
  type NewReportFormValues,
} from '../validation';

const initialValues: NewReportFormValues = {
  businessName: '',
  industry: '',
  location: '',
  recipientEmail: '',
  websiteUrl: '',
  competitors: [],
  targetMarketDescription: '',
  customQuestions: [],
};

const inputClass =
  'mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 shadow-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500';
const errorInputClass =
  'mt-1 block w-full rounded-md border border-red-400 px-3 py-2 text-slate-900 shadow-sm outline-none focus:border-red-500 focus:ring-2 focus:ring-red-500';
const labelClass = 'block text-sm font-medium text-slate-800';
const errorTextClass = 'mt-1 text-sm text-red-600';

export default function NewReportPage() {
  const navigate = useNavigate();
  const [values, setValues] = useState<NewReportFormValues>(initialValues);
  const [competitorDraft, setCompetitorDraft] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function setField<K extends keyof NewReportFormValues>(key: K, value: NewReportFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  function addCompetitor() {
    const trimmed = competitorDraft.trim();
    if (!trimmed) return;
    if (values.competitors.includes(trimmed)) {
      setCompetitorDraft('');
      return;
    }
    setField('competitors', [...values.competitors, trimmed]);
    setCompetitorDraft('');
  }

  function removeCompetitor(name: string) {
    setField(
      'competitors',
      values.competitors.filter((c) => c !== name),
    );
  }

  function handleCompetitorKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addCompetitor();
    }
  }

  function addCustomQuestion() {
    if (values.customQuestions.length >= MAX_CUSTOM_QUESTIONS) return;
    setField('customQuestions', [...values.customQuestions, { question: '', answer: '' }]);
  }

  function removeCustomQuestion(index: number) {
    setField(
      'customQuestions',
      values.customQuestions.filter((_, i) => i !== index),
    );
  }

  function updateCustomQuestion(index: number, field: 'question' | 'answer', value: string) {
    setField(
      'customQuestions',
      values.customQuestions.map((cq, i) => (i === index ? { ...cq, [field]: value } : cq)),
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitError(null);

    const clientErrors = validateNewReportForm(values);
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      return;
    }
    setErrors({});
    setSubmitting(true);

    // Drop pairs the user added but never filled in (empty question + empty
    // answer) rather than erroring on them -- validation above already
    // caught the "answer with no question" case, so anything left with an
    // empty question here is safe to silently omit.
    const cleanedCustomQuestions = values.customQuestions
      .map((cq) => ({ question: cq.question.trim(), answer: cq.answer.trim() }))
      .filter((cq) => cq.question.length > 0);

    try {
      const job = await createReport({
        businessName: values.businessName.trim(),
        industry: values.industry.trim(),
        location: values.location.trim(),
        recipientEmail: values.recipientEmail.trim(),
        websiteUrl: values.websiteUrl.trim() || undefined,
        competitors: values.competitors,
        targetMarketDescription: values.targetMarketDescription.trim() || undefined,
        customQuestions: cleanedCustomQuestions.length > 0 ? cleanedCustomQuestions : undefined,
      });
      navigate(`/reports/${job.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 400 && isValidationFailedBody(err.body)) {
        setErrors(err.body.fields);
      } else if (err instanceof ApiError) {
        setSubmitError(err.message);
      } else {
        setSubmitError('Could not reach the server. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <h1 className="text-2xl font-semibold text-slate-900">New Business Report</h1>
      <p className="mt-1 text-slate-600">
        Tell us about the business and we&rsquo;ll research it, synthesize findings with a local
        AI model, and generate a downloadable report.
      </p>

      <form className="mt-6 space-y-6" onSubmit={handleSubmit} noValidate>
        <div>
          <label htmlFor="businessName" className={labelClass}>
            Business name <span aria-hidden="true">*</span>
            <span className="sr-only">(required)</span>
          </label>
          <input
            id="businessName"
            name="businessName"
            type="text"
            autoComplete="organization"
            value={values.businessName}
            onChange={(e) => setField('businessName', e.target.value)}
            className={errors.businessName ? errorInputClass : inputClass}
            aria-invalid={Boolean(errors.businessName)}
            aria-describedby={errors.businessName ? 'businessName-error' : undefined}
          />
          {errors.businessName && (
            <p id="businessName-error" className={errorTextClass} role="alert">
              {errors.businessName}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="industry" className={labelClass}>
            Industry <span aria-hidden="true">*</span>
            <span className="sr-only">(required)</span>
          </label>
          <input
            id="industry"
            name="industry"
            type="text"
            placeholder="e.g. Coffee shop, SaaS, Retail"
            value={values.industry}
            onChange={(e) => setField('industry', e.target.value)}
            className={errors.industry ? errorInputClass : inputClass}
            aria-invalid={Boolean(errors.industry)}
            aria-describedby={errors.industry ? 'industry-error' : undefined}
          />
          {errors.industry && (
            <p id="industry-error" className={errorTextClass} role="alert">
              {errors.industry}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="location" className={labelClass}>
            Location <span aria-hidden="true">*</span>
            <span className="sr-only">(required)</span>
          </label>
          <input
            id="location"
            name="location"
            type="text"
            placeholder="e.g. Bengaluru, India"
            autoComplete="address-level2"
            value={values.location}
            onChange={(e) => setField('location', e.target.value)}
            className={errors.location ? errorInputClass : inputClass}
            aria-invalid={Boolean(errors.location)}
            aria-describedby={errors.location ? 'location-error' : undefined}
          />
          {errors.location && (
            <p id="location-error" className={errorTextClass} role="alert">
              {errors.location}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="recipientEmail" className={labelClass}>
            Recipient email <span aria-hidden="true">*</span>
            <span className="sr-only">(required)</span>
          </label>
          <input
            id="recipientEmail"
            name="recipientEmail"
            type="email"
            inputMode="email"
            autoComplete="email"
            value={values.recipientEmail}
            onChange={(e) => setField('recipientEmail', e.target.value)}
            className={errors.recipientEmail ? errorInputClass : inputClass}
            aria-invalid={Boolean(errors.recipientEmail)}
            aria-describedby={errors.recipientEmail ? 'recipientEmail-error' : undefined}
          />
          {errors.recipientEmail && (
            <p id="recipientEmail-error" className={errorTextClass} role="alert">
              {errors.recipientEmail}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="websiteUrl" className={labelClass}>
            Website URL <span className="font-normal text-slate-500">(optional)</span>
          </label>
          <input
            id="websiteUrl"
            name="websiteUrl"
            type="url"
            inputMode="url"
            placeholder="https://example.com"
            autoComplete="url"
            value={values.websiteUrl}
            onChange={(e) => setField('websiteUrl', e.target.value)}
            className={errors.websiteUrl ? errorInputClass : inputClass}
            aria-invalid={Boolean(errors.websiteUrl)}
            aria-describedby={errors.websiteUrl ? 'websiteUrl-error' : undefined}
          />
          {errors.websiteUrl && (
            <p id="websiteUrl-error" className={errorTextClass} role="alert">
              {errors.websiteUrl}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="competitorDraft" className={labelClass}>
            Known competitors <span className="font-normal text-slate-500">(optional)</span>
          </label>
          <div className="mt-1 flex gap-2">
            <input
              id="competitorDraft"
              name="competitorDraft"
              type="text"
              placeholder="Type a competitor name and press Enter"
              value={competitorDraft}
              onChange={(e) => setCompetitorDraft(e.target.value)}
              onKeyDown={handleCompetitorKeyDown}
              className={inputClass}
              aria-describedby="competitorDraft-help"
            />
            <button
              type="button"
              onClick={addCompetitor}
              className="shrink-0 rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 outline-none hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
            >
              Add
            </button>
          </div>
          <p id="competitorDraft-help" className="mt-1 text-xs text-slate-500">
            Press Enter or comma to add. Add as many as you like.
          </p>
          {values.competitors.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-2" aria-label="Added competitors">
              {values.competitors.map((c) => (
                <li
                  key={c}
                  className="flex items-center gap-1 rounded-full bg-slate-200 py-1 pl-3 pr-1 text-sm text-slate-800"
                >
                  {c}
                  <button
                    type="button"
                    onClick={() => removeCompetitor(c)}
                    aria-label={`Remove competitor ${c}`}
                    className="rounded-full px-2 py-0.5 text-slate-600 outline-none hover:bg-slate-300 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    &times;
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <label htmlFor="targetMarketDescription" className={labelClass}>
            Target market description{' '}
            <span className="font-normal text-slate-500">(optional)</span>
          </label>
          <textarea
            id="targetMarketDescription"
            name="targetMarketDescription"
            rows={4}
            placeholder="Who are your customers? Any context that would help research and strategy."
            value={values.targetMarketDescription}
            onChange={(e) => setField('targetMarketDescription', e.target.value)}
            className={inputClass}
          />
        </div>

        <div>
          <div className="flex items-baseline justify-between gap-2">
            <label className={labelClass} id="customQuestions-label">
              Custom Questions <span className="font-normal text-slate-500">(optional)</span>
            </label>
            <span className="text-xs text-slate-500" aria-live="polite">
              {values.customQuestions.length} / {MAX_CUSTOM_QUESTIONS} questions
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Ask anything you&rsquo;d like the report to cover. Leave an answer blank and
            we&rsquo;ll try to research it.
          </p>
          {errors.customQuestions && (
            <p className={errorTextClass} role="alert">
              {errors.customQuestions}
            </p>
          )}

          {values.customQuestions.length > 0 && (
            <div className="mt-3 space-y-4" aria-labelledby="customQuestions-label">
              {values.customQuestions.map((cq, i) => {
                const questionError = errors[`customQuestions.${i}.question`];
                const answerError = errors[`customQuestions.${i}.answer`];
                const questionId = `customQuestion-${i}-question`;
                const answerId = `customQuestion-${i}-answer`;
                return (
                  <div key={i} className="relative rounded-md border border-slate-300 p-3 pr-10">
                    <button
                      type="button"
                      onClick={() => removeCustomQuestion(i)}
                      aria-label={`Remove question ${i + 1}`}
                      className="absolute right-2 top-2 rounded-full px-2 py-0.5 text-slate-600 outline-none hover:bg-slate-300 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      &times;
                    </button>

                    <label htmlFor={questionId} className={labelClass}>
                      Question {i + 1} <span aria-hidden="true">*</span>
                      <span className="sr-only">(required)</span>
                    </label>
                    <input
                      id={questionId}
                      name={questionId}
                      type="text"
                      maxLength={MAX_CUSTOM_QUESTION_LENGTH}
                      placeholder="e.g. What is our biggest opportunity this quarter?"
                      value={cq.question}
                      onChange={(e) => updateCustomQuestion(i, 'question', e.target.value)}
                      className={questionError ? errorInputClass : inputClass}
                      aria-invalid={Boolean(questionError)}
                      aria-describedby={questionError ? `${questionId}-error` : undefined}
                    />
                    {questionError && (
                      <p id={`${questionId}-error`} className={errorTextClass} role="alert">
                        {questionError}
                      </p>
                    )}

                    <label htmlFor={answerId} className={`${labelClass} mt-3`}>
                      Your answer{' '}
                      <span className="font-normal text-slate-500">
                        (optional — if you don&rsquo;t know, leave blank and we&rsquo;ll try to
                        research it)
                      </span>
                    </label>
                    <textarea
                      id={answerId}
                      name={answerId}
                      rows={2}
                      maxLength={MAX_CUSTOM_ANSWER_LENGTH}
                      value={cq.answer}
                      onChange={(e) => updateCustomQuestion(i, 'answer', e.target.value)}
                      className={answerError ? errorInputClass : inputClass}
                      aria-invalid={Boolean(answerError)}
                      aria-describedby={answerError ? `${answerId}-error` : undefined}
                    />
                    {answerError && (
                      <p id={`${answerId}-error`} className={errorTextClass} role="alert">
                        {answerError}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {values.customQuestions.length < MAX_CUSTOM_QUESTIONS && (
            <button
              type="button"
              onClick={addCustomQuestion}
              className="mt-3 shrink-0 rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 outline-none hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
            >
              Add question
            </button>
          )}
        </div>

        {submitError && (
          <div
            role="alert"
            className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {submitError}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-md bg-indigo-600 px-4 py-2 font-medium text-white outline-none hover:bg-indigo-700 focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? 'Submitting…' : 'Generate Report'}
        </button>
      </form>
    </div>
  );
}
