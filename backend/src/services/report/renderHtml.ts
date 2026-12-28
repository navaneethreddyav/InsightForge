// Real report HTML template (Phase 4). Replaces the interim n8n-side
// "Render Report HTML" Code node (see docs/decisions.md "Phase 3 real-run
// findings" -- that node was always meant to be superseded here, per the
// existing "backend owns PDF generation and email, not n8n" decision).
//
// Security: every interpolated value is passed through escapeHtml() before
// being placed in the document -- business fields and LLM-generated text
// (findings, SWOT bullets, recommendation prose) can all contain scraped
// web content that survived as far as this stage even after the Phase 3
// prompt-injection code-level guard (that guard only drops fabricated
// FACT/INFERENCE sourceUrls; it does not sanitize claim text). Never
// interpolate a field into the HTML strings below without esc()/escAttr().

import type { CustomQuestionAnswer, ReportFinding, ReportJson, ReportRecommendation } from './types.js';

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Same escaping is safe for use inside an HTML attribute (href, title) --
// quotes are already covered above.
const escAttr = escapeHtml;
const esc = escapeHtml;

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return esc(iso);
  return d.toLocaleString('en-IN', {
    dateStyle: 'long',
    timeStyle: 'short',
  });
}

const TAG_LABEL: Record<string, string> = {
  FACT: 'Fact',
  INFERENCE: 'Inference',
  ASSUMPTION: 'Assumption',
};

const TAG_CLASS: Record<string, string> = {
  FACT: 'tag-fact',
  INFERENCE: 'tag-inference',
  ASSUMPTION: 'tag-assumption',
};

// HTML-escaping a URL (escAttr) neutralizes quotes/angle-brackets but does
// NOT validate the scheme -- confirmed in review: a sourceUrl of
// "javascript:alert(1)" survives escaping intact and becomes a live,
// clickable href. ASSUMPTION-tagged findings aren't covered by the Phase 3
// code-level guard that restricts FACT/INFERENCE sourceUrls to actually-
// fetched sources, so a crafted sourceUrl can reach this renderer. Only
// render as a clickable link when the scheme is http/https; otherwise show
// the (still-escaped) text with no link, same as "no source recorded".
function isSafeLinkUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function renderFinding(f: ReportFinding): string {
  const tagClass = TAG_CLASS[f.tag] ?? 'tag-inference';
  const tagLabel = TAG_LABEL[f.tag] ?? esc(f.tag);
  const sourceHtml = f.sourceUrl
    ? isSafeLinkUrl(f.sourceUrl)
      ? `<a class="finding-source" href="${escAttr(f.sourceUrl)}">${esc(f.sourceUrl)}</a>${
          f.date ? ` <span class="finding-date">(${esc(f.date)})</span>` : ''
        }`
      : `<span class="finding-source">${esc(f.sourceUrl)}</span>${
          f.date ? ` <span class="finding-date">(${esc(f.date)})</span>` : ''
        }`
    : '<span class="finding-source finding-source--none">No source URL recorded</span>';
  const downgradeNote =
    f.originalTag && f.downgradeReason
      ? `<div class="finding-downgrade">Downgraded from ${esc(f.originalTag)}: ${esc(f.downgradeReason)}</div>`
      : '';
  return `
    <li class="finding-item">
      <span class="tag ${tagClass}">${tagLabel}</span>
      <div class="finding-body">
        <p class="finding-claim">${esc(f.claim)}</p>
        <p class="finding-meta">${sourceHtml}</p>
        ${downgradeNote}
      </div>
    </li>`;
}

function renderFindingsSection(findings: ReportFinding[]): string {
  if (findings.length === 0) {
    return `
      <section class="section" id="findings">
        <h2>Findings</h2>
        <div class="empty-note">
          No findings could be substantiated from publicly available evidence for this run.
          This is reported honestly rather than filled in with unverified content.
        </div>
      </section>`;
  }
  return `
    <section class="section" id="findings">
      <h2>Findings</h2>
      <ul class="findings-list">
        ${findings.map(renderFinding).join('')}
      </ul>
    </section>`;
}

