import { z } from 'zod';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import type { ModelRoute } from './gateway.js';

function parseJson(value: string): unknown {
  try { return JSON.parse(value); } catch { return null; }
}

const ollamaCounts = z.object({
  prompt_eval_count: z.number().int().nonnegative(), eval_count: z.number().int().nonnegative(),
});

async function readOllamaReview(response: Response) {
  if (!response.body) throw new Error('Local reviewer returned an empty result.');
  const input = Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]);
  const lines = createInterface({ input, crlfDelay: Infinity });
  const chunks: string[] = [];
  let length = 0;
  try {
    for await (const line of lines) {
      if (!line.trim()) continue;
      const parsed = z.object({ done: z.boolean(), response: z.string() }).parse(parseJson(line));
      length += parsed.response.length;
      if (length > 32_000) throw new Error('Local review is too large.');
      chunks.push(parsed.response);
      if (parsed.done) {
        const usage = ollamaCounts.parse(parseJson(line));
        return { value: parseJson(chunks.join('')), inputTokens: usage.prompt_eval_count, outputTokens: usage.eval_count };
      }
    }
    throw new Error('Local reviewer did not finish its result.');
  } finally {
    lines.close();
    input.destroy();
  }
}

export function localOllama(model: string, transport = fetch, localReviewer = false): ModelRoute {
  if (localReviewer && model !== 'qwen3:4b') throw new Error('This local reviewer is configured for qwen3:4b.');
  return {
    id: 'ollama:' + model, provider: 'ollama', capabilities: localReviewer ? ['review'] : ['reasoning', 'classification'],
    localModelFamily: localReviewer ? 'qwen' : model === 'gemma3:4b' ? 'gemma' : undefined,
    allowPrivateData: true,
    async generate(call) {
      const data = JSON.stringify(call.data);
      if (data.length + call.instruction.length > call.maxInputTokens * 2) throw new Error('Model input is too large.');
      const response = await transport('http://127.0.0.1:11434/api/generate', {
        method: 'POST', redirect: 'error', signal: call.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model, system: call.instruction, prompt: data, format: call.schema, stream: localReviewer, keep_alive: 0,
          ...(localReviewer ? { think: false } : {}),
          options: { num_predict: call.maxOutputTokens, num_ctx: localReviewer && data.length > 9000 ? 8192 : 4096, temperature: 0 },
        }),
      });
      if (!response.ok) { await response.body?.cancel(); throw new Error('Local model did not return a result.'); }
      if (localReviewer) return readOllamaReview(response);
      const result = ollamaCounts.extend({ response: z.string() }).parse(await response.json());
      return { value: parseJson(result.response), inputTokens: result.prompt_eval_count, outputTokens: result.eval_count };
    },
  };
}

export function anthropicReview(key: string, model: string, transport = fetch): ModelRoute {
  return {
    id: 'anthropic:' + model, provider: 'anthropic', capabilities: ['review'], allowPrivateData: true,
    async generate(call) {
      const data = JSON.stringify(call.data);
      if (data.length + call.instruction.length > call.maxInputTokens * 2) throw new Error('Review input is too large.');
      const response = await transport('https://api.anthropic.com/v1/messages', {
        method: 'POST', redirect: 'error', signal: call.signal,
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model, system: call.instruction, messages: [{ role: 'user', content: data }],
          max_tokens: call.maxOutputTokens, output_config: { format: { type: 'json_schema', schema: call.schema } },
        }),
      });
      if (!response.ok) { await response.body?.cancel(); throw new Error('Independent reviewer did not return a result.'); }
      const result = z.object({
        content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
        usage: z.object({ input_tokens: z.number().int().nonnegative(), output_tokens: z.number().int().nonnegative() }),
      }).parse(await response.json());
      return {
        value: parseJson(result.content.find(block => block.type === 'text')?.text ?? ''),
        inputTokens: result.usage.input_tokens,
        outputTokens: result.usage.output_tokens,
      };
    },
  };
}
