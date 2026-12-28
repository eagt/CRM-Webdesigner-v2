/**
 * An adapter for any service that speaks the OpenAI-compatible chat API
 * (`POST {baseUrl}/chat/completions`): OpenRouter, Groq, Together, a local
 * Ollama or LM Studio, vLLM, and similar (P3.7a). It implements the same narrow
 * `ClaudeClient` interface as the Claude client (the interface is the
 * provider-neutral one; only its name is Claude's), by translating each request
 * to the chat-completions shape and each answer back to the Messages shape. So
 * the prompts, the repair loop, the retry rules and the usage count in
 * `generate.ts` work unchanged.
 *
 * Server-side only, plain `fetch`, no dependency. The key is optional (a local
 * model needs none), is sent only in the `Authorization` header, and is never
 * put in an error message.
 *
 * What the translation does:
 * - `system` becomes a system message; a `tool_use` block of the assistant
 *   becomes `tool_calls`; a `tool_result` block of the user becomes a `tool`
 *   message; `tool_choice` and `tools` map one to one.
 * - The answer's text becomes a `text` block, each `tool_calls` entry a
 *   `tool_use` block (its JSON arguments parsed; text that is not JSON is kept
 *   as a string, so validation fails and the repair loop answers it).
 * - `finish_reason` maps to `stop_reason`; `prompt_tokens` and
 *   `completion_tokens` to `input_tokens` and `output_tokens` (0 when the
 *   service reports none).
 * - Many small or free models ignore a forced tool call and answer with JSON
 *   in plain text (often in a code fence). When a tool was forced and no tool
 *   call came back, a single JSON object in the text is taken as that tool's
 *   input. Anything else is left alone, and the caller reports "no output".
 */

import {
  ClaudeApiError,
  DEFAULT_TIMEOUT_MS,
  RETRYABLE_STATUS,
  retryAfterMs,
  type ClaudeClient,
  type ClaudeContentBlock,
  type ClaudeMessage,
  type ClaudeMessageParams,
} from "./client";
import { guardedFetch, type Resolver } from "@/scrape";
import { localFetch } from "./local-fetch";
import { isLocalBaseUrl } from "./providers";

export interface OpenAiCompatibleOptions {
  /** Without `/chat/completions`, e.g. `https://openrouter.ai/api/v1`. Validate it with `normaliseBaseUrl` first. */
  baseUrl: string;
  /** Optional: a local model needs none. */
  apiKey?: string;
  /** For tests: replaces the global `fetch`. */
  fetch?: typeof fetch;
  /** For tests: replaces the machine's DNS in the address check (X.3f). */
  resolve?: Resolver;
  timeoutMs?: number;
}

type ChatToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
  extra_content?: unknown;
};

type ChatMessage =
  | { role: "system" | "user"; content: string }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: ChatToolCall[];
    }
  | { role: "tool"; tool_call_id: string; content: string };

/** The request body for `/chat/completions`. Exported for tests. */
export function toChatRequest(params: ClaudeMessageParams): {
  body: Record<string, unknown>;
} {
  const messages: ChatMessage[] = [];
  if (params.system) messages.push({ role: "system", content: params.system });

  for (const message of params.messages) {
    if (typeof message.content === "string") {
      messages.push({ role: message.role, content: message.content });
      continue;
    }
    const text = message.content
      .filter(
        (block): block is Extract<ClaudeContentBlock, { type: "text" }> =>
          block.type === "text",
      )
      .map((block) => block.text)
      .join("\n");
    if (message.role === "assistant") {
      const calls = message.content
        .filter(
          (block): block is Extract<ClaudeContentBlock, { type: "tool_use" }> =>
            block.type === "tool_use",
        )
        .map((block): ChatToolCall => ({
          id: block.id,
          type: "function",
          function: {
            name: block.name,
            arguments: JSON.stringify(block.input ?? {}),
          },
          // Gemini refuses a correction without its "thought signature".
          ...(block.extra_content === undefined
            ? {}
            : { extra_content: block.extra_content }),
        }));
      messages.push({
        role: "assistant",
        content: text || null,
        ...(calls.length ? { tool_calls: calls } : {}),
      });
      continue;
    }
    // A user message: tool results first (they answer the assistant's calls),
    // then any text.
    for (const block of message.content) {
      if (block.type === "tool_result") {
        messages.push({
          role: "tool",
          tool_call_id: block.tool_use_id,
          content: block.is_error ? `Error: ${block.content}` : block.content,
        });
      }
    }
    if (text) messages.push({ role: "user", content: text });
  }

  const body: Record<string, unknown> = {
    model: params.model,
    max_tokens: params.max_tokens,
    messages,
  };
  if (params.temperature !== undefined) body.temperature = params.temperature;
  if (params.tools?.length) {
    body.tools = params.tools.map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.input_schema,
      },
    }));
  }
  if (params.tool_choice) {
    body.tool_choice =
      params.tool_choice.type === "tool"
        ? { type: "function", function: { name: params.tool_choice.name } }
        : "auto";
  }
  return { body };
}

