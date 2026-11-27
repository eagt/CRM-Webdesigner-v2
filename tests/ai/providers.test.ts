import { describe, expect, it, vi } from "vitest";
import {
  createLlmClient,
  DEFAULT_CLAUDE_MODEL,
  normaliseBaseUrl,
  providerConfigSchema,
} from "@/ai";

// P3.7a: the stored (non-secret) provider choice and the client built from it.

describe("normaliseBaseUrl", () => {
  it.each([
    ["https://openrouter.ai/api/v1", "https://openrouter.ai/api/v1"],
    ["  https://api.example.com/v1/  ", "https://api.example.com/v1"],
    ["https://API.Example.com", "https://api.example.com"],
    ["http://localhost:11434/v1", "http://localhost:11434/v1"],
    ["http://127.0.0.1:1234/v1", "http://127.0.0.1:1234/v1"],
    ["https://api.example.com:8443/v1", "https://api.example.com:8443/v1"],
  ])("accepts %s", (input, expected) => {
    expect(normaliseBaseUrl(input)).toEqual({ ok: true, url: expected });
  });

  it.each([
    "",
    "   ",
    "not a url",
    "ftp://example.com",
    "http://example.com/v1",
    "https://user:pass@example.com/v1",
    "https://example.com/v1?key=1",
    "https://example.com/v1#x",
    "http://10.0.0.5/v1",
    "https://10.0.0.5/v1",
    "https://192.168.1.10/v1",
    "https://172.16.0.1/v1",
    "https://172.31.255.255/v1",
    "https://169.254.169.254/latest",
    "https://0.0.0.0/v1",
    "https://100.64.0.1/v1",
    "https://[fd00::1]/v1",
    `https://example.com/${"a".repeat(300)}`,
  ])("rejects %j", (input) => {
    expect(normaliseBaseUrl(input).ok).toBe(false);
  });

  it("does not reject a public address next to the private ranges", () => {
    for (const host of ["172.15.0.1", "172.32.0.1", "11.0.0.1", "8.8.8.8"]) {
      expect(normaliseBaseUrl(`https://${host}/v1`).ok).toBe(true);
    }
  });
});

describe("providerConfigSchema", () => {
  it("accepts Claude with or without a model", () => {
    expect(providerConfigSchema.parse({ kind: "claude" })).toEqual({
      kind: "claude",
    });
    expect(
      providerConfigSchema.parse({ kind: "claude", model: " claude-x " }),
    ).toEqual({ kind: "claude", model: "claude-x" });
  });

  it("accepts an OpenAI-compatible service and tidies its address", () => {
    expect(
      providerConfigSchema.parse({
        kind: "openai_compatible",
        baseUrl: "https://openrouter.ai/api/v1/",
        model: "vendor/model:free",
      }),
    ).toEqual({
      kind: "openai_compatible",
      baseUrl: "https://openrouter.ai/api/v1",
      model: "vendor/model:free",
    });
  });

  it.each([
    { kind: "other" },
    { kind: "openai_compatible", model: "m" },
    { kind: "openai_compatible", baseUrl: "https://a.test/v1" },
    { kind: "openai_compatible", baseUrl: "http://a.test/v1", model: "m" },
    { kind: "openai_compatible", baseUrl: "https://a.test/v1", model: "a b" },
    { kind: "openai_compatible", baseUrl: "https://a.test/v1", model: "" },
    { kind: "claude", apiKey: "sk-secret" },
    { kind: "claude", model: "x".repeat(201) },
  ])("rejects %j", (input) => {
    expect(providerConfigSchema.safeParse(input).success).toBe(false);
  });

  it("never accepts a key inside the stored config", () => {
    const result = providerConfigSchema.safeParse({
      kind: "openai_compatible",
      baseUrl: "https://a.test/v1",
      model: "m",
      apiKey: "sk-secret",
    });
    expect(result.success).toBe(false);
  });
});

describe("createLlmClient", () => {
  it("Claude needs a key, and uses the default model when none is stored", () => {
    expect(createLlmClient({ kind: "claude" }, undefined)).toBeNull();
    expect(createLlmClient({ kind: "claude" }, "  ")).toBeNull();
    const made = createLlmClient({ kind: "claude" }, "sk-ant-test");
    expect(made?.model).toBe(DEFAULT_CLAUDE_MODEL);
    expect(
      createLlmClient({ kind: "claude", model: "claude-x" }, "k")?.model,
    ).toBe("claude-x");
  });

  it("an OpenAI-compatible service works without a key, and calls its own address", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { role: "assistant", content: "hi" } }],
            usage: { prompt_tokens: 1, completion_tokens: 2 },
          }),
        ),
    );
    const made = createLlmClient(
      {
        kind: "openai_compatible",
        baseUrl: "http://localhost:11434/v1",
        model: "llama",
      },
      undefined,
      { fetch: fetchMock as unknown as typeof fetch },
    );
    expect(made?.model).toBe("llama");
    await made?.client.messages.create({
      model: "llama",
      max_tokens: 5,
      messages: [{ role: "user", content: "x" }],
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("http://localhost:11434/v1/chat/completions");
    expect(init.headers).not.toHaveProperty("authorization");
  });
});
