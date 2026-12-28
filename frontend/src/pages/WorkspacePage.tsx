import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CoreApiError, coreRequest } from '../api/core';
import { suggestPublicSearch, suggestQuestionSearches } from '../api/searchTerms';
import { PublicSourceSearch } from './PublicSourceSearch';

interface Workspace { id: string; name: string; role: string }
interface Account { email: string }
interface Business {
  id: string;
  revision: number;
  profile: { name: string; location: string; objectives: string; industry: string; stage: string; audience: string };
}
interface Job { id: string; status: string; failure_code?: string; report?: { report_id: string; version_id: string; export_status: string; partial?: boolean;
  email_status?: 'pending' | 'sending' | 'sent' | 'failed' | 'unconfirmed' | null } }
interface JobRow extends Job { objective: string; created_at: string }
interface Reference { sourceUrl: string; title: string; passage: string }
interface ResearchContract {
  'x-public-search-enabled'?: boolean;
  paths?: Record<string, {
    post?: { requestBody?: { content?: Record<string, {
      schema?: { properties?: { scope?: { properties?: { references?: unknown; publicSearchQueries?: unknown; publicQuestionSearches?: unknown } } } }
    }> } };
  }>;
}
interface ReportVersion {
  document: {
    businessName: string; executiveSummary: string;
    evidenceGaps?: { topic: string; nextStep: string }[];
    findings: { claim: string; sourceId?: string }[];
    customQuestionAnswers: { questionId?: string; question: string; answer: string; sourceId?: string; basis?: string;
      evidence?: { sourceId: string }[]; nextStep?: string }[];
    competitorPrices?: { brand: string; product: string; amount: number; from: boolean; productSourceId: string; storeSourceId?: string }[];
    recommendations?: { observation: string; evidence: string; interpretation: string; action: string; measurement: string }[];
    businessPlaybook?: {
      topic: string; geography: string;
      sections: { id: string; title: string; status: 'complete' | 'partial' | 'insufficient' | 'not_applicable'; points: string[]; sourceIds: string[] }[];
      roadmap: { stage: number; title: string; work: string; gate: string }[];
      contactSourceIds?: string[];
      decisionAnswers?: { question: string; answer: string; basis: string; sourceIds: string[] }[];
    };
    evidenceSources?: { sourceId: string; title: string; sourceUrl: string; fetchedAt: string; passage: string;
      contact?: { organisation: string; role: string; location: string; channel: string; email?: string; ask: string } }[];
  };
  export_status: string;
}

const action = 'forge-button';
const secondary = 'forge-secondary';
const panel = 'forge-panel';
const field = 'forge-field';

function message(error: unknown) { return error instanceof Error ? error.message : 'Something went wrong.'; }
function ErrorNotice({ text }: { text: string }) {
  return text ? <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{text}</p> : null;
}
function statusText(value: string) { return value.replaceAll('_', ' '); }
const terminal = new Set(['cancelled', 'failed', 'complete']);
const reviewerDemo = import.meta.env.VITE_INSIGHTFORGE_REVIEWER === 'true';