const FINISH_TO_STOP: Record<string, ClaudeMessage["stop_reason"]> = {
  stop: "end_turn",
  length: "max_tokens",
  tool_calls: "tool_use",
  function_call: "tool_use",
  content_filter: "refusal",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A single JSON object in a reply's text, with or without a code fence. */
function jsonObjectIn(text: string): unknown {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return undefined;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** The Messages-shaped answer for a chat-completions body. Exported for tests. */
export function fromChatResponse(
  body: unknown,
  params: ClaudeMessageParams,
): ClaudeMessage {
  const choice =
    isRecord(body) && Array.isArray(body.choices) ? body.choices[0] : undefined;
  const message = isRecord(choice) ? choice.message : undefined;
  if (!isRecord(message)) {
    throw new ClaudeApiError(
      "invalid_response",
      "The AI service answered without a message",
    );
  }

  const content: ClaudeContentBlock[] = [];
  const text = typeof message.content === "string" ? message.content : "";
  const calls = Array.isArray(message.tool_calls) ? message.tool_calls : [];

  for (const [index, call] of calls.entries()) {
    const fn = isRecord(call) ? call.function : undefined;
    if (!isRecord(fn) || typeof fn.name !== "string") continue;
    let input: unknown = fn.arguments;
    if (typeof fn.arguments === "string") {
      try {
        input = JSON.parse(fn.arguments);
      } catch {
        input = fn.arguments; // not JSON: validation fails and repair answers it
      }
    }
    content.push({
      type: "tool_use",
      id:
        isRecord(call) && typeof call.id === "string"
          ? call.id
          : `call_${index}`,
      name: fn.name,
      input,
      ...(isRecord(call) && call.extra_content !== undefined
        ? { extra_content: call.extra_content }
        : {}),
    });
  }

  const forced =
    params.tool_choice?.type === "tool" ? params.tool_choice.name : undefined;
  if (forced && content.length === 0) {
    const input = jsonObjectIn(text);
    if (input !== undefined) {
      content.push({
        type: "tool_use",
        id: "call_from_text",
        name: forced,
        input,
      });
    }
  }
  const asToolText = content.some(
    (block) => block.type === "tool_use" && block.id === "call_from_text",
  );
  if (text && !asToolText) content.unshift({ type: "text", text });

  const finish = isRecord(choice) ? choice.finish_reason : undefined;
  let stop: ClaudeMessage["stop_reason"] =
    typeof finish === "string" ? (FINISH_TO_STOP[finish] ?? "end_turn") : null;
  // A service may say "stop" with tool calls in the answer.
  if (content.some((block) => block.type === "tool_use") && stop === "end_turn")
    stop = "tool_use";

  const usage = isRecord(body) && isRecord(body.usage) ? body.usage : {};
  const count = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0
      ? Math.trunc(value)
      : 0;

  return {
    id: isRecord(body) && typeof body.id === "string" ? body.id : "chatcmpl",
    type: "message",
    role: "assistant",
    model:
      isRecord(body) && typeof body.model === "string"
        ? body.model
        : params.model,
    content,
    stop_reason: stop,
    stop_sequence: null,
    usage: {
      input_tokens: count(usage.prompt_tokens),
      output_tokens: count(usage.completion_tokens),
    },
  };
}

/** An error object in a body (`{ error: { message, type, code } }`), if there is one. */
function errorIn(
  body: unknown,
): { message: string; kind: string; status?: number } | null {
  if (!isRecord(body) || !isRecord(body.error)) return null;
  const { message, type, code } = body.error;
  return {
    // Some services answer 200 and put the real status in the body.
    ...(typeof code === "number" ? { status: code } : {}),
    message:
      typeof message === "string"
        ? message.slice(0, 500)
        : "The AI service refused the request",
    kind:
      typeof type === "string"
        ? type
        : typeof code === "string"
          ? code
          : "api_error",
  };
}

/** A service may echo the key it was given in an error; never let that out. */
function redact(message: string, apiKey: string | undefined): string {
  return apiKey ? message.split(apiKey).join("[key]") : message;
}

/** How long a service on this machine gets for one answer: ten minutes. */
export const LOCAL_TIMEOUT_MS = 600_000;

/**
 * Gemini's models think before they write, and the thinking uses the answer's
 * token limit, so an import was cut off. Asked to think less, one takes about
 * 50 s, too close to the usual 60 s.
 */
export const GEMINI_TIMEOUT_MS = 120_000;
const isGemini = (baseUrl: string) =>
  URL.parse(baseUrl)?.hostname === "generativelanguage.googleapis.com";

export function createOpenAiCompatibleClient(
  options: OpenAiCompatibleOptions,
): ClaudeClient {
  if (typeof window !== "undefined") {
    throw new Error("The AI client must only be created on the server");
  }
  // A model on this machine is slow, and sending a request again after it ran
  // out of time would only start the answer from nothing.
  const local = isLocalBaseUrl(options.baseUrl);
  // A service on the internet is called through the scraper's guard (X.3f):
  // the name is resolved and checked at call time, the connection is pinned to
  // the checked address, and a redirect is refused (it could carry the key).
  const doFetch = local
    ? (options.fetch ?? localFetch)
    : options.fetch && !options.resolve
      ? options.fetch
      : guardedFetch({
          maxRedirects: 0,
          ...(options.fetch ? { fetch: options.fetch } : {}),
          ...(options.resolve ? { resolve: options.resolve } : {}),
        });
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const apiKey = options.apiKey?.trim();
  const gemini = isGemini(baseUrl);
  const timeoutMs =
    options.timeoutMs ??
    (local
      ? LOCAL_TIMEOUT_MS
      : gemini
        ? GEMINI_TIMEOUT_MS
        : DEFAULT_TIMEOUT_MS);

  return {
    local,
    messages: {
      async create(params) {
        let response: Response;
        try {
          response = await doFetch(`${baseUrl}/chat/completions`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
            },
            body: JSON.stringify({
              ...toChatRequest(params).body,
              ...(gemini ? { reasoning_effort: "low" } : {}),
            }),
            signal: AbortSignal.timeout(timeoutMs),
            // A redirect could carry the key to another host.
            redirect: "error",
          });
        } catch (cause) {
          const timedOut =
            cause instanceof Error &&
            (cause.name === "TimeoutError" || cause.name === "AbortError");
          throw new ClaudeApiError(
            timedOut ? "timeout" : "network",
            timedOut
              ? `The AI service did not answer within ${timeoutMs} ms`
              : "The AI service could not be reached",
            { retryable: !(local && timedOut), cause },
          );
        }

        let body: unknown;
        try {
          body = await response.json();
        } catch (cause) {
          throw new ClaudeApiError(
            "invalid_response",
            `The AI service sent a reply that is not JSON (status ${response.status})`,
            {
              status: response.status,
              retryable: RETRYABLE_STATUS.has(response.status),
              cause,
            },
          );
        }

        const failure = errorIn(body);
        if (!response.ok || failure) {
          const { message, kind } = failure ?? {
            message: "The AI service refused the request",
            kind: "api_error",
          };
          const status =
            response.ok && failure?.status ? failure.status : response.status;
          const wait = retryAfterMs(response.headers.get("retry-after"));
          throw new ClaudeApiError(
            kind,
            `AI service error ${status} (${kind}): ${redact(message, apiKey)}`,
            {
              status,
              retryable: RETRYABLE_STATUS.has(status),
              ...(wait !== undefined ? { retryAfterMs: wait } : {}),
            },
          );
        }
        return fromChatResponse(body, params);
      },
    },
  };
}
