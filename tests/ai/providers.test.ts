import { describe, expect, it, vi } from "vitest";
import {
  API_KEY_LIMITS,
  apiKeySchema,
  createLlmClient,
  DEFAULT_CLAUDE_MODEL,
  isLocalBaseUrl,
  keyHintOf,
  KEY_HINT_MIN_LENGTH,
  LOCAL_SERVICE_ENV,
  localServiceAllowed,
  normaliseBaseUrl,
  providerConfigSchema,
} from "@/ai";

// P3.7a: the stored (non-secret) provider choice and the client built from it.
// P3.7b: the tighter address check, the local-service switch and the key rules.

describe("normaliseBaseUrl", () => {
  it.each([
    ["https://openrouter.ai/api/v1", "https://openrouter.ai/api/v1"],
    ["  https://api.example.com/v1/  ", "https://api.example.com/v1"],
    ["https://API.Example.com", "https://api.example.com"],
    ["http://localhost:11434/v1", "http://localhost:11434/v1"],
    ["http://127.0.0.1:1234/v1", "http://127.0.0.1:1234/v1"],
    ["https://api.example.com:8443/v1", "https://api.example.com:8443/v1"],
    // Every loopback form is "this machine" (the server then decides).
    ["http://127.0.0.2:1234/v1", "http://127.0.0.2:1234/v1"],
    ["http://[::1]:11434/v1", "http://[::1]:11434/v1"],
    ["http://ollama.localhost:11434/v1", "http://ollama.localhost:11434/v1"],
    ["http://2130706433:1234/v1", "http://127.0.0.1:1234/v1"],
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
    // P3.7b: the rest of the reserved IPv4 space, also in other spellings.
    "https://192.0.0.1/v1",
    "https://192.0.2.1/v1",
    "https://198.18.0.1/v1",
    "https://198.19.255.255/v1",
    "https://198.51.100.1/v1",
    "https://203.0.113.1/v1",
    "https://224.0.0.1/v1",
    "https://240.0.0.1/v1",
    "https://255.255.255.255/v1",
    "https://0xa9.254.169.254/latest",
    "https://2852039166/latest",
    "https://[::ffff:10.0.0.1]/v1",
    // Names that can only point inside a network.
    "https://ollama/v1",
    "https://metadata.google.internal/v1",
    "https://printer.local/v1",
    "https://nas.home.arpa/v1",
    "https://ai.lan/v1",
  ])("rejects %j", (input) => {
    expect(normaliseBaseUrl(input).ok).toBe(false);
  });

  it("does not reject a public address next to the private ranges", () => {
    for (const host of [
      "172.15.0.1",
      "172.32.0.1",
      "11.0.0.1",
      "8.8.8.8",
      "198.17.0.1",
      "198.20.0.1",
      "223.255.255.255",
      "api.local-ai.example",
    ]) {
      expect(normaliseBaseUrl(`https://${host}/v1`).ok).toBe(true);
    }
  });
});

describe("isLocalBaseUrl and localServiceAllowed", () => {
  it.each([
    ["http://localhost:11434/v1", true],
    ["http://127.0.0.1:1234/v1", true],
    ["http://127.9.9.9/v1", true],
    ["https://localhost/v1", true],
    ["http://[::1]:11434/v1", true],
    ["http://a.localhost/v1", true],
    ["https://openrouter.ai/api/v1", false],
    ["https://localhost.example.com/v1", false],
    ["not a url", false],
  ])("%s is local: %s", (url, expected) => {
    expect(isLocalBaseUrl(url)).toBe(expected);
  });

  it("is off unless the server sets it to exactly true", () => {
    expect(localServiceAllowed({})).toBe(false);
    expect(localServiceAllowed({ [LOCAL_SERVICE_ENV]: "1" })).toBe(false);
    expect(localServiceAllowed({ [LOCAL_SERVICE_ENV]: "TRUE" })).toBe(false);
    expect(localServiceAllowed({ [LOCAL_SERVICE_ENV]: " true " })).toBe(true);
  });
});

describe("apiKeySchema and keyHintOf", () => {
  it("accepts a real-looking key, trimmed", () => {
    expect(apiKeySchema.parse("  sk-or-v1-abcdef123456  ")).toBe(
      "sk-or-v1-abcdef123456",
    );
  });

  it.each([
    ["too short", "a".repeat(API_KEY_LIMITS.min - 1)],
    ["too long", "a".repeat(API_KEY_LIMITS.max + 1)],
    ["with a space", "sk-abc def-123"],
    ["with a control character", "sk-abc\u0000def-123"],
    ["not ASCII", "sk-ключ-123456"],
  ])("refuses a key that is %s", (_name, key) => {
    expect(apiKeySchema.safeParse(key).success).toBe(false);
  });

  it("shows the last four characters only of a long enough key", () => {
    expect(keyHintOf("x".repeat(KEY_HINT_MIN_LENGTH - 4) + "wxyz")).toBe(
      "wxyz",
    );
    expect(keyHintOf("x".repeat(KEY_HINT_MIN_LENGTH - 1))).toBeNull();
    expect(keyHintOf("lm-studio")).toBeNull();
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
