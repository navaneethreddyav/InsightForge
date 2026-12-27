interface BusinessTopic { objectives: string; industry: string; location: string }

const vagueObjective = /^(?:to\s+)?(?:know|learn|find out|research|understand|explore|look into|search|find)(?:\s+(?:more|about|for|in|a|an|this|the|market|opportunit(?:y|ies)|it|idea|field|business|thing|sector))*[\s.!?]*$/i;
const profileReference = /\b(?:my|our|this) (?:business |product )?idea\b|^\s*(?:prices?|pricing|competitors?|market gaps?|weak points?)\s*[.!?]*$/i;

export function suggestPublicSearch(objective: string, geography: string, profile?: BusinessTopic) {
  const brief = objective.trim();
  const normalBrief = brief.replace(/^toi\s+/i, 'to ').replace(/\bseach\b/gi, 'search');
  const useProfile = !!profile && (!brief || vagueObjective.test(normalBrief) || profileReference.test(normalBrief));
  const topic = (useProfile ? profile.objectives.trim() || profile.industry : brief)
    .replace(/^(?:making|building|selling|launching)\s+/i, '')
    .replace(/\bfootware\b/gi, 'footwear')
    .replace(/\baffortable\b/gi, 'affordable');
  const city = geography.trim();
  const places = profile?.location.split(',').map(place => place.trim()) ?? [];
  const sameArea = places.some(place => place.toLowerCase() === city.split(',')[0].trim().toLowerCase());
  const region = sameArea ? places.at(-1) || city : city;
  const isService = /\b(?:software|SaaS|consulting|staffing)\b/i.test(topic);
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
