/**
 * Which AI service an organisation uses (P3.7a): Claude, or any service that
 * speaks the OpenAI-compatible chat API. This file holds the non-secret part of
 * the choice (what is stored in plain text, and what the settings form
 * validates) and builds the client from it. The key is never part of the
 * config: it is stored encrypted by `src/crm` and handed to `createLlmClient`
 * at the moment of use.
 */

import { z } from "zod";
import {
  createClaudeClient,
  DEFAULT_CLAUDE_MODEL,
  type ClaudeClient,
} from "./client";
import { createOpenAiCompatibleClient } from "./openai-compatible";

export const PROVIDER_KINDS = ["claude", "openai_compatible"] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];

export const MAX_BASE_URL_LENGTH = 300;
export const MAX_MODEL_LENGTH = 200;

/**
 * A service on THIS machine (a local Ollama or LM Studio): the name
 * `localhost` or any `*.localhost`, the whole IPv4 loopback range 127.0.0.0/8,
 * or `[::1]`. The URL parser has already turned other spellings of an IPv4
 * address (decimal, hex, octal) into dotted form.
 */
function isLoopbackHost(host: string): boolean {
  const name = host.replace(/\.$/, "");
  return (
    name === "localhost" ||
    name.endsWith(".localhost") ||
    name === "[::1]" ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(name)
  );
}

/**
 * True for an IPv4 literal the server must never call: unspecified, private,
 * shared (carrier-grade NAT), link-local and cloud metadata, the IETF and
 * documentation blocks, benchmarking, multicast and reserved (including
 * broadcast). Loopback is handled apart (`isLoopbackHost`).
 */
function isBlockedIpv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return (
    a === 0 ||
    a === 10 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

/**
 * Names that can only point inside a network: one label with no dot (resolved
 * through local search domains), and the suffixes kept for private use.
 */
function isInternalName(host: string): boolean {
  const name = host.replace(/\.$/, "");
  return (
    !name.includes(".") ||
    /\.(internal|local|localdomain|lan|intranet|corp|home\.arpa)$/.test(name)
  );
}

export type BaseUrlResult =
  { ok: true; url: string } | { ok: false; message: string };

/**
 * The address of an OpenAI-compatible service, checked and tidied: `https`
 * (plain `http` only for this machine, for a local model), no login in the
 * address, no query or fragment, no trailing slash, and nothing that points
 * inside a network: no private, link-local, metadata or reserved IP address, no
 * IPv6 literal but `[::1]`, and no internal-only name (the server will call
 * this address, so it must not reach inside our network).
 *
 * An address on this machine passes HERE (the settings form runs in a browser
 * and cannot know the server's setting), but the server refuses to save or
 * call one unless `AI_ALLOW_LOCAL_SERVICE` is on (`isLocalBaseUrl`,
 * `localServiceAllowed`). A public NAME that resolves to a private address is
 * not caught here (that needs a DNS check at call time; X.3 owns it), which is
 * acceptable because only an administrator can set it.
 */
export function normaliseBaseUrl(input: string): BaseUrlResult {
  const text = input.trim();
  if (!text || text.length > MAX_BASE_URL_LENGTH) {
    return {
      ok: false,
      message: `The address must be 1 to ${MAX_BASE_URL_LENGTH} characters.`,
    };
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, message: "That is not a web address." };
  }
  const host = url.hostname.toLowerCase();
  const loopback = isLoopbackHost(host);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) {
    return {
      ok: false,
      message:
        "The address must start with https:// (http:// is allowed only for a model on this machine).",
    };
  }
  if (url.username || url.password) {
    return { ok: false, message: "Do not put a login in the address." };
  }
  if (url.search || url.hash) {
    return {
      ok: false,
      message: "The address must not have a query or a fragment.",
    };
  }
  if (
    !loopback &&
    (isBlockedIpv4(host) || host.startsWith("[") || isInternalName(host))
  ) {
    return {
      ok: false,
      message: "The address must not point at a private network.",
    };
  }
  return { ok: true, url: `${url.origin}${url.pathname.replace(/\/+$/, "")}` };
}

