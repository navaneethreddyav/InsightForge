import { z } from 'zod';

export type Capability = 'reasoning' | 'classification' | 'review';

export interface ModelRoute {
  id: string;
  provider: string;
  localModelFamily?: 'gemma' | 'qwen';
  capabilities: readonly Capability[];
  allowPrivateData: boolean;
  generate(call: ModelCall): Promise<{ value: unknown; inputTokens: number; outputTokens: number }>;
}

export function isIndependentRoute(candidate: ModelRoute, author: ModelRoute): boolean {
  return candidate.id !== author.id && (
    candidate.provider !== author.provider ||
    (candidate.provider === 'ollama' && !!candidate.localModelFamily &&
      !!author.localModelFamily && candidate.localModelFamily !== author.localModelFamily)
  );
}

export interface ModelCall {
  instruction: string;
  data: unknown;
  schema: Record<string, unknown>;
  maxInputTokens: number;
  maxOutputTokens: number;
  signal: AbortSignal;
}

interface Request {
  capability: Capability;
  containsPrivateData: boolean;
  authorRouteId?: string;
  signal: AbortSignal;
  instruction: string;
  data: unknown;
}

/** The caller reserves usage in the job ledger before starting this activity. */
export async function generateStructured<T>(
  routes: readonly ModelRoute[], request: Request, schema: z.ZodType<T>,
  budget: { inputTokens: number; outputTokens: number },
): Promise<{ value: T; routeId: string; inputTokens: number; outputTokens: number }> {
  const author = routes.find(route => route.id === request.authorRouteId);
  if (request.capability === 'review' && !author) throw new Error('Review requires the author route.');
  const route = routes.find(candidate => candidate.capabilities.includes(request.capability) &&
    (!request.containsPrivateData || candidate.allowPrivateData) &&
    (request.capability !== 'review' || (author !== undefined && isIndependentRoute(candidate, author))));
  if (!route) throw new Error('No approved model route for this task.');
  let repair = false;
  const jsonSchema = z.toJSONSchema(schema);
  let inputUsed = 0;
  let outputUsed = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    request.signal.throwIfAborted();
    const maxInputTokens = budget.inputTokens - inputUsed;
    const maxOutputTokens = budget.outputTokens - outputUsed;
    if (maxInputTokens <= 0 || maxOutputTokens <= 0) break;
    const output = await route.generate({
      instruction: request.instruction + (repair ? ' Return a corrected value matching the required JSON schema.' : ''),
      data: request.data, schema: jsonSchema, maxInputTokens, maxOutputTokens, signal: request.signal,
    });
    if (!Number.isSafeInteger(output.inputTokens) || output.inputTokens < 0 ||
        !Number.isSafeInteger(output.outputTokens) || output.outputTokens < 0) throw new Error('Invalid model usage.');
    inputUsed += output.inputTokens;
    outputUsed += output.outputTokens;
    if (inputUsed > budget.inputTokens || outputUsed > budget.outputTokens) throw new Error('Model usage exceeded the reservation.');
    const parsed = schema.safeParse(output.value);
    if (parsed.success) return { value: parsed.data, routeId: route.id, inputTokens: inputUsed, outputTokens: outputUsed };
    repair = true;
  }
  throw new Error('No valid structured model response.');
}
