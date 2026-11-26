import { describe, expect, it, vi } from "vitest";
import {
  claudeClientFromEnv,
  ClaudeApiError,
  createClaudeClient,
  DEFAULT_CLAUDE_MODEL,
} from "@/ai";

const params = {
  model: "claude-test",
  max_tokens: 10,
  messages: [{ role: "user" as const, content: "hi" }],
};
const message = {
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: "claude-test",
  content: [{ type: "text", text: "ok" }],
  stop_reason: "end_turn",
  stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 },
};
const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });

function client(fetchImpl: typeof fetch, extra = {}) {
  return createClaudeClient({
    apiKey: "sk-test-secret",
    fetch: fetchImpl,
    ...extra,
  });
}

describe("createClaudeClient", () => {
  it("posts to /v1/messages with the key and version in headers, and returns the message", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => json(message));
    const reply = await client(fetchImpl).messages.create(params);
    expect(reply).toEqual(message);
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(init?.method).toBe("POST");
    const headers = init?.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("sk-test-secret");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
    expect(JSON.parse(init?.body as string)).toEqual(params);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("keeps the key out of the body and out of every error message", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      json(
        {
          error: { type: "authentication_error", message: "invalid x-api-key" },
        },
        { status: 401 },
      ),
    );
    const error = await client(fetchImpl)
      .messages.create(params)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ClaudeApiError);
    expect(String((error as Error).message)).not.toContain("sk-test-secret");
    expect(JSON.stringify(error)).not.toContain("sk-test-secret");
    expect(fetchImpl.mock.calls[0]?.[1]?.body).not.toContain("sk-test-secret");
  });

  it("turns an API error into a ClaudeApiError with status, kind and retryable", async () => {
    const cases: [number, string, boolean][] = [
      [400, "invalid_request_error", false],
      [401, "authentication_error", false],
      [403, "permission_error", false],
      [404, "not_found_error", false],
      [408, "request_timeout", true],
      [429, "rate_limit_error", true],
      [500, "api_error", true],
      [529, "overloaded_error", true],
    ];
    for (const [status, type, retryable] of cases) {
      const error = (await client(async () =>
        json({ error: { type, message: "x" } }, { status }),
      )
        .messages.create(params)
        .catch((e: unknown) => e)) as ClaudeApiError;
      expect(error.status, String(status)).toBe(status);
      expect(error.kind).toBe(type);
      expect(error.retryable, String(status)).toBe(retryable);
    }
  });

  it("reads retry-after (seconds)", async () => {
    const error = (await client(async () =>
      json(
        { error: { type: "rate_limit_error", message: "slow" } },
        { status: 429, headers: { "retry-after": "7" } },
      ),
    )
      .messages.create(params)
      .catch((e: unknown) => e)) as ClaudeApiError;
    expect(error.retryAfterMs).toBe(7000);
  });

  it("treats no answer as retryable: network failure and timeout", async () => {
    const network = (await client(async () => {
      throw new TypeError("fetch failed");
    })
      .messages.create(params)
      .catch((e: unknown) => e)) as ClaudeApiError;
    expect(network).toMatchObject({ kind: "network", retryable: true });
    const timeout = (await client(async () => {
      throw new DOMException("timed out", "TimeoutError");
    })
      .messages.create(params)
      .catch((e: unknown) => e)) as ClaudeApiError;
    expect(timeout).toMatchObject({ kind: "timeout", retryable: true });
  });

  it("reports a reply that is not JSON", async () => {
    const error = (await client(
      async () => new Response("<html>bad gateway</html>", { status: 502 }),
    )
      .messages.create(params)
      .catch((e: unknown) => e)) as ClaudeApiError;
    expect(error).toMatchObject({
      kind: "invalid_response",
      status: 502,
      retryable: true,
    });
  });

  it("needs a key, and a trailing slash in the base URL is fine", async () => {
    expect(() => createClaudeClient({ apiKey: "  " })).toThrow("API key");
    const fetchImpl = vi.fn<typeof fetch>(async () => json(message));
    await client(fetchImpl, {
      baseUrl: "https://proxy.example/",
    }).messages.create(params);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      "https://proxy.example/v1/messages",
    );
  });

  it("refuses to be created in a browser", () => {
    vi.stubGlobal("window", {});
    try {
      expect(() => createClaudeClient({ apiKey: "k" })).toThrow("server");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("claudeClientFromEnv", () => {
  it("is null without a key (AI is not set up), never an error", () => {
    expect(claudeClientFromEnv({})).toBeNull();
    expect(claudeClientFromEnv({ ANTHROPIC_API_KEY: "  " })).toBeNull();
  });

  it("reads the key and the optional model from the environment", () => {
    expect(claudeClientFromEnv({ ANTHROPIC_API_KEY: "k" })?.model).toBe(
      DEFAULT_CLAUDE_MODEL,
    );
    expect(
      claudeClientFromEnv({
        ANTHROPIC_API_KEY: "k",
        ANTHROPIC_MODEL: "claude-sonnet-5-5",
      })?.model,
    ).toBe("claude-sonnet-5-5");
  });
});