export function WorkspacePage() {
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [selected, setSelected] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const workspace = workspaces.find(item => item.id === selected);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const me = await coreRequest<Account>('/me', { signal: controller.signal });
        const result = await coreRequest<{ items: Workspace[] }>('/orgs', { signal: controller.signal });
        setAccount(me);
        setWorkspaces(result.items);
      } catch (failure) {
        if (controller.signal.aborted) return;
        if (!(failure instanceof CoreApiError && failure.status === 401)) setError(message(failure));
        setAccount(null);
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  async function saveWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const editing = renaming ? workspace : undefined;
    setBusy(true);
    setError('');
    try {
      const org = await coreRequest<Workspace>(editing ? `/orgs/${editing.id}` : '/orgs', {
        method: editing ? 'PATCH' : 'POST', body: JSON.stringify({ name: new FormData(form).get('name') }),
      });
      setWorkspaces(current => editing ? current.map(item => item.id === org.id ? org : item) : [...current, org]);
      setSelected(org.id);
      setRenaming(false);
      form.reset();
    } catch (failure) { setError(message(failure)); } finally { setBusy(false); }
  }

  async function logout() {
    try {
      await coreRequest('/auth/logout', { method: 'POST' });
      setAccount(null);
      setWorkspaces([]);
      setSelected('');
      setRenaming(false);
    } catch (failure) { setError(message(failure)); }
  }

  return <div className="space-y-6">
    <header className="forge-hero flex flex-wrap items-end justify-between gap-5">
      <div>
        <h1>Research workspace</h1>
        <p className="mt-3 max-w-xl text-sm text-emerald-50/90 sm:text-base">Turn a business question into a sourced report with provider contacts and a launch roadmap.</p>
      </div>
      {account && <button className={secondary} onClick={() => void logout()}>Sign out</button>}
      {account === null && <a className={action} href="/api/v1/auth/login">Sign in</a>}
    </header>
    <ErrorNotice text={error} />
    {account === undefined && <p role="status">Loading workspace…</p>}
    {account && <>
      <div className={panel + ' flex flex-wrap items-end gap-4'}>
        {workspaces.length > 0 && <label className="min-w-0 flex-1 basis-56 text-sm">Workspace
          <select className={field} value={selected} disabled={busy} onChange={event => {
            setSelected(event.target.value);
            setRenaming(false);
            setError('');
          }}>
            <option value="">Choose a workspace</option>
            {workspaces.map(org => <option key={org.id} value={org.id}>{org.name}</option>)}
          </select>
        </label>}
        <form key={renaming ? workspace?.id : 'new-workspace'} className="flex flex-wrap items-end gap-2" onSubmit={event => void saveWorkspace(event)}>
          <label className="text-sm">{renaming ? 'Workspace name' : 'New workspace name'}
            <input className={field} name="name" required maxLength={160} defaultValue={renaming ? workspace?.name : ''} disabled={busy} />
          </label>
          <button className={secondary} disabled={busy}>{renaming ? 'Save workspace name' : 'Create workspace'}</button>
          {renaming && <button className={secondary} type="button" disabled={busy} onClick={() => setRenaming(false)}>Cancel rename</button>}
        </form>
        {!renaming && workspace?.role === 'owner' && <button className={secondary} type="button" disabled={busy} onClick={() => setRenaming(true)}>Rename workspace</button>}
      </div>
      {workspace ? <WorkspaceResearch key={workspace.id} org={workspace.id} role={workspace.role} />
        : <p className="text-sm text-slate-700">Choose or create a workspace to manage businesses and start research.</p>}
    </>}
  </div>;
}

