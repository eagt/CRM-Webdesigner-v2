import { describe, expect, it, vi } from "vitest";
import {
  AiGenerationError,
  ClaudeApiError,
  DEFAULT_CLAUDE_MODEL,
  generateContent,
  generateSpecFromAnswers,
  TOOL_NAME,
} from "@/ai";
import { siteSpecSchema } from "@/spec";
import { createMockClaude, loadClaudeFixture } from "../mocks/claude";
import { bakery, minimal, noSleep } from "./helpers";

const good = () => loadClaudeFixture("site-content-bakery");
const bad = () => loadClaudeFixture("site-content-bakery-invalid");
const fail = (status: number, retryAfterMs?: number) =>
  new ClaudeApiError("api_error", `status ${status}`, {
    status,
    retryable: [429, 500, 529].includes(status),
    ...(retryAfterMs ? { retryAfterMs } : {}),
  });

async function rejection(
  promise: Promise<unknown>,
): Promise<AiGenerationError> {
  const error = await promise.then(
    () => {
      throw new Error("expected a rejection");
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AiGenerationError);
  return error as AiGenerationError;
}

describe("generateContent", () => {
  it("accepts a dotted hero button key when the model puts it at the root", async () => {
    const step = good();
    const input = step.response.toolUses![0]!.input as Record<string, unknown>;
    const hero = input.hero as Record<string, unknown>;
    input["hero.buttonLabel"] = hero.buttonLabel;
    delete hero.buttonLabel;
    const client = createMockClaude([step]);
    const result = await generateContent({ client, answers: bakery() });
    expect(result.content.hero?.buttonLabel).toBe("Find us");
    expect(client.calls).toHaveLength(1);
  });

  it("does not silently choose between conflicting button labels", async () => {
    const step = good();
    const input = step.response.toolUses![0]!.input as Record<string, unknown>;
    input["hero.buttonLabel"] = "Different";
    const error = await rejection(
      generateContent({
        client: createMockClaude([step]),
        answers: bakery(),
        maxRepairs: 0,
      }),
    );
    expect(error.code).toBe("invalid_output");
  });

  it("makes one call when the first answer is valid, with the recorded usage", async () => {
    const claude = createMockClaude([good()]);
    const result = await generateContent({
      client: claude,
      answers: bakery(),
      sleep: noSleep,
    });
    expect(result.attempts).toBe(1);
    expect(result.usage).toEqual({
      inputTokens: 812,
      outputTokens: 436,
      calls: 1,
    });
    expect(result.content.hero?.heading).toBe(
      "Bread worth getting up early for",
    );
    expect(result.model).toBe(DEFAULT_CLAUDE_MODEL);
    expect(claude.calls).toHaveLength(1);
    expect(claude.remaining()).toBe(0);
  });

  it("uses the model and token limit it is given", async () => {
    const claude = createMockClaude([good()]);
    await generateContent({
      client: claude,
      answers: bakery(),
      model: "claude-x",
      maxTokens: 999,
    });
    expect(claude.calls[0]).toMatchObject({
      model: "claude-x",
      max_tokens: 999,
    });
  });

  it("sends an invalid answer back with the issues, and accepts the repair", async () => {
    const claude = createMockClaude([bad(), good()]);
    const result = await generateContent({
      client: claude,
      answers: bakery(),
      sleep: noSleep,
    });
    expect(result.attempts).toBe(2);
    expect(result.usage).toEqual({
      inputTokens: 1624,
      outputTokens: 836,
      calls: 2,
    });
    const second = claude.calls[1]!;
    expect(second.messages).toHaveLength(3);
    const [first, assistant, feedback] = second.messages;
    expect(first?.role).toBe("user");
    expect(assistant?.role).toBe("assistant");
    // The model's own tool call is echoed, and answered with an error result naming each problem.
    const toolUse = (assistant?.content as { type: string; id: string }[])[0];
    expect(toolUse?.type).toBe("tool_use");
    const result0 = (
      feedback?.content as {
        type: string;
        tool_use_id: string;
        is_error: boolean;
        content: string;
      }[]
    )[0];
    expect(result0).toMatchObject({
      type: "tool_result",
      tool_use_id: toolUse?.id,
      is_error: true,
    });
    expect(result0?.content).toContain("hero.heading");
    expect(result0?.content).toContain("about.body: Use plain text");
    expect(result0?.content).toContain("exactly 3 service items");
    expect(result0?.content).toContain(TOOL_NAME);
  });

  it("gives up after the repairs, with the last issues and every call's tokens", async () => {
    const claude = createMockClaude([bad(), bad(), bad()]);
    const error = await rejection(
      generateContent({ client: claude, answers: bakery(), sleep: noSleep }),
    );
    expect(error.code).toBe("invalid_output");
    expect(error.issues.map((i) => i.path.join("."))).toEqual([
      "hero.heading",
      "about.body",
      "services.items",
    ]);
    expect(error.usage).toEqual({
      inputTokens: 2436,
      outputTokens: 1200,
      calls: 3,
    });
    expect(claude.calls).toHaveLength(3);
  });

  it("respects maxRepairs: none means the first invalid answer fails", async () => {
    const claude = createMockClaude([bad()]);
    const error = await rejection(
      generateContent({ client: claude, answers: bakery(), maxRepairs: 0 }),
    );
    expect(error.code).toBe("invalid_output");
    expect(claude.calls).toHaveLength(1);
  });

  it("answers every tool call of a reply, also ones it did not ask for", async () => {
    const step = bad();
    step.response.toolUses = [
      ...(step.response.toolUses ?? []),
      { name: "other_tool", input: {} },
    ];
    const claude = createMockClaude([step, good()]);
    await generateContent({
      client: claude,
      answers: bakery(),
      sleep: noSleep,
    });
    const results = claude.calls[1]!.messages[2]!.content as {
      tool_use_id: string;
      content: string;
    }[];
    expect(results).toHaveLength(2);
    expect(results[1]?.content).toBe("Unknown tool.");
  });

  it("retries a transient API failure with a doubling backoff, then succeeds", async () => {
    const sleep = vi.fn((ms: number) => noSleep(ms));
    const claude = createMockClaude([fail(529), fail(500), good()]);
    const result = await generateContent({
      client: claude,
      answers: bakery(),
      sleep,
      retryDelayMs: 100,
    });
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([100, 200]);
    expect(result.attempts).toBe(1); // only answered calls count
    expect(claude.calls).toHaveLength(3);
  });

  it("waits as long as retry-after says", async () => {
    const sleep = vi.fn((ms: number) => noSleep(ms));
    const claude = createMockClaude([fail(429, 7000), good()]);
    await generateContent({ client: claude, answers: bakery(), sleep });
    expect(sleep).toHaveBeenCalledWith(7000);
  });

  it("stops retrying after maxRetries and reports an api_error with the cause", async () => {
    const claude = createMockClaude([fail(529), fail(529), fail(529)]);
    const error = await rejection(
      generateContent({ client: claude, answers: bakery(), sleep: noSleep }),
    );
    expect(error.code).toBe("api_error");
    expect(error.cause).toBeInstanceOf(ClaudeApiError);
    expect(error.usage.calls).toBe(0);
    expect(claude.calls).toHaveLength(3);
  });

  it("does not retry what a second try cannot fix", async () => {
    const claude = createMockClaude([fail(401)]);
    const sleep = vi.fn((ms: number) => noSleep(ms));
    const error = await rejection(
      generateContent({ client: claude, answers: bakery(), sleep }),
    );
    expect(error.code).toBe("api_error");
    expect(claude.calls).toHaveLength(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("reports no output when the model answers in text or refuses", async () => {
    for (const response of [
      { text: "Sure, here is some text" },
      { text: "I can't help with that", stop_reason: "refusal" as const },
    ]) {
      const claude = createMockClaude([{ name: "x", response }]);
      const error = await rejection(
        generateContent({ client: claude, answers: bakery() }),
      );
      expect(error.code).toBe("no_output");
      expect(error.usage.calls).toBe(1);
    }
  });

  it("reports a truncated answer without trying to repair it", async () => {
    const step = good();
    step.response.stop_reason = "max_tokens";
    const claude = createMockClaude([step]);
    const error = await rejection(
      generateContent({ client: claude, answers: bakery() }),
    );
    expect(error.code).toBe("truncated");
    expect(claude.calls).toHaveLength(1);
  });

  it("refuses answers that are not valid before any call is made", async () => {
    const claude = createMockClaude([]);
    await expect(
      generateContent({ client: claude, answers: { answersVersion: 1 } }),
    ).rejects.toThrow();
    expect(claude.calls).toHaveLength(0);
  });

  it("never mutates the answers it is given", async () => {
    const answers = bakery();
    const before = structuredClone(answers);
    await generateContent({ client: createMockClaude([good()]), answers });
    expect(answers).toEqual(before);
  });
});

describe("generateSpecFromAnswers", () => {
  const now = new Date("2026-11-26T10:00:00.000Z");

  it("returns a valid spec with the text in place, ready for saveSite", async () => {
    const claude = createMockClaude([good()]);
    const result = await generateSpecFromAnswers({
      client: claude,
      answers: bakery(),
      updatedBy: "user_1",
      now,
    });
    expect(siteSpecSchema.safeParse(result.spec).success).toBe(true);
    expect(result.warnings).toEqual([]);
    expect(result.usage.calls).toBe(1);
    expect(result.spec.pages.map((p) => p.slug)).toEqual([
      "",
      "about",
      "services",
      "contact",
    ]);
    expect(result.spec.meta.seo.description).toContain(
      "family bakery in Bristol",
    );
  });

  it("works for the minimal answers: a one-page site with no contact section", async () => {
    const claude = createMockClaude([
      loadClaudeFixture("site-content-minimal"),
    ]);
    const result = await generateSpecFromAnswers({
      client: claude,
      answers: minimal(),
      updatedBy: "user_1",
      now,
    });
    const types = result.spec.pages[0]?.sections.map((s) => s.type);
    expect(types).toEqual(["hero", "services", "about", "faq", "footer"]);
  });
});
