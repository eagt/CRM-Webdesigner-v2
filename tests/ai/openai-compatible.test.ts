import { describe, expect, it, vi } from "vitest";
import {
  ClaudeApiError,
  createOpenAiCompatibleClient,
  fromChatResponse,
  generateContent,
  TOOL_NAME,
  toChatRequest,
  type ClaudeMessageParams,
} from "@/ai";
import { loadClaudeFixture } from "../mocks/claude";
import { bakery, noSleep } from "./helpers";

// P3.7a: the OpenAI-compatible adapter. Nothing here calls a real service: a
// scripted `fetch` answers with bodies shaped like a chat-completions reply
// (hand-written, as the Claude fixtures are).

const KEY = "sk-or-test-secret-123";
const BASE = "https://llm.example.test/v1";

const params: ClaudeMessageParams = {
  model: "vendor/some-model",
  max_tokens: 200,
  system: "You write website copy.",
  messages: [{ role: "user", content: "Write it." }],
  tools: [
    {
      name: "write",
      description: "Write the copy",
      input_schema: { type: "object", properties: { a: { type: "string" } } },
    },
  ],
  tool_choice: { type: "tool", name: "write" },
  temperature: 0.2,
};

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });

/** A chat-completions body with one tool call. */
const toolReply = (input: unknown, extra: Record<string, unknown> = {}) => ({
  id: "gen-1",
  model: "vendor/some-model",
  choices: [
    {
      finish_reason: "tool_calls",
      message: {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call_9",
            type: "function",
            function: {
              name: TOOL_NAME,
              arguments:
                typeof input === "string" ? input : JSON.stringify(input),
            },
          },
        ],
      },
    },
  ],
  usage: { prompt_tokens: 812, completion_tokens: 436 },
  ...extra,
});

describe("toChatRequest", () => {
  it("maps system, tools, forced tool choice, limits and temperature", () => {
    const { body } = toChatRequest(params);
    expect(body).toEqual({
      model: "vendor/some-model",
      max_tokens: 200,
      temperature: 0.2,
      messages: [
        { role: "system", content: "You write website copy." },
        { role: "user", content: "Write it." },
      ],
      tools: [
        {
          type: "function",
          function: {
            name: "write",
            description: "Write the copy",
            parameters: params.tools?.[0]?.input_schema,
          },
        },
      ],
      tool_choice: { type: "function", function: { name: "write" } },
    });
  });

  it("maps auto tool choice and leaves out tools and temperature when absent", () => {
    const { body } = toChatRequest({
      model: "m",
      max_tokens: 5,
      messages: [{ role: "user", content: "x" }],
      tool_choice: { type: "auto" },
    });
    expect(body).not.toHaveProperty("tools");
    expect(body).not.toHaveProperty("temperature");
    expect(body.tool_choice).toBe("auto");
    expect(body.messages).toEqual([{ role: "user", content: "x" }]);
  });

  it("turns a repair turn into an assistant tool call and a tool message", () => {
    const { body } = toChatRequest({
      model: "m",
      max_tokens: 5,
      messages: [
        { role: "user", content: "go" },
        {
          role: "assistant",
          content: [
            { type: "text", text: "trying" },
            { type: "tool_use", id: "t1", name: "write", input: { a: 1 } },
          ],
        },
        {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: "t1",
              content: "a must be a string",
              is_error: true,
            },
          ],
        },
      ],
    });
    expect(body.messages).toEqual([
      { role: "user", content: "go" },
      {
        role: "assistant",
        content: "trying",
        tool_calls: [
          {
            id: "t1",
            type: "function",
            function: { name: "write", arguments: '{"a":1}' },
          },
        ],
      },
      {
        role: "tool",
        tool_call_id: "t1",
        content: "Error: a must be a string",
      },
    ]);
  });
});

