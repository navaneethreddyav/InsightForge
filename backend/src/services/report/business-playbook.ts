import type { BusinessInput, ResearchInput } from '../../core/contracts.js';
import { PLAYBOOK_SECTIONS, type BusinessPlaybook, type CompetitorPrice, type ReportEvidenceSource } from './types.js';

const sectorPlans = {
  footwear: {
    chain: 'Map the chain from upper and lining materials, outsoles, insoles and adhesives through pattern making, sampling, assembly, quality checks and retail. Compare specialist vegan brands, mainstream non-leather ranges and local footwear shops serving the same occasion.',
    buyer: 'Choose one wearer and occasion, such as Hyderabad shoppers comparing everyday flats for work. Ask what they bought last, what they paid, what fit or durability issue they had, and whether vegan materials affected the choice.',
    offer: 'Start with one design and a narrow size run. Compete on fit, a clear exchange policy and a documented material specification. Use a local fitting session to learn which sizes to stock before adding colours or styles.',
    inputs: 'Request quotes from sample makers and small-batch footwear manufacturers. Specify the upper, lining, sockliner, outsole, adhesive, packaging and size grading. Ask for composition declarations for every component and written minimum quantities and lead times.',
    tooling: 'Source a pattern maker or product developer, a sample maker and independent quality support. Use a spreadsheet for the bill of materials and inventory by size. Add a simple catalogue, a payment workflow and an exchange log once orders begin.',
    downside: 'Fit across sizes, returns, wear and material traceability can erase an apparent price advantage. Wear-test the sample and check straps, flex, finish, sole bonding and size consistency. Confirm the exact footwear category against applicable standards before taking payment.',
    medium: 'Collect one signed-off sample, a bill of materials, two written supplier quotes and an inspection checklist by size.',
    costs: 'Pair, packaging, inward freight, outbound delivery, payment fee, exchange reserve and variable acquisition cost.',
  },
  food: {
    chain: 'Map ingredients, preparation, packaging, delivery and ordering. Compare direct providers plus the meals customers already buy or prepare themselves.',
    buyer: 'Pick one delivery area, meal occasion and customer group. Record what they currently pay, what causes a switch, dietary constraints and how consistently they reorder.',
    offer: 'Offer one menu and delivery window to a small group. Define portion, ingredients, allergen handling, delivery radius and what happens when an order is late or wrong.',
    inputs: 'Request ingredient, packaging and small-batch kitchen quotes. Check suppliers for consistency, lead times, traceability, storage requirements and replacement terms before committing to volume.',
    tooling: 'Find kitchen production and food-safety support through local training institutes and established operators. Start with a stock sheet, written production checklist and order log.',
    downside: 'Waste, variable portions, delivery delays and food-safety failures can dominate the economics. Confirm the applicable licensing and handling requirements before production or sale.',
    medium: 'Complete a timed preparation and delivery test, confirm supplier terms, and document storage, labelling and dispatch checks.',
    costs: 'Ingredients, packaging, direct labour, delivery, payment fee, refunds, waste and variable acquisition cost.',
  },
  software: {
    chain: 'Map the workflow from acquisition and onboarding through the first useful result, integrations, support and renewal. Compare competing software, spreadsheets, outsourced work and the customer’s current manual process.',
    buyer: 'Identify the user, economic buyer and person who can block adoption. Ask for a walkthrough of one recent task, its time cost, security constraints and how purchases are approved.',
    offer: 'Pick one recurring workflow. Define the input, time to first result, an acceptance test and a path to export or undo work. Run a manual pilot before building optional integrations.',
    inputs: 'Start with public package registries, GitHub repositories and official API documentation. Check licences, maintenance, data handling, quotas and migration paths. Give contractors one small paid milestone with explicit acceptance tests and IP terms.',
    tooling: 'Recruit through relevant developer communities or referral networks and review a representative work sample. Use issue tracking, source control, backups and error reporting before onboarding customers.',
    downside: 'Integration changes, customer data exposure, unreliable output and support effort can erode margin. Test common failures, check retention settings and write a recoverable operating procedure.',
    medium: 'Deliver the target workflow with a test account, recorded results and a fallback for failures. Confirm any data and security conditions required by pilot customers.',
    costs: 'Hosting, API usage, storage, support time, payment fee, refunds and variable sales or onboarding effort.',
  },
  general: {
    chain: 'Map the value chain from acquiring inputs through producing, delivering and supporting the offer. Compare direct sellers, substitutes and the customer’s current way of solving the problem.',
    buyer: 'Choose one buyer group, one use case and one area you can serve. Ask buyers about recent purchases, budget, decision criteria, alternatives and what stopped them buying previously.',
    offer: 'Write one offer with the buyer, the outcome, the price, the delivery promise and what is included. Test which part makes a buyer switch from their current option.',
    inputs: 'List the materials, tools or subcontracted work needed for one order. Start with trade-body directories, local business associations and supplier catalogues. Request comparable written quotes and samples before choosing a vendor.',
    tooling: 'Assign responsibility for delivery, quality and customer support. Find candidates via industry groups, training institutes, referrals or public employment portals. Trial a small job and document ownership and handover.',
    downside: 'Fixed commitments, supplier dependence and rework can make early sales unprofitable. Define what must be checked before accepting payment, including relevant local rules, product claims and refunds.',
    medium: 'Produce one sample or dry run, name its owner, check quality, and record the actual time, inputs and failure points.',
    costs: 'Direct inputs, fulfilment, payment fees, returns, rework and variable acquisition or support effort.',
  },
};

