// Resolves model aliases (sonnet | opus | haiku) to the newest model id in that family
// via the Anthropic SDK's models.list() (same credentials/base URL as the messages call).
// Cached per process (successes only). Never falls back to a hard-coded id.

import Anthropic from "@anthropic-ai/sdk";

const FAMILIES = ["haiku", "sonnet", "opus"];
const cache = new Map<string, string>();

export type ModelLister = {
  models: { list(params?: { limit?: number }): AsyncIterable<{ id: string; created_at: string }> };
};

export async function resolveModel(
  model: string,
  client: ModelLister = new Anthropic(),
): Promise<string> {
  if (!FAMILIES.includes(model)) return model;

  const cached = cache.get(model);
  if (cached) return cached;

  const prefix = `claude-${model}-`;
  let best: { id: string; created: number } | undefined;

  try {
    for await (const m of client.models.list({ limit: 1000 })) {
      if (!m.id.startsWith(prefix)) continue;
      const created = Date.parse(m.created_at);
      if (Number.isNaN(created)) {
        throw new Error(`model "${m.id}" has a missing or invalid created_at (${String(m.created_at)})`);
      }
      if (!best || created > best.created) best = { id: m.id, created };
    }
  } catch (err) {
    throw new Error(
      `Cannot resolve model alias "${model}": ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (!best) {
    throw new Error(`Cannot resolve model alias "${model}": no model id starts with "${prefix}"`);
  }

  console.error(`Resolved model alias "${model}" -> ${best.id}`);
  cache.set(model, best.id);
  return best.id;
}

export function clearModelCache(): void {
  cache.clear();
}