function WorkspaceResearch({ org, role }: { org: string; role: string }) {
  const base = '/orgs/' + org;
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [business, setBusiness] = useState('');
  const [profileEditor, setProfileEditor] = useState<'create' | 'edit' | null>(null);
  const [objective, setObjective] = useState('');
  const [geography, setGeography] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [questions, setQuestions] = useState<string[]>(['']);
  const [references, setReferences] = useState<Reference[]>([]);
  const [error, setError] = useState('');
  const [profileError, setProfileError] = useState('');
  const [savedProfile, setSavedProfile] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [researchError, setResearchError] = useState('');
  const [starting, setStarting] = useState(false);
  const [ready, setReady] = useState(false);
  const [canAddReferences, setCanAddReferences] = useState(false);
  const [canSearch, setCanSearch] = useState(false);
  const [canVerifyPages, setCanVerifyPages] = useState(false);
  const [canSearchQuestions, setCanSearchQuestions] = useState(false);
  const [searchQuestions, setSearchQuestions] = useState(true);
  const [autoSearch, setAutoSearch] = useState(true);
  const [searchTerms, setSearchTerms] = useState<string | null>(null);
  const [extraTerms, setExtraTerms] = useState<string | null>(null);
  const [jobId, setJobId] = useState('');
  const [started, setStarted] = useState(false);
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const businessPicker = useRef<HTMLSelectElement>(null);
  const researchObjective = useRef<HTMLTextAreaElement>(null);
  const canWrite = role !== 'viewer';
  const currentBusiness = businesses.find(item => item.id === business);
  const editedBusiness = profileEditor === 'edit' ? currentBusiness : undefined;
  const suggested = suggestPublicSearch(objective, geography, currentBusiness?.profile);
  const searchPreview = searchTerms ?? suggested.primary;
  const extraPreview = extraTerms ?? suggested.secondary;
  const submittedQuestions = questions.map(question => question.trim()).filter(Boolean);
  const questionSearches = canSearchQuestions ? suggestQuestionSearches(submittedQuestions, geography, searchPreview) : [];

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      coreRequest<{ items: Business[] }>(base + '/businesses', { signal: controller.signal }),
      coreRequest<{ items: JobRow[] }>(base + '/jobs', { signal: controller.signal }),
      coreRequest<ResearchContract>('/openapi.json', { signal: controller.signal }).catch(() => null),
    ]).then(([profiles, recent, contract]) => {
      setBusinesses(profiles.items);
      setJobs(recent.items);
      const scope = contract?.paths?.['/orgs/{org}/research-requests']?.post?.requestBody?.content?.['application/json']
        ?.schema?.properties?.scope?.properties;
      setCanAddReferences(!!scope?.references);
      setCanSearch(contract?.['x-public-search-enabled'] === true);
      setCanVerifyPages(contract?.['x-public-search-enabled'] === true && !!scope?.publicSearchQueries);
      setCanSearchQuestions(!!scope?.publicQuestionSearches);
      setReady(true);
    }).catch(failure => { if (!controller.signal.aborted) setError(message(failure)); });
    return () => controller.abort();
  }, [base]);

  function chooseBusiness(id: string) {
    setBusiness(id);
    setProfileEditor(null);
    setProfileError('');
    setSavedProfile('');
    const next = businesses.find(item => item.id === id);
    setGeography(current => current.trim() && current !== currentBusiness?.profile.location
      ? current : next?.profile.location ?? '');
    setSearchTerms(null);
    setExtraTerms(null);
  }

  function openProfileEditor(mode: 'create' | 'edit') {
    setProfileEditor(mode);
    setProfileError('');
    setSavedProfile('');
  }

  async function saveBusiness(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setProfileError('');
    setSavedProfile('');
    setSavingProfile(true);
    try {
      const saved = await coreRequest<Business>(base + '/businesses' + (editedBusiness ? `/${editedBusiness.id}` : ''), {
        method: editedBusiness ? 'PATCH' : 'POST', body: JSON.stringify(Object.fromEntries(new FormData(form))),
        ...(editedBusiness && { headers: { 'If-Match': `"${editedBusiness.revision}"` } }),
      });
      setBusinesses(current => editedBusiness ? current.map(item => item.id === saved.id ? saved : item) : [...current, saved]);
      if (!editedBusiness || editedBusiness.id === business) {
        setBusiness(saved.id);
        setGeography(current => current.trim() && current !== currentBusiness?.profile.location ? current : saved.profile.location);
        setSearchTerms(null);
        setExtraTerms(null);
      }
      setProfileEditor(null);
      setSavedProfile(saved.profile.name);
      researchObjective.current?.focus();
    } catch (failure) { setProfileError(message(failure)); } finally { setSavingProfile(false); }
  }

  async function startResearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setResearchError('');
    setStarted(false);
    setStarting(true);
    try {
      const publicSearchQueries = canVerifyPages && autoSearch
        ? [searchPreview.trim(), extraPreview.trim()].filter(query => query.length >= 3) : [];
      const body = JSON.stringify({
        businessId: business, objective: objective.trim(), questions: submittedQuestions,
        ...(recipientEmail.trim() && { recipientEmail: recipientEmail.trim() }),
        scope: { geography: geography.trim(), ...(references.length ? { references } : {}),
          ...(publicSearchQueries.length && searchQuestions && questionSearches.length && { publicQuestionSearches: questionSearches }),
          ...(publicSearchQueries.length ? { publicSearchQueries } : {}) },
      });
      if (attempt.current?.body !== body) attempt.current = { body, key: crypto.randomUUID() };
      const created = await coreRequest<Job>(base + '/research-requests', {
        method: 'POST', body, headers: { 'Idempotency-Key': attempt.current.key },
      });
      setJobId(created.id);
      setJobs(current => [{ ...created, objective, created_at: new Date().toISOString() }, ...current.filter(job => job.id !== created.id)]);
      setStarted(true);
      attempt.current = null;
    } catch (failure) { setResearchError(message(failure)); } finally { setStarting(false); }
  }

  if (!ready) return <><ErrorNotice text={error} />{!error && <p role="status">Loading businesses and jobs…</p>}</>;
  return <div className="space-y-6">
    <ErrorNotice text={error} />
    {canWrite && <section className={panel + ' forge-research space-y-5'} aria-labelledby="new-research-heading">
      <h2 id="new-research-heading">New research</h2>
      <div className="space-y-3">
        <label className="block text-sm">Business<select ref={businessPicker} className={field} value={business}
          disabled={savingProfile || starting} onChange={event => chooseBusiness(event.target.value)}>
          <option value="">Choose a business</option>
          {businesses.map(item => <option value={item.id} key={item.id}>{item.profile.name}</option>)}
        </select></label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secondary} aria-expanded={profileEditor === 'create'} disabled={savingProfile || starting}
            onClick={() => openProfileEditor('create')}>Create business</button>
          {currentBusiness && <button type="button" className={secondary} aria-expanded={profileEditor === 'edit'} disabled={savingProfile || starting}
            onClick={() => openProfileEditor('edit')}>Edit selected business</button>}
        </div>
        {profileEditor && <form key={profileEditor} className="forge-aside space-y-3 rounded-xl border border-slate-200 p-4" onSubmit={event => void saveBusiness(event)}>
          <h3 className="font-semibold">{editedBusiness ? 'Edit business profile' : 'New business profile'}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {([['name','Business name',160],['industry','Industry',160],['location','Location',160],['stage','Stage',160],['audience','Audience',1000],['objectives','Business objectives',1500]] as const)
              .map(([name, label, max]) => <label className="text-sm" key={name}>{label}
                <input className={field} name={name} defaultValue={editedBusiness?.profile[name]} required maxLength={max}
                  disabled={savingProfile} autoFocus={name === 'name'} />
              </label>)}
          </div>
          <div className="flex flex-wrap gap-2">
            <button className={action} disabled={savingProfile}>{savingProfile ? 'Saving business…' : editedBusiness ? 'Save business changes' : 'Save business'}</button>
            <button type="button" className={secondary} disabled={savingProfile} onClick={() => {
              setProfileEditor(null);
              businessPicker.current?.focus();
            }}>Cancel</button>
          </div>
          <ErrorNotice text={profileError} />
        </form>}
        {savedProfile && <p role="status" className="text-sm text-slate-700">Saved and selected {savedProfile}.</p>}
      </div>
      <form className="space-y-4 border-t border-slate-200 pt-5" aria-label="Research details"
        onSubmit={event => void startResearch(event)} onChange={() => setResearchError('')} onInvalid={event => {
        const invalid = event.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
        if (event.currentTarget.querySelector('input:invalid, select:invalid, textarea:invalid') !== invalid) return;
        const label = invalid.labels?.[0]?.textContent?.trim();
        setStarted(false);
        setResearchError(label ? `${label}. ${invalid.validationMessage}` : invalid.validationMessage);
      }}>
        <label className="block text-sm">Research objective<textarea ref={researchObjective} required className={field} value={objective}
          onChange={event => setObjective(event.target.value)} maxLength={1500} rows={2} /></label>
        <label className="block text-sm">Geography<input required className={field} value={geography}
          onChange={event => setGeography(event.target.value)} maxLength={160} /></label>
        <label className="block text-sm">Email me the PDF (optional)
          <input className={field} type="email" autoComplete="email" maxLength={254} value={recipientEmail}
            onChange={event => setRecipientEmail(event.target.value)} />
        </label>
        <fieldset className="space-y-2"><legend className="text-sm">Custom questions (optional)</legend>
          {questions.map((question, index) => <div className="flex gap-2" key={index}>
            <input aria-label={`Question ${index + 1}`} className={field} value={question} maxLength={300}
              onChange={event => setQuestions(current => current.map((value, i) => i === index ? event.target.value : value))} />
            <button className={secondary} type="button" disabled={questions.length < 2} aria-label={`Remove question ${index + 1}`}
              onClick={() => setQuestions(current => current.filter((_, i) => i !== index))}>Remove</button>
          </div>)}
          <button className={secondary} disabled={questions.length >= 10} type="button" onClick={() => setQuestions(current => [...current, ''])}>Add question</button>
        </fieldset>
        {canVerifyPages && <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm">
          <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={autoSearch}
            onChange={event => setAutoSearch(event.target.checked)} /> Search and verify publisher pages</label>
          {autoSearch && <>
            <label className="block">Public terms sent to Tavily<input className={field} value={searchPreview}
              onChange={event => setSearchTerms(event.target.value)} minLength={3} maxLength={300} required /></label>
            <label className="block">Second public search (optional)<input className={field} value={extraPreview}
              onChange={event => setExtraTerms(event.target.value)} minLength={3} maxLength={300} /></label>
            <p className="text-slate-600">{suggested.fromProfile && searchTerms === null && 'Your business profile suggested the search topic. '}Review these terms before starting. The worker uses public terms and the research geography to find sources and provider contacts.</p>
            {!!questionSearches.length && <div className="space-y-2 border-t border-slate-200 pt-3">
              <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={searchQuestions}
                onChange={event => setSearchQuestions(event.target.checked)} /> Send these question searches to Tavily</label>
              {searchQuestions && <ul className="space-y-1 text-slate-600">{questionSearches.map(row =>
                <li key={row.questionId}><strong>{row.questionId}</strong> · {row.query}</li>)}</ul>}
            </div>}
          </>}
        </fieldset>}
        {!reviewerDemo && canAddReferences && canSearch && <PublicSourceSearch base={base} buttonClass={secondary} fieldClass={field}
          canSelect={references.length < 4} onSelect={candidate => setReferences(current =>
            current.some(reference => reference.sourceUrl === candidate.url) ? current
              : [...current, { title: candidate.title.slice(0, 160) || new URL(candidate.url).hostname, sourceUrl: candidate.url, passage: '' }])} />}
        {canAddReferences && !canSearch && <p className="text-sm text-slate-700">Web search is disconnected. For local market research, add a public source below.</p>}
        {canAddReferences && <details className="space-y-3 rounded-lg border border-slate-200 p-3 text-sm" open={references.length > 0 || undefined}>
          <summary className="cursor-pointer font-medium">Add public references</summary>
          <p className="text-slate-600">For city or competitor questions, include a public URL and a short relevant excerpt. The free workspace can analyse the supplied text.</p>
          {references.map((reference, index) => <fieldset className="space-y-2 border-t border-slate-100 pt-2" key={index}>
            <legend className="font-medium">Reference {index + 1}</legend>
            {(['title', 'sourceUrl', 'passage'] as const).map(key => {
              const label = { title: 'Publisher or page title', sourceUrl: 'Public HTTPS URL', passage: 'Relevant excerpt' }[key];
              const update = (value: string) => setReferences(current => current.map((row, i) => i === index ? { ...row, [key]: value } : row));
              return <label className="block" key={key}>{label}{key === 'passage'
                ? <textarea className={field} required minLength={25} maxLength={500} rows={2} value={reference[key]} onChange={event => update(event.target.value)} />
                : <input className={field} required type={key === 'sourceUrl' ? 'url' : 'text'} maxLength={key === 'title' ? 160 : 500}
                  value={reference[key]} onChange={event => update(event.target.value)} />}</label>;
            })}
            <button className={secondary} type="button" onClick={() => setReferences(current => current.filter((_, i) => i !== index))}>Remove reference</button>
          </fieldset>)}
          <button className={secondary} type="button" disabled={references.length >= 4}
            onClick={() => setReferences(current => [...current, { title: '', sourceUrl: '', passage: '' }])}>Add reference</button>
        </details>}
        <div className="flex flex-wrap gap-2">
          <button className={action} disabled={!business || profileEditor !== null || savingProfile || starting}
            aria-describedby={!business ? 'business-required' : undefined}>{starting ? 'Starting research…' : 'Start research'}</button>
          <button className={secondary} type="button" onClick={() => {
            setObjective('Find the current national population of India.');
            setGeography('India');
            setQuestions(['What is the population of India according to World Development Indicators?']);
            setAutoSearch(false);
          }}>Use India example</button>
        </div>
        {!business && <p id="business-required" className="text-sm text-slate-700">Choose or create a business to start research.</p>}
        <ErrorNotice text={researchError} />
        {started && <p role="status" className="text-sm text-slate-700">Research started. <a className="text-indigo-800 underline" href="#research-jobs">View research jobs</a></p>}
      </form>
    </section>}
    <section id="research-jobs" className={panel + ' space-y-3'}>
      <h2 className="text-lg font-semibold">Research jobs</h2>
      {jobs.length === 0 && <p className="text-sm text-slate-600">No research jobs yet.</p>}
      {jobs.length > 0 && <ul className="divide-y divide-slate-100">{jobs.map(job => <li className="flex items-center justify-between gap-4 py-2" key={job.id}>
        <button type="button" className="text-left text-sm font-medium text-indigo-800 underline" onClick={() => setJobId(job.id)}>{job.objective}</button>
        <span className="forge-status shrink-0 capitalize" data-status={job.status}>{statusText(job.status)}</span>
      </li>)}</ul>}
      {jobId && <JobProgress key={jobId} org={org} id={jobId} canWrite={canWrite} canAddReferences={canAddReferences} onUpdate={status => {
        setJobs(current => current.map(job => job.id === jobId && job.status !== status ? { ...job, status } : job));
      }} />}
    </section>
  </div>;
}

