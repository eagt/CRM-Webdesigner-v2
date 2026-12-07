/**
 * The Claude Messages API client (P3.3), server-side only, over plain `fetch`
 * (no SDK, so no new dependency). The rest of `src/ai` depends on the narrow
 * `ClaudeClient` interface below, which the test mock (`tests/mocks/claude.ts`)
 * also implements, so the mock cannot drift from the real shape.
 *
 * Nothing here runs without a key: `claudeClientFromEnv` returns `null` when
 * `ANTHROPIC_API_KEY` is not set. The key is read from the environment only,
 * never stored, logged or put in an error message.
 */

export interface ClaudeTool {
  name: string;
  description: string;
  /** A JSON Schema object. */
  input_schema: Record<string, unknown>;
}

export type ClaudeContentBlock =
  | { type: "text"; text: string }
  | {
      type: "tool_use";
      id: string;
      name: string;
      input: unknown;
      /** Another service's data on its own call, sent back with it (Gemini). */
      extra_content?: unknown;
    }
  | {
      type: "tool_result";
      tool_use_id: string;
      content: string;
      is_error?: boolean;
    };

export interface ClaudeMessageParams {
  model: string;
  max_tokens: number;
  system?: string;
  messages: {
    role: "user" | "assistant";
    content: string | ClaudeContentBlock[];
  }[];
  tools?: ClaudeTool[];
  tool_choice?: { type: "auto" } | { type: "tool"; name: string };
  temperature?: number;
}

export interface ClaudeMessage {
  id: string;
  type: "message";
  role: "assistant";
  model: string;
  content: ClaudeContentBlock[];
  stop_reason:
    "end_turn" | "max_tokens" | "stop_sequence" | "tool_use" | "refusal" | null;
  stop_sequence: string | null;
  usage: { input_tokens: number; output_tokens: number };
}

export interface ClaudeClient {
  /** The service runs on this machine: slow, and no host ends the request. */
  readonly local?: boolean;
  messages: { create(params: ClaudeMessageParams): Promise<ClaudeMessage> };
}

/** The environment variable the key is read from. */
export const CLAUDE_API_KEY_ENV = "ANTHROPIC_API_KEY";
/** Optional: overrides `DEFAULT_CLAUDE_MODEL`. */
export const CLAUDE_MODEL_ENV = "ANTHROPIC_MODEL";
/**
 * The default model: the smallest and cheapest of the current family, because
 * every call is billed. Override with `ANTHROPIC_MODEL` for better writing.
 */
export const DEFAULT_CLAUDE_MODEL = "claude-haiku-5-5";

export const CLAUDE_API_URL = "https://api.anthropic.com";
export const CLAUDE_API_VERSION = "2023-06-01";
export const DEFAULT_TIMEOUT_MS = 60_000;

/**
 * A failed API call. `retryable` is true for what a second try can fix: no
 * answer (network, timeout), 408, 409, 429, 5xx and 529 (overloaded).
 * `retryAfterMs` comes from the `retry-after` header when the API sent one.
 * The message never contains the key or the request.
 */
export class ClaudeApiError extends Error {
  readonly status: number | undefined;
  readonly retryable: boolean;
  readonly retryAfterMs: number | undefined;
  /** The API's error type (`rate_limit_error`...), or `network` / `timeout`. */
  readonly kind: string;

  constructor(
    kind: string,
    message: string,
    details: {
      status?: number;
      retryable?: boolean;
      retryAfterMs?: number;
      cause?: unknown;
    } = {},
  ) {
    super(message, { cause: details.cause });
    this.name = "ClaudeApiError";
    this.kind = kind;
    this.status = details.status;
    this.retryable = details.retryable ?? false;
    this.retryAfterMs = details.retryAfterMs;
  }
}

export const RETRYABLE_STATUS = new Set([
  408, 409, 429, 500, 502, 503, 504, 529,
]);

export interface ClaudeClientOptions {
  apiKey: string;
  /** For tests: replaces the global `fetch`. */
  fetch?: typeof fetch;
  baseUrl?: string;
  timeoutMs?: number;
}

/** Seconds (or an HTTP date) in a `retry-after` header, as milliseconds. */
export function retryAfterMs(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

export function createClaudeClient(options: ClaudeClientOptions): ClaudeClient {
  if (typeof window !== "undefined") {
    throw new Error("The Claude client must only be created on the server");
  }
  const { apiKey } = options;
  if (!apiKey.trim()) throw new Error("The Claude client needs an API key");
  const doFetch = options.fetch ?? fetch;
  const baseUrl = (options.baseUrl ?? CLAUDE_API_URL).replace(/\/+$/, "");
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return {
    messages: {
      async create(params) {
        let response: Response;
        try {
          response = await doFetch(`${baseUrl}/v1/messages`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-api-key": apiKey,
              "anthropic-version": CLAUDE_API_VERSION,
            },
            body: JSON.stringify(params),
            signal: AbortSignal.timeout(timeoutMs),
          });
        } catch (cause) {
          const timedOut =
            cause instanceof Error &&
            (cause.name === "TimeoutError" || cause.name === "AbortError");
          throw new ClaudeApiError(
            timedOut ? "timeout" : "network",
            timedOut
              ? `The Claude API did not answer within ${timeoutMs} ms`
              : "The Claude API could not be reached",
            { retryable: true, cause },
          );
        }

        let body: unknown;
        try {
          body = await response.json();
        } catch (cause) {
          throw new ClaudeApiError(
            "invalid_response",
            `The Claude API sent a reply that is not JSON (status ${response.status})`,
            {
              status: response.status,
              retryable: RETRYABLE_STATUS.has(response.status),
              cause,
            },
          );
        }

        if (!response.ok) {
          const error = (
            body as { error?: { type?: unknown; message?: unknown } }
          )?.error;
          const kind =
            typeof error?.type === "string" ? error.type : "api_error";
          const message =
            typeof error?.message === "string"
              ? error.message
              : "The Claude API refused the request";
          throw new ClaudeApiError(
            kind,
            `Claude API error ${response.status} (${kind}): ${message}`,
            {
              status: response.status,
              retryable: RETRYABLE_STATUS.has(response.status),
              ...(retryAfterMs(response.headers.get("retry-after")) !==
              undefined
                ? {
                    retryAfterMs: retryAfterMs(
                      response.headers.get("retry-after"),
                    ) as number,
                  }
                : {}),
            },
          );
        }
        return body as ClaudeMessage;
      },
    },
  };
}

/**
 * A client from the environment, or `null` when there is no key (so code can
 * say "AI is not set up" instead of failing). The model is `ANTHROPIC_MODEL`
 * or the default.
 */
export function claudeClientFromEnv(
  env: Record<string, string | undefined> = process.env,
): { client: ClaudeClient; model: string } | null {
  const apiKey = env[CLAUDE_API_KEY_ENV]?.trim();
  if (!apiKey) return null;
  return {
    client: createClaudeClient({ apiKey }),
    model: env[CLAUDE_MODEL_ENV]?.trim() || DEFAULT_CLAUDE_MODEL,
  };
}