describe("fromChatResponse", () => {
  it("maps a tool call, the finish reason and the token counts", () => {
    const message = fromChatResponse(toolReply({ a: "x" }), params);
    expect(message.content).toEqual([
      { type: "tool_use", id: "call_9", name: TOOL_NAME, input: { a: "x" } },
    ]);
    expect(message.stop_reason).toBe("tool_use");
    expect(message.usage).toEqual({ input_tokens: 812, output_tokens: 436 });
    expect(message.model).toBe("vendor/some-model");
  });

  it("keeps arguments that are not JSON as a string, so validation can fail and repair", () => {
    const message = fromChatResponse(toolReply("{not json"), params);
    expect(message.content[0]).toMatchObject({
      type: "tool_use",
      input: "{not json",
    });
  });

  it.each([
    ["length", "max_tokens"],
    ["content_filter", "refusal"],
    ["stop", "end_turn"],
  ])("maps finish_reason %s to %s", (finish, stop) => {
    const message = fromChatResponse(
      {
        choices: [
          {
            finish_reason: finish,
            message: { role: "assistant", content: "hi" },
          },
        ],
      },
      { ...params, tool_choice: undefined },
    );
    expect(message.stop_reason).toBe(stop);
    expect(message.content).toEqual([{ type: "text", text: "hi" }]);
  });

  it("reports 0 tokens when the service sends no usage", () => {
    const message = fromChatResponse(
      { choices: [{ message: { role: "assistant", content: "hi" } }] },
      params,
    );
    expect(message.usage).toEqual({ input_tokens: 0, output_tokens: 0 });
  });

  it("takes a JSON object in plain text (fenced or not) as the forced tool's input", () => {
    for (const text of ['{"a":"x"}', '```json\n{"a":"x"}\n```']) {
      const message = fromChatResponse(
        {
          choices: [
            {
              finish_reason: "stop",
              message: { role: "assistant", content: text },
            },
          ],
        },
        params,
      );
      expect(message.content).toEqual([
        {
          type: "tool_use",
          id: "call_from_text",
          name: "write",
          input: { a: "x" },
        },
      ]);
      expect(message.stop_reason).toBe("tool_use");
    }
  });

  it("does not guess when no tool was forced, or the text is not one JSON object", () => {
    const noTool = fromChatResponse(
      {
        choices: [{ message: { role: "assistant", content: '{"a":"x"}' } }],
      },
      { ...params, tool_choice: undefined },
    );
    expect(noTool.content).toEqual([{ type: "text", text: '{"a":"x"}' }]);
    const prose = fromChatResponse(
      {
        choices: [{ message: { role: "assistant", content: 'Sure! {"a":1}' } }],
      },
      params,
    );
    expect(prose.content.every((b) => b.type === "text")).toBe(true);
  });

  it("rejects a body with no message", () => {
    expect(() => fromChatResponse({ choices: [] }, params)).toThrow(
      ClaudeApiError,
    );
    expect(() => fromChatResponse("nope", params)).toThrow(ClaudeApiError);
  });
});

describe("createOpenAiCompatibleClient", () => {
  function client(fetchImpl: typeof fetch, extra = {}) {
    return createOpenAiCompatibleClient({
      baseUrl: `${BASE}/`,
      apiKey: KEY,
      fetch: fetchImpl,
      ...extra,
    });
  }

  it("posts to /chat/completions with a bearer key and no redirects", async () => {
    const fetchMock = vi.fn(async () => json(toolReply({ a: "x" })));
    await client(fetchMock as unknown as typeof fetch).messages.create(params);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(`${BASE}/chat/completions`);
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("error");
    expect(init.headers).toMatchObject({ authorization: `Bearer ${KEY}` });
    expect(JSON.parse(init.body as string).model).toBe("vendor/some-model");
  });

  it("sends no authorization header without a key (a local model)", async () => {
    const fetchMock = vi.fn(async () => json(toolReply({ a: "x" })));
    await createOpenAiCompatibleClient({
      baseUrl: BASE,
      fetch: fetchMock as unknown as typeof fetch,
    }).messages.create(params);
    const init = (
      fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    )[1];
    expect(init.headers).not.toHaveProperty("authorization");
  });

  it.each([
    [429, true],
    [503, true],
    [401, false],
    [400, false],
  ])(
    "status %i: retryable is %s, with retry-after read",
    async (status, retryable) => {
      const fetchImpl = (async () =>
        json(
          { error: { message: "nope", type: "some_error" } },
          { status, headers: { "retry-after": "3" } },
        )) as unknown as typeof fetch;
      const error = await client(fetchImpl)
        .messages.create(params)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ClaudeApiError);
      const api = error as ClaudeApiError;
      expect(api.status).toBe(status);
      expect(api.retryable).toBe(retryable);
      expect(api.kind).toBe("some_error");
      expect(api.retryAfterMs).toBe(3000);
    },
  );

  it("treats a 200 body that holds an error as that error (its code is the status)", async () => {
    const fetchImpl = (async () =>
      json({
        error: { message: "slow down", code: 429 },
      })) as unknown as typeof fetch;
    const error = (await client(fetchImpl)
      .messages.create(params)
      .catch((e: unknown) => e)) as ClaudeApiError;
    expect(error.status).toBe(429);
    expect(error.retryable).toBe(true);
  });

  it("never lets the key out in an error, even when the service echoes it", async () => {
    const fetchImpl = (async () =>
      json(
        { error: { message: `Incorrect API key provided: ${KEY}` } },
        { status: 401 },
      )) as unknown as typeof fetch;
    const error = (await client(fetchImpl)
      .messages.create(params)
      .catch((e: unknown) => e)) as ClaudeApiError;
    expect(error.message).not.toContain(KEY);
    expect(error.message).toContain("[key]");
  });

  it("maps network failures and timeouts to retryable errors without the cause text", async () => {
    const down = (async () => {
      throw new TypeError(`fetch failed for ${KEY}`);
    }) as unknown as typeof fetch;
    const network = (await client(down)
      .messages.create(params)
      .catch((e: unknown) => e)) as ClaudeApiError;
    expect(network.kind).toBe("network");
    expect(network.retryable).toBe(true);
    expect(network.message).not.toContain(KEY);

    const slow = (async () => {
      throw Object.assign(new Error("t"), { name: "TimeoutError" });
    }) as unknown as typeof fetch;
    const timeout = (await client(slow)
      .messages.create(params)
      .catch((e: unknown) => e)) as ClaudeApiError;
    expect(timeout.kind).toBe("timeout");
  });

  it("reports a reply that is not JSON", async () => {
    const fetchImpl = (async () =>
      new Response("<html>", { status: 502 })) as unknown as typeof fetch;
    const error = (await client(fetchImpl)
      .messages.create(params)
      .catch((e: unknown) => e)) as ClaudeApiError;
    expect(error.kind).toBe("invalid_response");
    expect(error.retryable).toBe(true);
  });
});

