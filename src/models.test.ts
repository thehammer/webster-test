import { beforeEach, expect, test } from "bun:test";
import { clearModelCache, resolveModel, type ModelLister } from "./models.ts";

type Info = { id: string; created_at: string };

function mockClient(items: Info[]) {
  let calls = 0;
  const client: ModelLister = {
    models: {
      list() {
        calls++;
        return (async function* () {
          yield* items;
        })();
      },
    },
  };
  return { client, calls: () => calls };
}

function failingClient(err: Error): ModelLister {
  return {
    models: {
      list() {
        return (async function* () {
          throw err;
        })();
      },
    },
  };
}

beforeEach(() => clearModelCache());

test("picks newest model in family across pages, caches result", async () => {
  const { client, calls } = mockClient([
    { id: "claude-sonnet-4-5", created_at: "2025-09-29T00:00:00Z" },
    { id: "claude-opus-9", created_at: "2030-01-01T00:00:00Z" },
    { id: "claude-sonnet-5-5", created_at: "2026-06-01T00:00:00Z" },
  ]);
  expect(await resolveModel("sonnet", client)).toBe("claude-sonnet-5-5");
  expect(await resolveModel("sonnet", client)).toBe("claude-sonnet-5-5");
  expect(calls()).toBe(1);
});

test("full model id passes through without network", async () => {
  const { client, calls } = mockClient([]);
  expect(await resolveModel("claude-sonnet-4-5", client)).toBe("claude-sonnet-4-5");
  expect(calls()).toBe(0);
});

test("throws when no model matches the family", async () => {
  const { client } = mockClient([{ id: "claude-opus-5", created_at: "2026-01-01T00:00:00Z" }]);
  await expect(resolveModel("haiku", client)).rejects.toThrow(/no model id starts with/);
});

test("throws on network or API error, and does not cache the failure", async () => {
  await expect(resolveModel("haiku", failingClient(new Error("401 unauthorized")))).rejects.toThrow(
    /Cannot resolve model alias "haiku".*401/,
  );
  const { client } = mockClient([{ id: "claude-haiku-5", created_at: "2026-01-01T00:00:00Z" }]);
  expect(await resolveModel("haiku", client)).toBe("claude-haiku-5");
});

test("throws when credentials are missing", async () => {
  const saved = { key: process.env.ANTHROPIC_API_KEY, tok: process.env.ANTHROPIC_AUTH_TOKEN };
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_AUTH_TOKEN;
  try {
    // Default SDK client, no injected mock: the SDK rejects the request for lack of auth.
    await expect(resolveModel("sonnet")).rejects.toThrow(/Cannot resolve model alias "sonnet"/);
  } finally {
    if (saved.key !== undefined) process.env.ANTHROPIC_API_KEY = saved.key;
    if (saved.tok !== undefined) process.env.ANTHROPIC_AUTH_TOKEN = saved.tok;
  }
});

test("throws naming the model when created_at is unparseable", async () => {
  const { client } = mockClient([
    { id: "claude-sonnet-5-5", created_at: "2026-06-01T00:00:00Z" },
    { id: "claude-sonnet-bad", created_at: "not-a-date" },
  ]);
  await expect(resolveModel("sonnet", client)).rejects.toThrow(/claude-sonnet-bad/);
});
