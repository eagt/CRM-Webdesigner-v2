import { describe, expect, it, vi } from "vitest";
import { ClaudeApiError, createOpenAiCompatibleClient } from "@/ai";

// X.3f: a name that resolves to a private address must not be called, and a
// redirect must not be followed (it could carry the key to another host).

const params = {
  model: "m",
  max_tokens: 10,
  messages: [{ role: "user" as const, content: "hi" }],
};
const ok = () =>
  new Response(
    JSON.stringify({
      id: "1",
      model: "m",
      choices: [
        { finish_reason: "stop", message: { role: "assistant", content: "x" } },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 1 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );

describe("OpenAI-compatible client: address checked at call time (X.3f)", () => {
  it("refuses a name that resolves to a private address, without sending", async () => {
    const fetch = vi.fn(async () => ok());
    const client = createOpenAiCompatibleClient({
      baseUrl: "https://llm.example.test/v1",
      apiKey: "sk-secret-12345678",
      fetch,
      resolve: async () => ["10.0.0.5"],
    });
    const error = await client.messages.create(params).catch((e) => e);
    expect(error).toBeInstanceOf(ClaudeApiError);
    expect(error.kind).toBe("network");
    expect(fetch).not.toHaveBeenCalled();
    expect(String(error.message)).not.toContain("sk-secret");
  });

  it("calls a name that resolves to a public address", async () => {
    const fetch = vi.fn(async () => ok());
    const client = createOpenAiCompatibleClient({
      baseUrl: "https://llm.example.test/v1",
      fetch,
      resolve: async () => ["93.184.216.34"],
    });
    await client.messages.create(params);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not follow a redirect", async () => {
    const fetch = vi.fn(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: "https://other.example.test/x" },
        }),
    );
    const client = createOpenAiCompatibleClient({
      baseUrl: "https://llm.example.test/v1",
      apiKey: "sk-secret-12345678",
      fetch,
      resolve: async () => ["93.184.216.34"],
    });
    await expect(client.messages.create(params)).rejects.toBeInstanceOf(
      ClaudeApiError,
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
