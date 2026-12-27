interface BusinessTopic { objectives: string; industry: string; location: string }

const genericTerms = new Set(('a about all an analyse analyze and are assess at benchmarks business businesses check compare comparison competition competitive competitor competitors current demand differences discover do entry evaluate existing explore field find for gap gaps get how idea ideas in industry into is it its know learn look market my of opportunities opportunity options or our out plan plans point points price prices pricing pricings research search sector see service services start strategy strengths study the their them these this to understand versus vs want weak weaknesses what which who will with').split(' '));
const terms = (value: string) => value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export function suggestQuestionSearches(questions: string[], geography: string, marketPreview: string) {
  const topic = marketPreview.trim();
  if (!topic) return [];
  return questions.map((question, index) => ({ question: question.trim(), questionId: `Q${index + 1}` }))
    .filter(({ question }) => question && !/^how (?:can|do|should|would) (?:i|we) (?:start|enter|break into|get into|launch)/i.test(question))
    .slice(0, 2).map(({ question, questionId }) => ({ questionId, query:
      (/\bai agents?\b/i.test(question) && /\b(?:what|which|examples?|list)\b/i.test(question)
        ? 'AI agent products official documentation prebuilt business workflow agents'
        : `${question.replace(/[?.!]+$/, '').slice(0, 120)} ${topic.slice(0, 100)} ${geography.slice(0, 45)} official sources`).slice(0, 300),
    }));
}

export function suggestPublicSearch(objective: string, geography: string, profile?: BusinessTopic) {
  const brief = objective.trim();
  const normalBrief = brief.replace(/^toi\s+/i, 'to ').replace(/\bseach\b/gi, 'search');
  const locationTerms = new Set(terms(geography));
  const objectiveTerms = terms(normalBrief.replace(/\b(?:exising|exisiting)\b/gi, 'existing'));
  const useProfile = !!profile && objectiveTerms.every(term => genericTerms.has(term) || locationTerms.has(term));
  const topic = (useProfile ? profile.objectives.trim() || profile.industry : brief)
    .replace(/^(?:making|building|selling|launching)\s+/i, '')
    .replace(/\bfootware\b/gi, 'footwear')
    .replace(/\baffortable\b/gi, 'affordable');
  const city = geography.trim();
  const places = profile?.location.split(',').map(place => place.trim()) ?? [];
  const sameArea = places.some(place => place.toLowerCase() === city.split(',')[0].trim().toLowerCase());
  const region = sameArea ? places.at(-1) || city : city;
  const isService = /\b(?:software|SaaS|consulting|staffing)\b/i.test(topic);
  if (useProfile && /\b(?:manpower|staffing|recruitment)\b/i.test(topic)) {
    return {
      fromProfile: true,
      primary: `manpower staffing agencies ${city} contract staffing services`.trim().slice(0, 300),
      secondary: `contract staffing recruitment agency ${city} published prices fees employer quotes`.trim().slice(0, 300),
    };
  }
  if (useProfile && /\bbowls?\b/i.test(topic) && /\b(?:food|meal|healthy|protein|salad)\b/i.test(topic)) {
    return {
      fromProfile: true,
      primary: `healthy food bowls ${city} restaurant menu prices`.trim().slice(0, 300),
      secondary: `protein bowls quinoa salad bowls ${city} restaurant official menu`.trim().slice(0, 300),
    };
  }
  return {
    fromProfile: useProfile,
    primary: topic ? [topic.slice(0, 180), city, useProfile ? (isService ? 'market and competitors' : 'stores and product listings') : ''].filter(Boolean).join(' ').slice(0, 300) : '',
    secondary: useProfile && topic && !isService ? `${topic.slice(0, 180)} ${region} brands product catalogue online shop`.trim().slice(0, 300) : '',
  };
}
