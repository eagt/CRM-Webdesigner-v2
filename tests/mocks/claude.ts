import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Stand-in for the Claude API in tests (CLAUDE.md: no real AI calls). The shape
 * matches the Messages API fields our code will read. When the real client
 * lands (P3.3, in src/ai) it should depend on a narrow interface like
 * `ClaudeClient`; move that type there and have this mock import it.
 */

export interface ClaudeMessageParams {
  model: string;
  max_tokens: number;
  system?: string;
  messages: { role: "user" | "assistant"; content: string }[];
}

export interface ClaudeMessage {
  id: string;
  type: "message";
  role: "assistant";
  model: string;
  content: { type: "text"; text: string }[];
  stop_reason: "end_turn" | "max_tokens";
  stop_sequence: null;
  usage: { input_tokens: number; output_tokens: number };
}

export interface ClaudeClient {
  messages: { create(params: ClaudeMessageParams): Promise<ClaudeMessage> };
}

/** A recorded response, stored as JSON in tests/fixtures/claude/. */
export interface ClaudeFixture {
  name: string;
  description?: string;
  response: {
    text: string;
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
          content: [{ type: "text", text: step.response.text }],
          stop_reason: step.response.stop_reason ?? "end_turn",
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
