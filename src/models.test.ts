import { beforeEach, expect, test } from "bun:test";
import { clearModelCache, resolveModel } from "./models.ts";

process.env.ANTHROPIC_API_KEY = "test-key";

function mockFetch(pages: object[]) {
  const urls: string[] = [];
  const impl = (async (url: string) => {
    urls.push(url);
    return new Response(JSON.stringify(pages[urls.length - 1]), { status: 200 });
  }) as unknown as typeof fetch;
  return { impl, urls };
}

beforeEach(() => clearModelCache());

test("picks newest model in family across pages, caches result", async () => {
  const { impl, urls } = mockFetch([
    {
      data: [
        { id: "claude-sonnet-4-5", created_at: "2025-09-29T00:00:00Z" },
        { id: "claude-opus-9", created_at: "2030-01-01T00:00:00Z" },
      ],
      has_more: true,
      last_id: "claude-opus-9",
    },
    { data: [{ id: "claude-sonnet-5-5", created_at: "2026-06-01T00:00:00Z" }], has_more: false },
  ]);
  expect(await resolveModel("sonnet", impl)).toBe("claude-sonnet-5-5");
  expect(urls[1]).toContain("after_id=claude-opus-9");
  expect(await resolveModel("sonnet", impl)).toBe("claude-sonnet-5-5");
  expect(urls.length).toBe(2);
});

test("full model id passes through without network", async () => {
  const { impl, urls } = mockFetch([]);
  expect(await resolveModel("claude-sonnet-4-5", impl)).toBe("claude-sonnet-4-5");
  expect(urls.length).toBe(0);
});

test("fails loudly when no match or HTTP error", async () => {
  const none = mockFetch([{ data: [{ id: "claude-opus-5", created_at: "2026-01-01T00:00:00Z" }] }]);
  await expect(resolveModel("haiku", none.impl)).rejects.toThrow(/no model id starts with/);
  const bad = (async () => new Response("no", { status: 401 })) as unknown as typeof fetch;
  await expect(resolveModel("haiku", bad)).rejects.toThrow(/HTTP 401/);
});