function JobProgress({ org, id, canWrite, canAddReferences, onUpdate }: {
  org: string; id: string; canWrite: boolean; canAddReferences: boolean; onUpdate(status: string): void;
}) {
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const callback = useRef(onUpdate);
  useEffect(() => { callback.current = onUpdate; }, [onUpdate]);
  const path = `/orgs/${org}/jobs/${id}`;
  useEffect(() => {
    const controller = new AbortController();
    const stream = reviewerDemo ? null : new EventSource('/api/v1' + path + '/events');
    let running = false;
    async function refresh() {
      if (running || controller.signal.aborted) return;
      running = true;
      try {
        const state = await coreRequest<Job>(path, { signal: controller.signal });
        setJob(state);
        setError('');
        callback.current(state.status);
        if (terminal.has(state.status) && state.report?.email_status !== 'pending' && state.report?.email_status !== 'sending') {
          stream?.close(); clearInterval(timer);
        }
      } catch (failure) {
        if (!controller.signal.aborted) setError(message(failure));
      } finally { running = false; }
    }
    stream?.addEventListener('status', () => { void refresh(); });
    const timer = window.setInterval(() => { void refresh(); }, 5000);
    void refresh();
    return () => { controller.abort(); stream?.close(); clearInterval(timer); };
  }, [path]);
  return <div className="space-y-3 rounded-lg bg-slate-50 p-4">
    <p role="status" className="capitalize">{job?.status === 'complete' && job.report?.partial ? 'Partial report ready' : job ? statusText(job.status) : 'Loading job…'}</p>
    <ErrorNotice text={error} />
    {job?.status === 'awaiting_review' && <p className="text-sm">The draft is waiting for independent review.</p>}
    {job?.failure_code === 'insufficient_evidence'
      ? <p className="text-sm text-slate-700">This run had no verified evidence. The automatic official source covers India’s national population and GDP. {canAddReferences
        ? 'For local market questions, add public references such as competitor menus or published subscription prices and submit again.'
        : 'This workspace version cannot collect sources for local competitor questions.'}</p>
      : job?.failure_code === 'no_verified_publisher_evidence'
      ? <p className="text-sm text-slate-700">The web search did not yield verifiable publisher evidence. Try more specific store, product, or location terms.</p>
      : job?.failure_code === 'web_search_rate_limited'
      ? <p className="text-sm text-slate-700">Tavily reached its search limit. Try again when the free quota is available.</p>
      : job?.failure_code === 'web_search_unavailable'
      ? <p className="text-sm text-slate-700">Tavily search or publisher verification is unavailable.</p>
      : job?.failure_code === 'quality_review_rejected'
      ? <p className="text-sm text-slate-700">Independent review could not verify a material claim. The run stopped before publishing. Try a narrower research objective or more specific public search terms.</p>
      : job?.failure_code === 'quality_review_unavailable'
      ? <p className="text-sm text-slate-700">Evidence was collected, but the independent reviewer did not return a valid result. Try again when the local reviewer is available.</p>
      : job?.failure_code === 'deadline_exceeded'
      ? <p className="text-sm text-slate-700">The run reached its time limit. Try a smaller research scope or run it when the local worker is idle.</p>
      : job?.failure_code && <p className="text-sm capitalize">{statusText(job.failure_code)}</p>}
    {job?.report?.export_status === 'failed' && <p className="text-sm text-slate-700">The reviewed web report is ready. PDF export hit an error. Open the report to read it or print it from your browser.</p>}
    {job?.report?.email_status && <p role="status" className="text-sm text-slate-700">{{
      pending: 'PDF email queued.', sending: 'Sending the PDF by email…', sent: 'Report PDF sent by email.',
      failed: job.report.export_status === 'ready' ? 'Email delivery failed. You can still download the PDF from the report.' : 'Email delivery needs a PDF export.',
      unconfirmed: 'Email delivery could not be confirmed. Check your inbox or download the PDF from the report.',
    }[job.report.email_status]}</p>}
    {job?.report && <Link className="text-indigo-800 underline" to={`/w/${org}/reports/${job.report.report_id}/${job.report.version_id}`}>Open report</Link>}
    {canWrite && job && !terminal.has(job.status) && job.status !== 'exporting' && <button
      className={secondary} disabled={cancelling} type="button" onClick={() => {
        setCancelling(true);
        void coreRequest<Job>(path + '/cancel', { method: 'POST' }).then(updated => {
          setJob(updated);
          callback.current(updated.status);
        }).catch(failure => setError(message(failure))).finally(() => setCancelling(false));
      }}>Cancel research</button>}
  </div>;
}