/** The server setting that allows a service on this machine. Off unless it is exactly `true`. */
export const LOCAL_SERVICE_ENV = "AI_ALLOW_LOCAL_SERVICE";

/**
 * Whether an address (already through `normaliseBaseUrl`) is on this machine.
 * Such an address is saved and called only when `localServiceAllowed` says so:
 * on a hosted server, "this machine" is the server itself and whatever runs
 * next to it.
 */
export function isLocalBaseUrl(baseUrl: string): boolean {
  try {
    return isLoopbackHost(new URL(baseUrl).hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function localServiceAllowed(
  env: Record<string, string | undefined>,
): boolean {
  return env[LOCAL_SERVICE_ENV]?.trim() === "true";
}

/**
 * The key a person types for a service (P3.7b). Printable ASCII with no
 * spaces (real keys are; it also keeps the stored form small), 8 to 500
 * characters after trimming. Only the key's last four characters are ever
 * shown, and only when it has at least `KEY_HINT_MIN_LENGTH`.
 */
export const API_KEY_LIMITS = { min: 8, max: 500 } as const;
export const KEY_HINT_MIN_LENGTH = 16;

export const apiKeySchema = z
  .string()
  .trim()
  .min(
    API_KEY_LIMITS.min,
    `A key has at least ${API_KEY_LIMITS.min} characters.`,
  )
  .max(
    API_KEY_LIMITS.max,
    `A key has at most ${API_KEY_LIMITS.max} characters.`,
  )
  .regex(/^[\x21-\x7e]+$/, "A key has no spaces or special characters.");

/** The last four characters of a key, or `null` when the key is too short to show any of it. */
export function keyHintOf(key: string): string | null {
  return key.length >= KEY_HINT_MIN_LENGTH ? key.slice(-4) : null;
}

const modelSchema = z
  .string()
  .trim()
  .min(1, "Enter a model name.")
  .max(MAX_MODEL_LENGTH)
  .regex(/^[^\s\u0000-\u001f]+$/, "A model name has no spaces.");

/** The stored, non-secret choice. Strict: no other key is accepted. */
export const providerConfigSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("claude"),
    /** Optional: the default is the cheapest current model. */
    model: modelSchema.optional(),
  }),
  z.strictObject({
    kind: z.literal("openai_compatible"),
    baseUrl: z.string().transform((value, ctx) => {
      const result = normaliseBaseUrl(value);
      if (!result.ok) {
        ctx.addIssue({ code: "custom", message: result.message });
        return z.NEVER;
      }
      return result.url;
    }),
    model: modelSchema,
  }),
]);
export type ProviderConfig = z.infer<typeof providerConfigSchema>;

/** What a person is told next to the settings, in plain words. */
export const PROVIDER_NOTICE =
  "The questionnaire answers are sent to the service you choose. Some free services keep or learn from what they receive, so check its terms before using client information.";

export interface LlmClientSetup {
  client: ClaudeClient;
  model: string;
}

/**
 * The client for a stored choice and its key. `null` when the choice cannot be
 * used: Claude without a key. (A service on this machine may run without one.)
 */
export function createLlmClient(
  config: ProviderConfig,
  apiKey: string | undefined,
  options: { fetch?: typeof fetch } = {},
): LlmClientSetup | null {
  const key = apiKey?.trim();
  if (config.kind === "claude") {
    if (!key) return null;
    return {
      client: createClaudeClient({
        apiKey: key,
        ...(options.fetch ? { fetch: options.fetch } : {}),
      }),
      model: config.model ?? DEFAULT_CLAUDE_MODEL,
    };
  }
  return {
    client: createOpenAiCompatibleClient({
      baseUrl: config.baseUrl,
      ...(key ? { apiKey: key } : {}),
      ...(options.fetch ? { fetch: options.fetch } : {}),
    }),
    model: config.model,
  };
}
