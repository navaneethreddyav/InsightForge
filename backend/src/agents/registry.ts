export const roles = {
  A01: ['Lead Contractor', 'reasoning'],
  A02: ['Research Planner', 'reasoning'],
  A03: ['Market Research', 'reasoning'],
  A04: ['Competitor Intelligence', 'reasoning'],
  A05: ['Customer Intelligence', 'reasoning'],
  A06: ['Industry Analyst', 'reasoning'],
  A07: ['Customer Sentiment', 'classification'],
  A08: ['Geographic Intelligence', 'reasoning'],
  A09: ['Growth Strategist', 'reasoning'],
  A10: ['Risk Analyst', 'reasoning'],
  A11: ['Financial Intelligence', 'reasoning'],
  A12: ['Pricing and Revenue Optimisation', 'reasoning'],
  A13: ['Business Model Analyst', 'reasoning'],
  A14: ['Regulatory and Compliance', 'reasoning'],
  A15: ['Scenario Simulation', 'reasoning'],
  A16: ['Opportunity Discovery', 'reasoning'],
  A17: ['Report Architect', 'reasoning'],
  A18: ['Independent Quality Assurance', 'review'],
  A19: ['Delivery and Communication', 'deterministic'],
  A20: ['Workflow Supervisor', 'deterministic'],
} as const;

export type RoleId = keyof typeof roles;
const signals: Partial<Record<RoleId, RegExp>> = {
  A03: /market|demand|industry size/i,
  A04: /competit|positioning|compar/i,
  A05: /customer|segment|purchase/i,
  A06: /industry|sector|trend/i,
  A07: /review|sentiment|complaint/i,
  A08: /geograph|regional|city|location|expansion/i,
  A09: /growth|acquisition|launch|go.to.market/i,
  A10: /risk|threat|assumption/i,
  A11: /cost|margin|revenue|profit|break.even|cash flow/i,
  A12: /pric|tier|discount/i,
  A13: /business model|feasib|operat/i,
  A14: /regulat|compliance|licen[cs]|legal/i,
  A15: /scenario|sensitivity|projection/i,
  A16: /opportunit|niche|und[ei]rserved|partner/i,
};

export interface ResearchBudget {
  inputTokens: number;
  outputTokens: number;
  searches: number;
  extractions: number;
  parallelCalls: number;
}

export function specialistPlan(objective: string, questions: readonly string[], depth: 'standard' | 'deep') {
  const brief = [objective, ...questions].join(' ');
  const matched = (Object.keys(signals) as RoleId[]).filter(id => signals[id]?.test(brief));
  const requiresHumanReview = matched.includes('A14');
  const prioritised: RoleId[] = requiresHumanReview ? ['A14', ...matched] : matched;
  const specialists = [...new Set<RoleId>([...prioritised, 'A03', 'A10', 'A05'])].slice(0, Math.max(3, Math.min(matched.length, 7)));
  const scale = depth === 'deep' ? 3 : 1;
  const budget: ResearchBudget = {
    inputTokens: 100_000 * scale, outputTokens: 20_000 * scale, searches: 24 * scale,
    extractions: 30 * scale, parallelCalls: 3,
  };
  return { specialists, budget, requiresHumanReview, questionIds: questions.map((_, index) => `Q${index + 1}`) };
}
