import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  ClaudeClient,
  ClaudeMessage,
  ClaudeMessageParams,
} from "@/ai/client";

export type { ClaudeClient, ClaudeMessage, ClaudeMessageParams };

/**
 * Stand-in for the Claude API in tests (CLAUDE.md: no real AI calls). The shape
 * matches the Messages API fields our code will read. The types are the real
 * client's (`src/ai/client.ts`), so the mock cannot drift from them.
 */

/** A recorded response, stored as JSON in tests/fixtures/claude/. */
export interface ClaudeFixture {
  name: string;
  description?: string;
  response: {
    /** A text block. */
    text?: string;
    /** Tool calls the model made, in order (the structured answer is the input). */
    toolUses?: { name: string; input: unknown }[];
    stop_reason?: ClaudeMessage["stop_reason"];
    usage?: ClaudeMessage["usage"];
  };
}

export type ClaudeStep = ClaudeFixture | Error;

export interface MockClaude extends ClaudeClient {
  /** Every request received, in order. Assert on prompts here. */
  readonly calls: ClaudeMessageParams[];
  /** How many scripted steps have not been consumed. */
  remaining(): number;
}

export function loadClaudeFixture(name: string): ClaudeFixture {
  const path = join(process.cwd(), "tests/fixtures/claude", `${name}.json`);
  return JSON.parse(readFileSync(path, "utf8")) as ClaudeFixture;
}

/**
 * Replies to each call with the next scripted step: a fixture, or an Error to
 * throw (to test retry and repair paths). Calling past the end of the script
 * throws, so an unexpected extra AI call fails the test.
 */
export function createMockClaude(script: ClaudeStep[]): MockClaude {
  const queue = [...script];
  const calls: ClaudeMessageParams[] = [];
  return {
    calls,
    remaining: () => queue.length,
    messages: {
      async create(params) {
        calls.push(params);
        const step = queue.shift();
        if (!step) {
          throw new Error(
            `Mock Claude received call #${calls.length} but the script is exhausted`,
          );
        }
        if (step instanceof Error) throw step;
        return {
          id: `msg_mock_${calls.length}`,
          type: "message",
          role: "assistant",
          model: params.model,
          content: [
            ...(step.response.text === undefined
              ? []
              : [{ type: "text" as const, text: step.response.text }]),
            ...(step.response.toolUses ?? []).map((use, index) => ({
              type: "tool_use" as const,
              id: `toolu_mock_${calls.length}_${index}`,
              name: use.name,
              input: structuredClone(use.input),
            })),
          ],
          stop_reason:
            step.response.stop_reason ??
            (step.response.toolUses?.length ? "tool_use" : "end_turn"),
          stop_sequence: null,
          usage: step.response.usage ?? {
            input_tokens: 100,
            output_tokens: 50,
          },
        };
      },
    },
  };
}