describe("the generation path over the adapter", () => {
  const goodInput = () =>
    loadClaudeFixture("site-content-bakery").response.toolUses?.[0]?.input;
  const badInput = () =>
    loadClaudeFixture("site-content-bakery-invalid").response.toolUses?.[0]
      ?.input;

  function scripted(bodies: unknown[]) {
    const queue = [...bodies];
    const requests: Record<string, unknown>[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      requests.push(JSON.parse(init.body as string));
      const next = queue.shift();
      if (!next) throw new Error("script exhausted");
      return json(next);
    }) as unknown as typeof fetch;
    return { fetchImpl, requests };
  }

  it("writes the content from one valid tool call and counts the tokens", async () => {
    const { fetchImpl } = scripted([toolReply(goodInput())]);
    const result = await generateContent({
      client: createOpenAiCompatibleClient({ baseUrl: BASE, fetch: fetchImpl }),
      answers: bakery(),
      model: "vendor/some-model",
      sleep: noSleep,
    });
    expect(result.attempts).toBe(1);
    expect(result.usage).toEqual({
      inputTokens: 812,
      outputTokens: 436,
      calls: 1,
    });
    expect(result.content.hero?.heading).toBeTruthy();
  });

  it("repairs an invalid answer: the second request carries the assistant call and the tool error", async () => {
    const { fetchImpl, requests } = scripted([
      toolReply(badInput()),
      toolReply(goodInput(), {
        usage: { prompt_tokens: 900, completion_tokens: 400 },
      }),
    ]);
    const result = await generateContent({
      client: createOpenAiCompatibleClient({ baseUrl: BASE, fetch: fetchImpl }),
      answers: bakery(),
      model: "vendor/some-model",
      sleep: noSleep,
    });
    expect(result.attempts).toBe(2);
    expect(result.usage).toEqual({
      inputTokens: 1712,
      outputTokens: 836,
      calls: 2,
    });
    const roles = (requests[1]?.messages as { role: string }[]).map(
      (m) => m.role,
    );
    expect(roles).toEqual(["system", "user", "assistant", "tool"]);
  });

  it("accepts a model that answers with the JSON in plain text", async () => {
    const { fetchImpl } = scripted([
      {
        choices: [
          {
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: "```json\n" + JSON.stringify(goodInput()) + "\n```",
            },
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 20 },
      },
    ]);
    const result = await generateContent({
      client: createOpenAiCompatibleClient({ baseUrl: BASE, fetch: fetchImpl }),
      answers: bakery(),
      model: "vendor/some-model",
      sleep: noSleep,
    });
    expect(result.content.hero?.heading).toBeTruthy();
  });
});
