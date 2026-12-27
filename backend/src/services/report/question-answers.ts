import type { CustomQuestionAnswer, ReportEvidenceSource } from './types.js';

const unobserved = /\b(?:willing(?:ness)?|demand|taste|interest|retention|sales volume|conversion|preferences?|market share|in stock|will .* buy|how many .* sell|should .* charge)\b/i;
const pricing = /\b(?:prices?|pricing|priced|costs?|fees?|how much)\b/i;

export function researchAnswer(question: string, questionId: string, sources: ReportEvidenceSource[]): CustomQuestionAnswer | undefined {
  if (unobserved.test(question)) {
    const stock = /\bin stock\b/i.test(question);
    return { question, questionId, basis: 'INSUFFICIENT_EVIDENCE',
      answer: stock ? 'Publisher listings do not establish current stock for the requested branch, size or variant.'
        : 'The available sources do not measure the customer behaviour or commercial outcome in this question.',
      nextStep: stock ? 'Confirm the exact item and size with the branch before quoting delivery.'
        : 'State the offer and price to target buyers, record paid orders or repeat purchases as appropriate, and compare the result with the proposed target.' };
  }
  const contactQuestion = /\b(?:contact|hire|staffing|manpower|manufactur(?:ers?|ing)|prototypes?|prototyping|suppliers?)\b|\bwho\b.*\b(?:build|develop)\b/i.test(question);
  if (contactQuestion && !pricing.test(question)) {
    const role = /software|developer|website|app\b/i.test(question) ? /software/i
      : /staffing|hire|manpower|recruit/i.test(question) ? /staffing|recruitment/i
      : /manufactur|supplier/i.test(question) ? /manufacturing|OEM/i
      : /hardware/i.test(question) ? /hardware prototyping/i : /prototype|prototyping/i.test(question) ? /prototyping|design and training/i : undefined;
    const matching = sources.filter(source => source.contact && (!role || role.test(source.contact.role))).slice(0, 3);
    if (!matching.length) return { question, questionId, basis: 'INSUFFICIENT_EVIDENCE',
      answer: 'This run did not verify a public contact for the requested service.', nextStep: 'Check current sector directories and validate the provider’s official services and enquiry page before sharing a brief.' };
    return { question, questionId, basis: 'FACT',
      answer: matching.map(source => `${source.contact!.organisation} (${source.contact!.location}) lists ${source.contact!.role.toLowerCase()} enquiries through its ${source.contact!.channel.toLowerCase()}.`).join(' '),
      evidence: matching.map(source => ({ sourceId: source.sourceId, passage: source.passage })),
      nextStep: matching[0].contact!.ask };
  }
  if (!pricing.test(question)) return;
  if (/\b(?:average|all-in|branch prices?|in-store price|wholesale|shipping|delivery price|landed cost)\b/i.test(question)) return {
    question, questionId, basis: 'INSUFFICIENT_EVIDENCE', answer: 'The available sources do not establish the requested price or cost measure.',
    nextStep: 'Request itemised, dated quotes for the same specifications, quantities and delivery terms. Compare all fees before estimating a typical cost.' };
  if (!/\b(?:online|advertis(?:e|ed)|listed|publish(?:ed|es)|competitors?|retailers?)\b/i.test(question)) return;
  const products = sources.filter(source => source.market?.kind === 'product');
  const mentioned = products.filter(source => source.market?.kind === 'product' &&
    (question.toLowerCase().includes(source.market.brand.toLowerCase()) || question.toLowerCase().includes(source.market.product.toLowerCase())));
  const matching = (mentioned.length ? mentioned : /\b(?:competitors|retailers|compare)\b/i.test(question) ? products : []).slice(0, 3);
  if (!matching.length) return;
  return { question, questionId, basis: 'FACT',
    answer: matching.map(source => source.market?.kind === 'product'
      ? `${source.market.brand} lists ${source.market.product} at ${source.market.from ? 'from ' : ''}₹${source.market.amount.toLocaleString('en-IN')} online.` : '').join(' '),
    evidence: matching.map(source => ({ sourceId: source.sourceId, passage: source.passage })),
    nextStep: 'Compare the same product type, delivery and exchange terms. Confirm the exact branch or variant price before using it in a purchase decision.' };
}
