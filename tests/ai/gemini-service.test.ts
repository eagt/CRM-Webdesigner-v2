import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createOpenAiCompatibleClient,
  fromChatResponse,
  toChatRequest,
  type ClaudeMessageParams,
} from "@/ai";

// Google's Gemini API through the OpenAI-compatible adapter. Its models think
// before they write, and that thinking uses the answer's token limit, so they
// are asked to think less and given longer. A tool call carries a "thought
// signature" that must go back with it, or a correction is refused with a 400.

const GEMINI = "https://generativelanguage.googleapis.com/v1beta/openai";
const OTHER = "https://llm.example.test/v1";
const SIGNATURE = { google: { thought_signature: "abc123" } };

const params: ClaudeMessageParams = {
  model: "some-model",
  max_tokens: 200,
  messages: [{ role: "user", content: "Write it." }],
};

const reply = (extra: Record<string, unknown> = {}) => ({
  model: "some-model",
  choices: [
    {
      finish_reason: "tool_calls",
      message: {
        role: "assistant",
        tool_calls: [
          {
            id: "call_1",
            type: "function",
            function: { name: "write", arguments: '{"a":"x"}' },
            ...extra,
          },
        ],
      },
    },
  ],
  usage: { prompt_tokens: 1, completion_tokens: 1 },
});

async function sent(baseUrl: string) {
  const timeout = vi.spyOn(AbortSignal, "timeout");
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(reply())));
  await createOpenAiCompatibleClient({
    baseUrl,
    fetch: fetchMock as unknown as typeof fetch,
  }).messages.create(params);
  const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
  return { body: JSON.parse(init.body as string), timeout };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a Gemini service", () => {
  it("is asked to think less and gets two minutes", async () => {
    const { body, timeout } = await sent(GEMINI);
    expect(body.reasoning_effort).toBe("low");
    expect(timeout).toHaveBeenCalledWith(120_000);
  });

  it.each([OTHER, "https://generativelanguage.googleapis.com.example.test/v1"])(
    "%s is not one: nothing changes",
    async (baseUrl) => {
      const { body, timeout } = await sent(baseUrl);
      expect(body).not.toHaveProperty("reasoning_effort");
      expect(timeout).toHaveBeenCalledWith(60_000);
    },
  );
});

describe("a tool call's thought signature", () => {
  it("is kept from the answer and sent back with the correction", () => {
    const answer = fromChatResponse(
      reply({ extra_content: SIGNATURE }),
      params,
    );
    const { body } = toChatRequest({
      ...params,
      messages: [
        ...params.messages,
        { role: "assistant", content: answer.content },
        {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: "call_1",
              is_error: true,
              content: "Not valid.",
            },
          ],
        },
      ],
    });
    expect(JSON.stringify(body)).toContain(
      '"extra_content":{"google":{"thought_signature":"abc123"}}',
    );
  });

  it("adds nothing for a service that sends none", () => {
    const answer = fromChatResponse(reply(), params);
    const { body } = toChatRequest({
      ...params,
      messages: [
        ...params.messages,
        { role: "assistant", content: answer.content },
      ],
    });
    expect(JSON.stringify(body)).not.toContain("extra_content");
  });
});
