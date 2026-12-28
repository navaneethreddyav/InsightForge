import { z } from 'zod';

const shortText = z.string().trim().min(1).max(160);
const onlyHttp = z.url({ protocol: /^https?$/ });
export const uuid = z.uuid();
export const publicSearchInput = z.strictObject({ query: z.string().trim().min(3).max(300) });
export const workspaceInput = z.strictObject({ name: shortText });
export const businessInput = z.strictObject({
  name: shortText,
  industry: shortText,
  location: shortText,
  stage: shortText,
  audience: z.string().trim().min(1).max(1000),
  objectives: z.string().trim().min(1).max(1500),
  budget: z.strictObject({ amount: z.number().nonnegative().finite(), currency: z.string().regex(/^[A-Z]{3}$/) }).optional(),
  websiteUrl: onlyHttp.optional(),
});
export const researchInput = z.strictObject({
  businessId: uuid,
  objective: z.string().trim().min(1).max(1500),
  recipientEmail: z.string().trim().max(254).pipe(z.email()).optional(),
  questions: z.array(z.string().trim().min(1).max(300)).max(10).default([]),
  scope: z.strictObject({
    geography: shortText,
    competitors: z.array(shortText).max(10).default([]),
    publicSearchQueries: z.array(publicSearchInput.shape.query).min(1).max(2).optional(),
    publicQuestionSearches: z.array(z.strictObject({
      questionId: z.string().regex(/^Q(?:[1-9]|10)$/), query: publicSearchInput.shape.query,
    })).max(2).optional(),
    references: z.array(z.strictObject({
      sourceUrl: z.url({ protocol: /^https$/ }).max(500).refine(value => {
        const url = new URL(value);
        return !url.username && !url.password;
      }, 'Do not include credentials in a source URL.'),
      title: shortText,
      passage: z.string().trim().min(25).max(500),
    })).max(4).optional(),
  }),
  depth: z.enum(['standard', 'deep']).default('standard'),
  fileIds: z.array(uuid).max(0).default([]),
});
export type BusinessInput = z.infer<typeof businessInput>;
export type ResearchInput = z.infer<typeof researchInput>;
