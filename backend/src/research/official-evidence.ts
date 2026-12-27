import { z } from 'zod';
import type { ReportEvidenceSource } from '../services/report/types.js';

export const indicators = {
  population: { code: 'SP.POP.TOTL', label: 'Total population', unit: 'people' },
  gdp: { code: 'NY.GDP.MKTP.CD', label: 'Gross domestic product', unit: 'current US dollars' },
} as const;
export type Indicator = keyof typeof indicators;

const observation = z.object({
  indicator: z.object({ id: z.string() }),
  countryiso3code: z.literal('IND'),
  date: z.string().regex(/^\d{4}$/),
  value: z.number().finite().nullable(),
});
const responseSchema = z.tuple([
  z.object({ sourceid: z.union([z.literal('2'), z.literal(2)]) }),
  z.array(observation).nullable(),
]);

export async function worldBankIndia(
  indicator: Indicator, signal: AbortSignal, transport = fetch,
): Promise<Omit<ReportEvidenceSource, 'sourceId'> | null> {
  const series = indicators[indicator];
  const url = new URL(`https://api.worldbank.org/v2/country/IND/indicator/${series.code}`);
  url.search = new URLSearchParams({ source: '2', format: 'json', per_page: '8' }).toString();
  const response = await transport(url, { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('Official indicator service did not return data.');
  }
  const [, observations] = responseSchema.parse(await response.json());
  const latest = observations
    ?.filter(row => row.value !== null && row.indicator.id === series.code)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!latest) return null;
  return {
    title: `World Bank World Development Indicators · India · ${series.label}`,
    sourceUrl: url.href,
    fetchedAt: new Date().toISOString(),
    passage: `World Development Indicators records India’s ${series.label.toLowerCase()} in ${latest.date} as ${latest.value} ${series.unit}. This observation is national in scope.`,
  };
}
