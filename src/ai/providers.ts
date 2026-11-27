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

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** True for an IPv4 literal in a private, link-local, metadata or unspecified range. */
function isPrivateIpv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 0 ||
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

export type BaseUrlResult =
  { ok: true; url: string } | { ok: false; message: string };

/**
 * The address of an OpenAI-compatible service, checked and tidied: `https`
 * (plain `http` only for this machine, `localhost` or `127.0.0.1`, for a local
 * model), no login in the address, no query or fragment, no trailing slash,
 * and no private, link-local or metadata IP address (the server will call this
 * address, so it must not reach inside our network). A NAME that resolves to
 * a private address is not caught here (that needs a DNS check at call time;
 * X.3 owns it), which is acceptable because only an administrator can set it.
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
  const loopback = LOOPBACK.has(host);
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
  if (!loopback && (isPrivateIpv4(host) || host.startsWith("["))) {
    return {
      ok: false,
      message: "The address must not point at a private network.",
    };
  }
  return { ok: true, url: `${url.origin}${url.pathname.replace(/\/+$/, "")}` };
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
