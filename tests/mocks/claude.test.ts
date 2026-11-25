import { describe, expect, it } from "vitest";
import { createMockClaude, loadClaudeFixture } from "./claude";

const params = {
  model: "claude-test",
  max_tokens: 1024,
  messages: [{ role: "user" as const, content: "Write hero copy" }],
};

describe("mock Claude client", () => {
  it("replays a recorded fixture in the Messages API shape", async () => {
    const claude = createMockClaude([loadClaudeFixture("hero-copy")]);
    const msg = await claude.messages.create(params);
    expect(msg.role).toBe("assistant");
    expect(msg.stop_reason).toBe("end_turn");
    expect(JSON.parse(msg.content[0].text)).toMatchObject({
      headline: expect.any(String),
    });
    expect(msg.usage).toEqual({ input_tokens: 412, output_tokens: 63 });
    expect(claude.calls).toEqual([params]);
  });

  it("can script a failure followed by a success (retry paths)", async () => {
    const claude = createMockClaude([
      new Error("overloaded"),
      loadClaudeFixture("hero-copy"),
    ]);
    await expect(claude.messages.create(params)).rejects.toThrow("overloaded");
    await expect(claude.messages.create(params)).resolves.toBeDefined();
    expect(claude.remaining()).toBe(0);
  });

  it("fails on an unexpected extra call", async () => {
    const claude = createMockClaude([]);
    await expect(claude.messages.create(params)).rejects.toThrow("exhausted");
  });
});