export function buildBusinessPlaybook(profile: BusinessInput, input: ResearchInput, sources: ReportEvidenceSource[], prices: CompetitorPrice[]): BusinessPlaybook {
  const scope = input.scope.geography;
  const topic = profile.objectives.trim() || input.objective;
  const terms = [profile.industry, topic, input.objective, ...(input.scope.publicSearchQueries ?? [])].join(' ');
  const sector = /\b(?:footwear|footware|sandals?|shoes?)\b/i.test(terms) ? sectorPlans.footwear
    : /\b(?:food|restaurant|meals?|bowls?|kitchen)\b/i.test(terms) ? sectorPlans.food
    : /\b(?:software|SaaS|app|application|digital product)\b/i.test(terms) ? sectorPlans.software : sectorPlans.general;
  const published = sources.filter(source => !source.title.startsWith('Verified resource · '));
  const resources = sources.filter(source => source.title.startsWith('Verified resource · '));
  const contacts = resources.filter(source => source.contact).sort((a, b) => {
    const score = (source: ReportEvidenceSource) => /design and training|prototyp/i.test(source.contact!.role) ? 0 : /manufacturing|private label|software/i.test(source.contact!.role) ? 1 : 2;
    return score(a) - score(b);
  });
  const competitionIds = [...new Set(prices.flatMap(row => [row.productSourceId, row.storeSourceId].filter((id): id is string => !!id)))];
  const priceBenchmark = prices.find(row => row.storeSourceId) ?? prices[0];
  const timing = 'The stages are gates. Advance when the preceding evidence is in place, and repeat a stage when its test fails.';
  const section = (id: typeof PLAYBOOK_SECTIONS[number], title: string, status: BusinessPlaybook['sections'][number]['status'], points: string[], sourceIds: string[] = []) =>
    ({ id, title, status, points, sourceIds });
  return { topic, geography: scope, contactSourceIds: contacts.map(source => source.sourceId), decisionAnswers: [
    { question: 'Which competitor prices can inform my offer?', basis: prices.length ? 'Verified evidence' : 'Evidence gap',
      answer: prices.length ? prices.map(row => `${row.brand} lists ${row.product} at ${row.from ? 'from ' : ''}₹${row.amount.toLocaleString('en-IN')} online${row.storeSourceId ? ` and has a store listing in ${scope}` : ''}.`).join(' ')
        : 'This run did not verify comparable published product prices. Compare one equivalent offer, service level and delivery area before setting a test price.', sourceIds: competitionIds },
    { question: 'Who can help me build, supply or staff it?', basis: contacts.length ? 'Verified evidence' : 'Evidence gap',
      answer: contacts.length ? contacts.slice(0, 4).map(source => `${source.contact!.organisation} publishes a contact route for ${source.contact!.role.toLowerCase()}.`).join(' ') + ' Use the contact list for the appropriate brief and ask for scope, price and availability.'
        : 'This run found no verified providers for the requested market. Start with the sourcing steps below and confirm capability and public contact details before sharing a brief.',
      sourceIds: contacts.slice(0, 4).map(source => source.sourceId) },
    { question: 'What should I do to reach my first sale?', basis: 'Suggested action', answer: sector.offer + ' Follow the launch roadmap and require a paid, delivered order before scaling up.', sourceIds: [] },
    { question: 'What do we still need to prove?', basis: 'Evidence gap', answer: 'Validate buying intent with paid orders, confirm vendor quotes and calculate contribution using delivered costs. Verify availability, lead times and customer terms for the exact offer.', sourceIds: [] },
  ], sections: [
    section('industry', 'Industry and business model', 'partial', [sector.chain,
      `For ${scope}, record which part of the chain you will own and which part you will outsource. Compare channels by selling price, fulfilment time, reliability and customer access. Local market size and growth require separate data.`]),
    section('customers', 'Customers and demand', 'insufficient', [sector.buyer,
      'Track interviews, people who choose the offer at the displayed price, paid orders and repeat orders separately. A small opt-in list can rank early interest. Use actual orders to validate demand.']),
    section('competition', 'Competitors and substitutes', prices.length ? 'partial' : 'insufficient', [
      priceBenchmark ? `Use ${priceBenchmark.brand} as an advertised price benchmark for a comparable product. Match the use case, materials, service and return terms before comparing prices.`
        : 'Build a live comparison of direct competitors, substitutes and the status quo. Capture a dated product link, price, service terms and local coverage for each comparable offer.',
      'The sampled sources show advertised offers or listed locations where cited. Check availability for the exact product, branch pricing, market share and operating volume before drawing a wider market conclusion.',
    ], competitionIds.length ? competitionIds : published.slice(0, 3).map(source => source.sourceId)),
    section('strategy', 'Entry and positioning', 'partial', [sector.offer,
      'Choose one channel you can serve personally. Use an offer sheet showing price, terms and delivery promise. Change one element at a time and track which messages generate qualified inquiries and orders.']),
    section('sourcing', 'Materials, software and people', resources.length ? 'partial' : 'insufficient', [sector.inputs, sector.tooling,
      resources.length ? 'Use the contact list for named providers and public enquiry routes. Ask for samples, written quotes, minimum orders, references and backup options. Availability and fit require confirmation.'
        : 'Supplier names, hiring availability and vendor prices are open. Start with the channels above and record at least two credible options for each critical dependency.',
    ], resources.map(source => source.sourceId)),
    section('economics', 'Pricing and unit economics', 'partial', [
      `Cost one real order before choosing a price. Include ${sector.costs}`,
      'Contribution per order equals net selling price less variable costs. Break-even orders equal fixed costs divided by positive contribution per order, rounded up. Build three cases by changing demand, cost and returns. Use written quotes and actual pilot costs as inputs.',
      'Keep a cash forecast for deposits, inventory or supplier payments, refunds and when customer payments settle. Pause expansion if the lower-volume or higher-cost case runs out of cash.',
    ], priceBenchmark ? [priceBenchmark.productSourceId] : []),
    section('risks', 'Advantages, disadvantages and checks', 'partial', [
      'A focused launch makes feedback easier to interpret and limits initial commitments. A narrow offer can also limit volume, depend on one vendor or leave a gap in the range. Compare these trade-offs in the pilot.',
      sector.downside, 'Confirm registrations, product or service rules, taxes, claims and customer terms appropriate to the jurisdiction before launch. This report does not determine applicability for a specific SKU or company.',
    ], resources.filter(source => /Indian Standards/.test(source.title)).map(source => source.sourceId)),
    section('operations', 'How to sustain the business', 'partial', [
      'Give each operating metric an owner. Review enquiries, paid conversion, contribution per order, on-time fulfilment, defects, returns, repeat orders and cash weekly. Retain what improves contribution and buyer experience.',
      'Write a repeatable order-to-delivery checklist. Qualify a backup supplier, document complaints and exchanges, and set a reorder trigger based on actual sales and lead time. Expand one product or channel at a time after the process is stable.']),
    section('coverage', 'Sources, methods and open evidence', sources.length ? 'partial' : 'insufficient', [
      'Cited product offers and publisher records are dated in Sources. Strategy, scenarios and the roadmap are proposed tests. Budget, demand, profitability, supplier availability and local inventory require case-specific inputs.', timing,
    ], sources.map(source => source.sourceId)),
  ], roadmap: [
    { stage: 0, title: 'Define the idea', work: 'Write one page with the buyer, problem, geography, offer and the assumptions that could stop the project.', gate: 'One buyer group and a testable problem are agreed.' },
    { stage: 1, title: 'Validate the market', work: 'Interview potential buyers and compare the alternatives they actually use. Record price, source and reason for choosing each option.', gate: 'Recent buying behaviour and the reason for choosing your offer can be described from records.' },
    { stage: 2, title: 'Specify the offer and sourcing', work: 'Write the test offer, cost ceiling, delivery promise and acceptance checks. Shortlist vendors and people.', gate: 'Input quotes and a feasible delivery plan support the pilot.' },
    { stage: 3, title: 'Prototype and cost it', work: sector.medium, gate: 'A real sample or dry run meets the acceptance checks and yields a contribution estimate.' },
    { stage: 4, title: 'Prepare the pilot', work: 'Confirm applicable requirements, establish customer terms, and try the entire order, payment, delivery and refund flow.', gate: 'One order can be accepted, delivered and supported end to end.' },
    { stage: 5, title: 'Make the first sale', work: 'Offer a small number of units or slots to the chosen customer group. Collect payment, fulfil and ask why they bought.', gate: 'At least one paying customer receives the offer on the promised terms and the costs are recorded.' },
    { stage: 6, title: 'Decide whether to repeat', work: 'Review the first orders, contribution, defects, returns and buyer feedback. Adjust one weak assumption before running another batch.', gate: 'A repeatable operating checklist, cash plan and improvement target are ready.' },
  ] };
}