function renderSwotList(items: string[], emptyLabel: string): string {
  if (items.length === 0) {
    return `<p class="swot-empty">${esc(emptyLabel)}</p>`;
  }
  return `<ul class="swot-list">${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
}

function renderSwotSection(swot: ReportJson['swot']): string {
  const quadrants: Array<{ key: keyof ReportJson['swot']; label: string; cls: string }> = [
    { key: 'strengths', label: 'Strengths', cls: 'swot-strengths' },
    { key: 'weaknesses', label: 'Weaknesses', cls: 'swot-weaknesses' },
    { key: 'opportunities', label: 'Opportunities', cls: 'swot-opportunities' },
    { key: 'threats', label: 'Threats', cls: 'swot-threats' },
  ];
  return `
    <section class="section" id="swot">
      <h2>SWOT Analysis</h2>
      <div class="swot-grid">
        ${quadrants
          .map(
            (q) => `
          <div class="swot-quadrant ${q.cls}">
            <h3>${q.label}</h3>
            ${renderSwotList(swot[q.key] ?? [], 'None identified from available evidence.')}
          </div>`,
          )
          .join('')}
      </div>
    </section>`;
}

const PRIORITY_CLASS: Record<string, string> = {
  high: 'priority-high',
  medium: 'priority-medium',
  low: 'priority-low',
};

function renderRecommendation(rec: ReportRecommendation, index: number): string {
  const priorityKey = String(rec.priority ?? '').toLowerCase();
  const priorityClass = PRIORITY_CLASS[priorityKey] ?? 'priority-default';
  return `
    <article class="rec-card">
      <header class="rec-header">
        <span class="rec-index">${index + 1}</span>
        <h3 class="rec-action">${esc(rec.action)}</h3>
        <span class="badge ${priorityClass}">${esc(rec.priority)} priority</span>
      </header>
      <dl class="rec-body">
        <dt>Observation</dt><dd>${esc(rec.observation)}</dd>
        <dt>Evidence</dt><dd>${esc(rec.evidence)}</dd>
        <dt>Interpretation</dt><dd>${esc(rec.interpretation)}</dd>
        <dt>Action</dt><dd>${esc(rec.action)}</dd>
        <dt>Expected Outcome</dt><dd>${esc(rec.expectedOutcome)}</dd>
        <dt>Measurement</dt><dd>${esc(rec.measurement)}</dd>
      </dl>
    </article>`;
}

function renderRecommendationsSection(recs: ReportRecommendation[], droppedCount: number): string {
  const droppedNote =
    droppedCount > 0
      ? `<p class="dropped-note">${esc(droppedCount)} candidate recommendation(s) were discarded by quality control for missing required fields.</p>`
      : '';
  if (recs.length === 0) {
    return `
      <section class="section" id="recommendations">
        <h2>Strategic Recommendations</h2>
        <div class="empty-note">
          No recommendations could be produced from verifiable evidence for this run.
          InsightForge does not generate generic filler recommendations when there is
          nothing concrete to ground them in.
        </div>
        ${droppedNote}
      </section>`;
  }
  return `
    <section class="section" id="recommendations">
      <h2>Strategic Recommendations</h2>
      <div class="rec-list">
        ${recs.map(renderRecommendation).join('')}
      </div>
      ${droppedNote}
    </section>`;
}

function renderCompetitorPrices(rows: ReportJson['competitorPrices']): string {
  if (!rows?.length) return '';
  const source = (id: string) => `<a href="#source-${escAttr(id)}">Source ${esc(id)}</a>`;
  return `<section class="section" id="competitor-prices">
    <h2>Competitor prices</h2>
    <p>Advertised online prices in INR. The location source confirms a retailer listing in the target city. Check branch prices and availability separately.</p>
    <table style="width:100%;border-collapse:collapse;text-align:left;font-size:12px">
      <thead><tr><th>Retailer and product</th><th>Online price</th><th>Local presence</th></tr></thead>
      <tbody>${rows.map(row => `<tr style="border-top:1px solid #dbe2ea;break-inside:avoid"><td style="padding:8px 6px"><strong>${esc(row.brand)}</strong><br>${esc(row.product)}</td>
        <td style="padding:8px 6px">${row.from ? 'From ' : ''}₹${esc(row.amount.toLocaleString('en-IN'))}<br>${source(row.productSourceId)}</td>
        <td style="padding:8px 6px">${row.storeSourceId ? `Store listing · ${source(row.storeSourceId)}` : 'Unverified'}</td></tr>`).join('')}</tbody>
    </table>
  </section>`;
}

function renderBusinessPlaybook(plan: ReportJson['businessPlaybook'], sources: ReportJson['evidenceSources']): string {
  if (!plan) return '';
  const state = { complete: 'Covered', partial: 'Partial evidence', insufficient: 'Evidence gap', not_applicable: 'Not applicable' };
  const citations = (ids: string[]) => ids.map(id => `<a href="#source-${escAttr(id)}">Source ${esc(id)}</a>`).join(' · ');
  const contacts = (plan.contactSourceIds ?? []).flatMap(id => {
    const source = sources?.find(item => item.sourceId === id);
    return source?.contact ? [{ ...source.contact, url: source.sourceUrl, id }] : [];
  });
  return `<section class="section" id="business-playbook">
    <h2>Industry and entry plan</h2>
    <p><strong>${esc(plan.topic)}</strong> · ${esc(plan.geography)}</p>
    ${plan.decisionAnswers?.length ? `<div class="decisions" id="decision-answers"><h3>Decision answers</h3>${plan.decisionAnswers.map(row =>
      `<div class="report-card"><h4>${esc(row.question)}</h4><p><span class="status-label">${esc(row.basis)}</span></p><p>${esc(row.answer)} ${citations(row.sourceIds)}</p></div>`).join('')}</div>` : ''}
    ${plan.sections.map(item => `<div class="plan-section">
      <h3>${esc(item.title)}</h3><p><span class="status-label${item.status === 'insufficient' ? ' gap-label' : ''}">${esc(state[item.status])}</span></p>
      <ul>${item.points.map(point => `<li>${esc(point)}</li>`).join('')}</ul>
      ${item.sourceIds.length ? `<p>${citations(item.sourceIds)}</p>` : ''}
    </div>`).join('')}
  </section>
  ${contacts.length ? `<section class="section" id="provider-contacts"><h2>Who to contact</h2>
    <p>Public business enquiry channels. Confirm availability, minimums, scope and price before making commitments.</p>
    ${contacts.map(contact => `<div class="report-card contact-card">
      <h3>${esc(contact.organisation)}</h3><p>${esc(contact.role)} · ${esc(contact.location)}</p>
      <p>${isSafeLinkUrl(contact.url) ? `<a href="${escAttr(contact.url)}">${esc(contact.channel)}</a>` : esc(contact.channel)}${contact.email ? ` · <a href="mailto:${escAttr(contact.email)}">${esc(contact.email)}</a>` : ''} · ${citations([contact.id])}</p>
      <p>${esc(contact.ask)}</p></div>`).join('')}
  </section>` : ''}
  <section class="section" id="launch-roadmap"><h2>Roadmap from idea to first sales</h2>
    <ol class="roadmap">${plan.roadmap.map(step => `<li>
      <h3><span class="stage">Stage ${esc(step.stage)}</span> ${esc(step.title)}</h3>
      <p>${esc(step.work)}</p><p class="milestone"><strong>Ready to advance when</strong> ${esc(step.gate)}</p>
    </li>`).join('')}</ol>
  </section>`;
}

const BASIS_LABEL: Record<string, string> = {
  SUGGESTED_ACTION: 'Suggested action',
  FACT: 'Source excerpt',
  INFERENCE: 'Inference',
  ASSUMPTION: 'Assumption (from your context)',
  INSUFFICIENT_EVIDENCE: 'Insufficient evidence',
};
const BASIS_CLASS: Record<string, string> = {
  FACT: 'tag-fact',
  INFERENCE: 'tag-inference',
  ASSUMPTION: 'tag-assumption',
  INSUFFICIENT_EVIDENCE: 'tag-insufficient',
};

function renderQuestionAnswer(qa: CustomQuestionAnswer): string {
  const basisClass = BASIS_CLASS[qa.basis] ?? 'tag-inference';
  const basisLabel = BASIS_LABEL[qa.basis] ?? esc(qa.basis);
  const ids = qa.evidence?.map(item => item.sourceId) ?? (qa.sourceId ? [qa.sourceId] : []);
  const citation = ids.filter(id => /^S[1-9]\d*$/.test(id)).map(id => ` <a href="#source-${escAttr(id)}">Source ${esc(id)}</a>`).join(' · ');
  return `
    <div class="qa-item">
      <p class="qa-question">${qa.questionId ? esc(qa.questionId) + '. ' : ''}${esc(qa.question)}</p>
      <p class="qa-answer">${esc(qa.answer)}</p>
      <span class="tag ${basisClass}">${basisLabel}</span>${citation}
      ${qa.nextStep ? `<p><strong>Next step</strong> ${esc(qa.nextStep)}</p>` : ''}
    </div>`;
}

function renderCustomQuestionsSection(answers: CustomQuestionAnswer[]): string {
  if (answers.length === 0) return '';
  return `
    <section class="section" id="your-questions">
      <h2>Your Questions</h2>
      <div class="qa-list">
        ${answers.map(renderQuestionAnswer).join('')}
      </div>
    </section>`;
}

function renderStatTile(value: number, label: string): string {
  return `<div class="stat-tile"><div class="stat-value">${esc(value)}</div><div class="stat-label">${esc(label)}</div></div>`;
}

const STYLES = `
  :root {
    --ink: #19332b;
    --ink-soft: #435b50;
    --border: #d8e2d8;
    --bg: #ffffff;
    --bg-soft: #f3f6ef;
    --brand: #1f6549;
    --brand-soft: #e7f0e5;
    --amber-bg: #fff6e5;
    --amber-border: #f2c675;
    --amber-ink: #7a4b00;
    --fact-bg: #e7f6ec;
    --fact-ink: #206036;
    --inference-bg: #eaf0ff;
    --inference-ink: #1f3fa0;
    --assumption-bg: #fdeee0;
    --assumption-ink: #8a4a10;
    --high-bg: #fde7e7;
    --high-ink: #8f2323;
    --medium-bg: #fff2d9;
    --medium-ink: #7a5200;
    --low-bg: #e7f6ec;
    --low-ink: #206036;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, "Segoe UI", Helvetica, Arial, sans-serif;
    color: var(--ink);
    background: var(--bg);
    font-size: 14px;
    line-height: 1.55;
  }
  .page { max-width: 840px; margin: 0 auto; padding: 34px clamp(18px, 5vw, 48px) 52px; overflow-wrap: anywhere; }
  .masthead { background: #13382e; color: #fffdf3; border-radius: 12px; border-top: 5px solid #d89259; padding: 28px 24px; margin-bottom: 18px; break-inside: avoid; }
  .masthead .brand { font-size: 11px; letter-spacing: 0.11em; color: #ffd1a2; font-weight: 700; margin-bottom: 9px; }
  .masthead h1 { font: 700 36px/1.1 Georgia, serif; letter-spacing: -.025em; margin: 0 0 10px; }
  .masthead .meta { color: #deebe0; font-size: 12px; margin: 0; }
  .report-index { display: flex; flex-wrap: wrap; gap: 5px 14px; margin: 0 0 20px; font-size: 12px; break-inside: avoid; }
  .page a { color: var(--brand); text-underline-offset: 2px; }
  [id]:target { outline: 2px solid #b36830; outline-offset: 5px; }
  .report-card { break-inside: avoid; border: 1px solid var(--border); background: var(--bg-soft); border-radius: 8px; padding: 12px 14px; margin: 0 0 10px; }
  .report-card h3, .report-card h4, .plan-section h3, .roadmap h3 { font-size: 14px; margin: 0 0 4px; }
  .report-card p, .plan-section p, .roadmap p { margin: 5px 0; }
  .plan-section { border-top: 1px solid var(--border); padding: 10px 0 6px; break-inside: avoid; }
  .plan-section ul { margin: 6px 0; padding-left: 19px; }
  .plan-section li { margin-bottom: 4px; }
  .status-label, .stage { display: inline-block; background: #e3eee2; color: #245740; border-radius: 4px; font-size: 10px; font-weight: 700; padding: 2px 6px; }
  .gap-label { color: #824111; background: #faebd9; }
  .contact-card { border-left: 3px solid var(--brand); }
  .roadmap, .source-list { list-style: none; padding: 0; }
  .roadmap li { border-left: 2px solid #b9d2bf; padding: 2px 0 12px 14px; break-inside: avoid; }
  .roadmap .stage { margin-right: 4px; }
  .milestone { color: var(--ink-soft); }
  .source-list > li { padding: 9px 0; border-top: 1px solid var(--border); break-inside: avoid; }
  .source-list p { font-size: 11px; color: var(--ink-soft); margin: 2px 0 0; }

  .notice-banner {
    background: var(--amber-bg);
    border: 1px solid var(--amber-border);
    color: var(--amber-ink);
    border-radius: 8px;
    padding: 14px 16px;
    margin-bottom: 24px;
    font-size: 13px;
    page-break-inside: avoid;
  }
  .notice-banner strong { display: block; font-size: 13.5px; margin-bottom: 3px; }
  .research-diagnostics { margin: 10px 0 0; padding-top: 10px; border-top: 1px solid var(--amber-border); font-size: 12px; line-height: 1.5; }

  .stat-row { display: flex; gap: 12px; margin-bottom: 26px; page-break-inside: avoid; }
  .stat-tile { flex: 1; background: var(--bg-soft); border: 1px solid var(--border); border-radius: 8px; padding: 12px 10px; }
  .stat-value { font-size: 20px; font-weight: 700; color: var(--brand); }
  .stat-label { font-size: 10.5px; color: var(--ink-soft); text-transform: uppercase; letter-spacing: 0.05em; margin-top: 2px; }

  .section { margin-bottom: 30px; }
  .section h2 {
    font: 700 22px/1.15 Georgia, serif;
    letter-spacing: -.015em;
    color: var(--ink);
    border-bottom: 1px solid var(--border);
    padding-bottom: 8px;
    margin: 0 0 14px;
    page-break-after: avoid;
  }

  .exec-summary { background: var(--brand-soft); border-left: 4px solid var(--brand); border-radius: 6px; padding: 16px 18px; font-size: 14.5px; page-break-inside: avoid; }
  .exec-summary p { margin: 0; }

  .empty-note {
    background: var(--bg-soft);
    border: 1px dashed var(--border);
    border-radius: 8px;
    padding: 16px;
    color: var(--ink-soft);
    font-style: italic;
    font-size: 13.5px;
  }

  .findings-list { list-style: none; margin: 0; padding: 0; }
  .finding-item { display: flex; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--border); page-break-inside: avoid; }
  .finding-item:last-child { border-bottom: none; }
  .finding-body { flex: 1; }
  .finding-claim { margin: 0 0 4px; font-size: 13.5px; }
  .finding-meta { margin: 0; font-size: 11.5px; color: var(--ink-soft); word-break: break-all; }
  .finding-source { color: var(--brand); text-decoration: none; }
  .finding-source--none { font-style: italic; }
  .finding-downgrade { margin-top: 4px; font-size: 10.5px; color: var(--assumption-ink); }

  .tag { flex-shrink: 0; display: inline-block; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; padding: 3px 8px; border-radius: 999px; height: fit-content; white-space: nowrap; }
  .tag-fact { background: var(--fact-bg); color: var(--fact-ink); }
  .tag-inference { background: var(--inference-bg); color: var(--inference-ink); }
  .tag-assumption { background: var(--assumption-bg); color: var(--assumption-ink); }
  .tag-insufficient { background: var(--bg-soft); color: var(--ink-soft); }

  .qa-list { display: flex; flex-direction: column; gap: 14px; }
  .qa-item { border: 1px solid var(--border); border-radius: 8px; padding: 12px 14px; page-break-inside: avoid; }
  .qa-question { margin: 0 0 6px; font-weight: 700; font-size: 13.5px; color: var(--ink); }
  .qa-answer { margin: 0 0 8px; font-size: 13px; white-space: pre-line; }

  .swot-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .swot-quadrant { border: 1px solid var(--border); border-radius: 8px; padding: 12px 14px; page-break-inside: avoid; }
  .swot-quadrant h3 { margin: 0 0 8px; font-size: 12.5px; text-transform: uppercase; letter-spacing: 0.04em; }
  .swot-strengths h3 { color: var(--fact-ink); }
  .swot-weaknesses h3 { color: var(--high-ink); }
  .swot-opportunities h3 { color: var(--brand); }
  .swot-threats h3 { color: var(--amber-ink); }
  .swot-list { margin: 0; padding-left: 18px; font-size: 12.5px; }
  .swot-list li { margin-bottom: 4px; }
  .swot-empty { margin: 0; font-size: 12px; color: var(--ink-soft); font-style: italic; }

  .rec-list { display: flex; flex-direction: column; gap: 14px; }
  .rec-card { border: 1px solid var(--border); border-radius: 10px; padding: 16px 18px; page-break-inside: avoid; }
  .rec-header { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
  .rec-index { flex-shrink: 0; width: 22px; height: 22px; border-radius: 50%; background: var(--ink); color: #fff; font-size: 11px; font-weight: 700; display: flex; align-items: center; justify-content: center; }
  .rec-action { flex: 1; margin: 0; font-size: 14.5px; }
  .badge { flex-shrink: 0; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; padding: 4px 9px; border-radius: 999px; white-space: nowrap; }
  .priority-high { background: var(--high-bg); color: var(--high-ink); }
  .priority-medium { background: var(--medium-bg); color: var(--medium-ink); }
  .priority-low { background: var(--low-bg); color: var(--low-ink); }
  .priority-default { background: var(--bg-soft); color: var(--ink-soft); }
  .rec-body { margin: 0; display: grid; grid-template-columns: 130px 1fr; row-gap: 6px; column-gap: 10px; }
  .rec-body dt { font-size: 11px; text-transform: uppercase; letter-spacing: 0.03em; color: var(--ink-soft); font-weight: 700; }
  .rec-body dd { margin: 0; font-size: 12.5px; }
  .dropped-note { margin-top: 10px; font-size: 11.5px; color: var(--ink-soft); font-style: italic; }

  .footer { margin-top: 40px; padding-top: 16px; border-top: 1px solid var(--border); font-size: 10.5px; color: var(--ink-soft); display: flex; justify-content: space-between; }

  @media screen and (max-width: 520px) {
    .stat-row { flex-wrap: wrap; }
    .stat-tile { flex-basis: 42%; }
    .swot-grid, .rec-body { grid-template-columns: 1fr; }
    .masthead h1 { font-size: 29px; }
    .footer { flex-wrap: wrap; gap: 4px; }
  }
  @media print {
    .page { padding: 0; max-width: none; }
    .section { break-inside: auto; }
  }
`;

// Renders what the research stage actually tried, so an honest "found
// nothing usable" reads as a completed, thorough search rather than a
// silent failure -- see docs/decisions.md 2026-08-17 entry. Only shown
// alongside the insufficient-evidence banner; a report with real findings
// doesn't need this front and center.
function renderResearchDiagnostics(diag: ReportJson['researchDiagnostics']): string {
  if (!diag) return '';
  const parts: string[] = [
    `${esc(diag.queriesRun)} distinct search ${diag.queriesRun === 1 ? 'query was' : 'queries were'} attempted.`,
  ];
  if (diag.providerResponses) {
    const { ddg, wikipedia, googlenews } = diag.providerResponses;
    parts.push(`Recognized responses: DuckDuckGo ${esc(ddg)}, Wikipedia ${esc(wikipedia)}, Google News ${esc(googlenews)}.`);
  } else if (diag.ddgBlocked) {
    parts.push('DuckDuckGo returned no usable search response.');
  }
  if (diag.wikipediaRejectedForRelevance > 0) {
    parts.push(
      `${esc(diag.wikipediaRejectedForRelevance)} Wikipedia ${diag.wikipediaRejectedForRelevance === 1 ? 'result was' : 'results were'} found but rejected as not genuinely related to this specific business.`,
    );
  }
  if (typeof diag.pagesCollected === 'number') {
    parts.push(`${esc(diag.pagesCollected)} distinct page excerpts were collected. Google News links were counted as discovery signals.`);
  }
  if (diag.synthesisUnavailable) parts.push('The finding synthesis stage did not return a usable result.');
  return `<p class="research-diagnostics">${parts.join(' ')}</p>`;
}

function renderSources(report: ReportJson): string {
  const sources = report.evidenceSources ?? [];
  const entries = sources.map(source => `
    <li id="source-${escAttr(source.sourceId)}">
      <strong>${esc(source.sourceId)}</strong>
      ${isSafeLinkUrl(source.sourceUrl)
        ? `<a href="${escAttr(source.sourceUrl)}">${esc(source.title || source.sourceUrl)}</a>`
        : esc(source.title || source.sourceUrl)}
      <p>Retrieved ${esc(formatDate(source.fetchedAt))}</p>
    </li>`);
  return `<section class="section" id="sources">
    <h2>Research and sources</h2>
    <p>Source excerpts show what the cited pages say. SWOT and proposed actions are interpretations of the available evidence.</p>
    ${renderResearchDiagnostics(report.researchDiagnostics)}
    ${entries.length ? `<ul class="source-list">${entries.join('')}</ul>` : '<p>No source passages were cited in this report.</p>'}
  </section>`;
}

export function renderReportHtml(report: ReportJson): string {
  const generatedLabel = formatDate(report.generatedAt);
  const contactCount = report.businessPlaybook?.contactSourceIds?.filter(id =>
    report.evidenceSources?.some(source => source.sourceId === id && source.contact)).length ?? 0;
  const insufficientBanner = report.insufficientEvidence
    ? `<div class="notice-banner">
        <strong>Insufficient public evidence</strong>
        Public sources for this business could not be reliably retrieved or did not contain
        enough substantiated information. Rather than fill the gap with a plausible-sounding
        guess, this report states that plainly. Findings and recommendations below reflect
        only what could actually be verified.
      </div>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>InsightForge Report — ${esc(report.businessName)}</title>
  <style>${STYLES}</style>
</head>
<body>
  <div class="page">
    <header class="masthead">
      <div class="brand">InsightForge Market Research</div>
      <h1>${esc(report.businessName)}</h1>
      <p class="meta">${esc(report.industry)} &middot; ${esc(report.location)} &middot; Generated ${esc(generatedLabel)}</p>
    </header>

    <nav class="report-index" aria-label="Report sections">
      <a href="#exec-summary">Summary</a>
      ${report.evidenceGaps?.length ? '<a href="#evidence-gaps">Evidence gaps</a>' : ''}
      ${report.competitorPrices?.length ? '<a href="#competitor-prices">Competitor prices</a>' : ''}
      ${report.businessPlaybook ? '<a href="#business-playbook">Entry plan</a><a href="#launch-roadmap">Roadmap</a>' : ''}
      ${contactCount ? '<a href="#provider-contacts">Who to contact</a>' : ''}
      <a href="#sources">Sources</a>
    </nav>

    ${insufficientBanner}

    <div class="stat-row">
      ${renderStatTile(report.findings.length, 'Findings')}
      ${renderStatTile(report.evidenceSourceCount, 'Sources Used')}
      ${report.businessPlaybook ? renderStatTile(contactCount, 'Provider contacts') : renderStatTile(report.recommendations.length, 'Recommendations')}
      ${report.rejectedSourceCount ? renderStatTile(report.rejectedSourceCount, 'Sources Rejected') : ''}
    </div>

    <section class="section" id="exec-summary">
      <h2>Executive Summary</h2>
      <div class="exec-summary"><p>${esc(report.executiveSummary)}</p></div>
    </section>

    ${report.evidenceGaps?.length ? `<section class="section" id="evidence-gaps">
      <h2>${report.insufficientEvidence ? 'Validation plan · No verified sources' : 'Partial research · Evidence gaps and next steps'}</h2>
      <p>${report.insufficientEvidence ? 'Use these steps to collect evidence before committing to a launch.' : 'Use the cited findings and the steps below to check the remaining questions.'}</p>
      ${report.evidenceGaps.map(gap => `<div class="report-card"><h3>${esc(gap.topic)}</h3><p>${esc(gap.nextStep)}</p></div>`).join('')}
    </section>` : ''}

    ${renderCompetitorPrices(report.competitorPrices)}
    ${renderFindingsSection(report.findings)}
    ${renderBusinessPlaybook(report.businessPlaybook, report.evidenceSources)}
    ${renderSwotSection(report.swot)}
    ${renderRecommendationsSection(report.recommendations, report.droppedRecommendationsCount)}
    ${renderCustomQuestionsSection(report.customQuestionAnswers)}
    ${renderSources(report)}

    <footer class="footer">
      <span>InsightForge &mdash; Strategic Business Intelligence, Evidence-Verified</span>
      <span>Generated ${esc(generatedLabel)}</span>
    </footer>
  </div>
</body>
</html>`;
}