export function WorkspaceReportPage() {
  const { org, report, version } = useParams();
  const [data, setData] = useState<ReportVersion | null>(null);
  const [error, setError] = useState('');
  const path = `/orgs/${org}/reports/${report}/versions/${version}`;
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError('');
    void coreRequest<ReportVersion>(path, { signal: controller.signal }).then(setData)
      .catch(failure => { if (!controller.signal.aborted) setError(message(failure)); });
    return () => controller.abort();
  }, [path]);
  const sourceLink = (id?: string) => id && <a className="forge-citation" href={`#source-${id}`}>Source {id}</a>;
  if (!data) return <><ErrorNotice text={error} />{!error && <p role="status">Loading report…</p>}</>;
  const document = data.document;
  const contacts = (document.businessPlaybook?.contactSourceIds ?? []).flatMap(id => {
    const source = document.evidenceSources?.find(item => item.sourceId === id);
    return source?.contact ? [{ ...source.contact, url: source.sourceUrl, id }] : [];
  });
  return <article className="forge-report space-y-5">
    <header className="forge-hero flex flex-wrap items-end justify-between gap-5">
      <div className="min-w-0">
        <Link to="/w" className="text-sm text-emerald-50 underline">Back to workspace</Link>
        <h1 className="mt-3">{document.businessName}</h1>
        {document.businessPlaybook && <p className="mt-2 text-emerald-50/90">{document.businessPlaybook.geography}</p>}
      </div>
      {data.export_status === 'ready' && <a className={action} href={'/api/v1' + path + '/exports/pdf'}>Download PDF</a>}
    </header>
    {document.businessPlaybook && <nav aria-label="Report sections" className="forge-report-nav text-sm text-indigo-800">
      {!!document.evidenceGaps?.length && <a href="#evidence-gaps">Evidence gaps</a>}
      {!!document.competitorPrices?.length && <a className="underline" href="#competitor-prices">Competitor prices</a>}
      {!!document.businessPlaybook.decisionAnswers?.length && <a className="underline" href="#decision-answers">Decision answers</a>}
      <a className="underline" href="#entry-plan">Industry and entry plan</a>
      {contacts.length ? <a className="underline" href="#provider-contacts">Who to contact</a> : <a className="underline" href="#plan-sourcing">Sourcing and hiring</a>}
      <a className="underline" href="#launch-roadmap">Launch roadmap</a>
      <a className="underline" href="#report-sources">Sources</a>
    </nav>}
    <section className={panel}>
      <h2>Executive summary</h2><p className="mt-2">{document.executiveSummary}</p>
      <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-700">
        <div><dt className="inline font-bold">{document.evidenceSources?.length ?? 0}</dt> <dd className="inline">cited sources</dd></div>
        <div><dt className="inline font-bold">{contacts.length}</dt> <dd className="inline">provider contacts</dd></div>
      </dl>
    </section>
    {!!document.evidenceGaps?.length && <section id="evidence-gaps" className={panel}>
      <h2>{document.evidenceSources?.length ? 'Partial research · Evidence gaps and next steps' : 'Validation plan · No verified sources'}</h2>
      <p className="mt-2 text-sm text-slate-700">{document.evidenceSources?.length
        ? 'Use the cited findings and the steps below to check the remaining questions.'
        : 'Use these steps to collect evidence before committing to a launch.'}</p>
      <ul className="forge-report-grid mt-4">{document.evidenceGaps.map(gap => <li key={gap.topic} className="forge-report-card">
        <h3 className="font-semibold">{gap.topic}</h3><p className="mt-1 text-sm">{gap.nextStep}</p>
      </li>)}</ul>
    </section>}
    {!!document.businessPlaybook?.decisionAnswers?.length && <section id="decision-answers" className={panel}>
      <h2 className="text-lg font-semibold">Decision answers</h2>
      <dl className="mt-3 space-y-4">{document.businessPlaybook.decisionAnswers.map(row => <div key={row.question}>
        <dt className="font-medium">{row.question}</dt><dd className="mt-1 text-sm"><span className="font-medium text-slate-600">{row.basis} · </span>{row.answer}
          {row.sourceIds.map(id => <span key={id}>{sourceLink(id)}</span>)}</dd>
      </div>)}</dl>
    </section>}
    {!!document.competitorPrices?.length && <section id="competitor-prices" className={panel}>
      <h2 className="text-lg font-semibold">Competitor prices</h2>
      <p className="mt-2 text-sm text-slate-600">Advertised online prices. Check branch prices and availability separately.</p>
      <div className="overflow-x-auto"><table className="mt-3 w-full min-w-96 text-left text-sm">
        <thead><tr><th className="p-2">Retailer and product</th><th className="p-2">Online price</th><th className="p-2">Local presence</th></tr></thead>
        <tbody>{document.competitorPrices.map(row => <tr className="border-t border-slate-200" key={row.productSourceId}>
          <td className="p-2"><strong>{row.brand}</strong><br />{row.product}</td>
          <td className="p-2">{row.from ? 'From ' : ''}₹{row.amount.toLocaleString('en-IN')}{sourceLink(row.productSourceId)}</td>
          <td className="p-2">{row.storeSourceId ? <>Store listing{sourceLink(row.storeSourceId)}</> : 'Unverified'}</td>
        </tr>)}</tbody>
      </table></div>
    </section>}
    {document.findings.length > 0 && <section className={panel}>
      <h2 className="text-lg font-semibold">Findings</h2><ul className="mt-2 list-inside list-disc space-y-2">
        {document.findings.map((finding, i) => <li key={i}>{finding.claim}{sourceLink(finding.sourceId)}</li>)}
      </ul>
    </section>}
    {document.businessPlaybook && <>
      <section id="entry-plan" className={panel}>
        <h2 className="text-lg font-semibold">Industry and entry plan</h2>
        <p className="mt-1 text-sm text-slate-600">{document.businessPlaybook.topic} · {document.businessPlaybook.geography}</p>
        <div className="mt-3 divide-y divide-slate-200">{document.businessPlaybook.sections.map(item => <div id={`plan-${item.id}`} className="py-3" key={item.id}>
          <h3 className="font-semibold">{item.title}</h3>
          <p className="forge-status mt-1" data-status={item.status}>{{ complete: 'Covered', partial: 'Partial evidence', insufficient: 'Evidence gap', not_applicable: 'Not applicable' }[item.status]}</p>
          <ul className="my-2 list-inside list-disc space-y-1 text-sm">{item.points.map(point => <li key={point}>{point}</li>)}</ul>
          {item.sourceIds.map(id => <span key={id}>{sourceLink(id)}</span>)}
        </div>)}</div>
      </section>
      {!!contacts.length && <section id="provider-contacts" className={panel}>
        <h2 className="text-lg font-semibold">Who to contact</h2>
        <p className="mt-1 text-sm text-slate-600">Public business enquiry channels. Check availability, fees and scope for your project.</p>
        <ul className="forge-report-grid mt-4">{contacts.map(contact => <li key={contact.id} className="forge-report-card text-sm">
          <p><strong>{contact.organisation}</strong> · {contact.role} · {contact.location}</p>
          <p className="mt-1"><a className="text-indigo-800 underline" href={contact.url} target="_blank" rel="noreferrer">{contact.channel}</a>
            {contact.email && <> · <a className="text-indigo-800 underline" href={`mailto:${contact.email}`}>{contact.email}</a></>}{sourceLink(contact.id)}</p>
          <p className="mt-1 text-slate-700">{contact.ask}</p>
        </li>)}</ul>
      </section>}
      <section id="launch-roadmap" className={panel}>
        <h2 className="text-lg font-semibold">Roadmap from idea to first sales</h2>
        <ol className="forge-roadmap mt-4">{document.businessPlaybook.roadmap.map(step => <li key={step.stage}>
          <h3 className="font-semibold">Stage {step.stage} · {step.title}</h3>
          <p className="mt-1 text-sm">{step.work}</p>
          <p className="mt-1 text-sm text-slate-700"><strong>Ready to advance when</strong> {step.gate}</p>
        </li>)}</ol>
      </section>
    </>}
    {document.customQuestionAnswers.length > 0 && <section className={panel}>
      <h2 className="text-lg font-semibold">Your questions</h2><dl className="mt-3 space-y-4">
        {document.customQuestionAnswers.map((answer, i) => <div key={answer.questionId ?? i}>
          <dt className="font-medium">{answer.question}</dt><dd className="mt-1 whitespace-pre-line text-slate-700">
            {answer.basis === 'SUGGESTED_ACTION' && <span className="forge-status mr-2">Suggested action</span>}
            {answer.basis === 'FACT' && <span className="forge-status mr-2">Sourced answer</span>}
            {answer.basis === 'INSUFFICIENT_EVIDENCE' && <span className="forge-status mr-2" data-status="insufficient">Evidence gap</span>}
            {answer.answer}
            {answer.evidence?.map(item => <span key={item.sourceId}>{sourceLink(item.sourceId)}</span>) ?? sourceLink(answer.sourceId)}
            {answer.nextStep && <p className="mt-1 text-sm text-slate-600"><strong>Next step</strong> {answer.nextStep}</p>}</dd>
        </div>)}
      </dl>
    </section>}
    {!!document.recommendations?.length && <section className={panel}>
      <h2 className="text-lg font-semibold">Recommended next steps</h2>
      <ul className="mt-3 space-y-4">{document.recommendations.map((item, index) => <li key={index}>
        <p className="font-medium">{item.action}</p>
        <p className="mt-1 text-sm">{item.interpretation}{sourceLink(/^S\d+(?=:)/.exec(item.evidence)?.[0])}</p>
        <p className="mt-1 text-sm text-slate-600">{item.measurement}</p>
      </li>)}</ul>
    </section>}
    <section id="report-sources" className={panel}><h2 className="text-lg font-semibold">Sources</h2>
      <ul className="mt-3 space-y-4">{document.evidenceSources?.map(source => <li id={`source-${source.sourceId}`} key={source.sourceId}>
        <p className="font-medium">{source.sourceId} · {/^https?:\/\//.test(source.sourceUrl)
          ? <a className="text-indigo-800 underline" href={source.sourceUrl} target="_blank" rel="noreferrer">{source.title}</a> : source.title}</p>
        <p className="mt-1 text-sm">{source.passage}</p><p className="text-xs text-slate-600">{source.title.startsWith('Supplied excerpt · ') ? 'Recorded' : 'Retrieved'} {new Date(source.fetchedAt).toLocaleDateString()}</p>
      </li>)}</ul>
    </section>
  </article>;
}
