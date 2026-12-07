import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ClaudeApiError,
  type ClaudeClient,
  type ClaudeMessage,
  createOpenAiCompatibleClient,
} from "@/ai";
import { aiBudgets, withDeadline } from "@/crm/site-import/deadline";

// P7.10: the import's AI calls must end inside the function's time limit
// (Vercel Hobby: 300 s). The client's own timeout is 60 s a call, and a
// forced tool call may be retried and repaired several times, so the import
// gives its AI calls a deadline: a call after it fails at once, a call that
// would run past it is abandoned when it passes. Neither is retried.

const reply: ClaudeMessage = {
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: "m",
  content: [],
  stop_reason: "end_turn",
  stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 },
};
const params = { model: "m", max_tokens: 10, messages: [] };

afterEach(() => {
  vi.useRealTimers();
});

describe("withDeadline", () => {
  it("passes a call made in time through unchanged", async () => {
    const create = vi.fn(async () => reply);
    const client = withDeadline({ messages: { create } }, 1_000, () => 0);
    await expect(client.messages.create(params)).resolves.toBe(reply);
    expect(create).toHaveBeenCalledWith(params);
  });

  it("refuses a call once the deadline has passed, without calling the AI", async () => {
    const create = vi.fn(async () => reply);
    const client = withDeadline({ messages: { create } }, 1_000, () => 1_000);
    const error = await client.messages.create(params).catch((e) => e);
    expect(error).toBeInstanceOf(ClaudeApiError);
    expect(error).toMatchObject({ kind: "timeout", retryable: false });
    expect(create).not.toHaveBeenCalled();
  });

  it("abandons a call that is still running when the deadline passes", async () => {
    vi.useFakeTimers();
    const inner: ClaudeClient = {
      messages: { create: () => new Promise(() => undefined) },
    };
    const client = withDeadline(inner, 500, () => 200);
    const pending = client.messages.create(params).catch((e) => e);
    await vi.advanceTimersByTimeAsync(299);
    let settled = false;
    void pending.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const error = await pending;
    expect(error).toBeInstanceOf(ClaudeApiError);
    expect(error).toMatchObject({ kind: "timeout", retryable: false });
  });

  it("passes the AI's own error through", async () => {
    const failure = new ClaudeApiError("overloaded_error", "busy", {
      status: 529,
      retryable: true,
    });
    const client = withDeadline(
      {
        messages: {
          create: async () => {
            throw failure;
          },
        },
      },
      1_000,
      () => 0,
    );
    await expect(client.messages.create(params)).rejects.toBe(failure);
  });
});

// A model on this machine is slow, and no host ends its requests.
describe("aiBudgets", () => {
  it("gives a hosted service three minutes for the text, about four in all", () => {
    expect(aiBudgets({ messages: { create: vi.fn() } })).toEqual({
      mapping: 180_000,
      all: 250_000,
    });
  });

  it("gives a service on this machine ten minutes, fifteen in all", () => {
    const client = createOpenAiCompatibleClient({
      baseUrl: "http://localhost:11434/v1",
    });
    expect(aiBudgets(client)).toEqual({ mapping: 600_000, all: 900_000 });
  });

  it("does not count a remote OpenAI-compatible service as local", () => {
    const client = createOpenAiCompatibleClient({
      baseUrl: "https://llm.example.test/v1",
    });
    expect(aiBudgets(client).mapping).toBe(180_000);
  });
});
