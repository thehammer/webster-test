// Resolves model aliases (sonnet | opus | haiku) to the newest model id in that family
// via the Anthropic Models API. Cached per process. Never falls back to a hard-coded id.

const FAMILIES = ["haiku", "sonnet", "opus"];
const MODELS_URL = "https://api.anthropic.com/v1/models";
const cache = new Map<string, string>();

type ModelsPage = {
  data: { id: string; created_at: string }[];
  has_more?: boolean;
  last_id?: string | null;
};

export async function resolveModel(
  model: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  if (!FAMILIES.includes(model)) return model;

  const cached = cache.get(model);
  if (cached) return cached;

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error(`Cannot resolve model alias "${model}": ANTHROPIC_API_KEY is not set`);
  }

  const prefix = `claude-${model}-`;
  let best: { id: string; created: number } | undefined;
  let afterId: string | undefined;

  while (true) {
    const url = new URL(MODELS_URL);
    url.searchParams.set("limit", "1000");
    if (afterId) url.searchParams.set("after_id", afterId);

    let res: Response;
    try {
      res = await fetchImpl(url.toString(), {
        headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      });
    } catch (err) {
      throw new Error(
        `Cannot resolve model alias "${model}": ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    if (!res.ok) {
      throw new Error(`Cannot resolve model alias "${model}": Models API returned HTTP ${res.status}`);
    }

    const page = (await res.json()) as ModelsPage;
    for (const m of page.data ?? []) {
      if (!m.id.startsWith(prefix)) continue;
      const created = Date.parse(m.created_at);
      if (!best || created > best.created) best = { id: m.id, created };
    }

    if (!page.has_more || !page.last_id) break;
    afterId = page.last_id;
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
