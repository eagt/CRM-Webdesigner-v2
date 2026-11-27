import type { SupabaseClient } from "@supabase/supabase-js";
import {
  claudeClientFromEnv,
  createLlmClient,
  providerConfigSchema,
  type LlmClientSetup,
  type ProviderConfig,
} from "@/ai";
import type { Database } from "@/types/database.types";
import { decryptSecret, encryptSecret, SecretBoxError } from "./secret-box";

/**
 * Which AI service an organisation uses (P3.7a), over the table
 * `ai_provider_settings` (migration `20261127120000_ai_provider_settings.sql`).
 * Pass a server-side `service_role` client: nothing else can reach the table
 * until P5.3, and the key must never reach the browser.
 *
 * - `getAiProviderSettings` never returns the key, only whether there is one
 *   and its last four characters.
 * - `saveAiProviderSettings` validates the choice, encrypts the key and writes
 *   one row. `apiKey: undefined` keeps the stored key, `null` removes it, a
 *   string replaces it.
 * - `resolveAiClient` is what generation calls: the organisation's own choice,
 *   or the Claude key from the environment when it has none.
 */

type Db = SupabaseClient<Database>;
type Env = Record<string, string | undefined>;

export type ProviderSettingsErrorCode =
  | "invalid"
  | "key_required"
  | "encryption_not_configured"
  | "not_found"
  | "query_failed";

export class ProviderSettingsError extends Error {
  readonly code: ProviderSettingsErrorCode;
  /** Plain-language problems for a form (`invalid` only). */
  readonly issues: string[];
  constructor(
    code: ProviderSettingsErrorCode,
    message: string,
    options: { cause?: unknown; issues?: string[] } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = "ProviderSettingsError";
    this.code = code;
    this.issues = options.issues ?? [];
  }
}

export interface ProviderSettingsView {
  config: ProviderConfig;
  hasKey: boolean;
  /** The last characters of the key, for "key ending in ...". Never the key. */
  keyHint: string | null;
  updatedAt: string;
}

type Row = Database["public"]["Tables"]["ai_provider_settings"]["Row"];

function configOf(row: Row): ProviderConfig {
  const parsed = providerConfigSchema.safeParse(
    row.kind === "claude"
      ? { kind: "claude", ...(row.model ? { model: row.model } : {}) }
      : { kind: row.kind, baseUrl: row.base_url, model: row.model },
  );
  if (!parsed.success) {
    throw new ProviderSettingsError(
      "invalid",
      `The stored AI provider of organisation ${row.organisation_id} is not valid`,
    );
  }
  return parsed.data;
}

async function readRow(db: Db, organisationId: string): Promise<Row | null> {
  const { data, error } = await db
    .from("ai_provider_settings")
    .select("*")
    .eq("organisation_id", organisationId)
    .maybeSingle();
  if (error) {
    throw new ProviderSettingsError(
      "query_failed",
      `Could not read the AI provider of organisation ${organisationId}: ${error.message}`,
      { cause: error },
    );
  }
  return data;
}

/** The organisation's choice without its key, or `null` when it has none (the environment's Claude key is used). */
export async function getAiProviderSettings(
  db: Db,
  organisationId: string,
): Promise<ProviderSettingsView | null> {
  const row = await readRow(db, organisationId);
  if (!row) return null;
  return {
    config: configOf(row),
    hasKey: row.encrypted_key !== null,
    keyHint: row.key_hint,
    updatedAt: row.updated_at,
  };
}

export interface SaveProviderInput {
  organisationId: string;
  /** Who changed it (an `auth.users` id). */
  authorId: string;
  /** Checked with `providerConfigSchema`; the form's raw values are fine. */
  config: unknown;
  /** `undefined` keeps the stored key, `null` removes it, a string replaces it. */
  apiKey?: string | null;
  now?: Date;
  /** For tests: the environment holding the encryption secret. */
  env?: Env;
}

export async function saveAiProviderSettings(
  db: Db,
  input: SaveProviderInput,
): Promise<ProviderSettingsView> {
  const parsed = providerConfigSchema.safeParse(input.config);
  if (!parsed.success) {
    throw new ProviderSettingsError("invalid", "The AI provider is not valid", {
      issues: parsed.error.issues.map((issue) => issue.message),
    });
  }
  const config = parsed.data;
  const newKey =
    typeof input.apiKey === "string" ? input.apiKey.trim() : input.apiKey;
  if (newKey === "") {
    throw new ProviderSettingsError("invalid", "The key is empty", {
      issues: ["Enter the key, or leave it out to keep the current one."],
    });
  }

  const existing = await readRow(db, input.organisationId);
  let encrypted: string | null;
  let hint: string | null;
  if (typeof newKey === "string") {
    try {
      encrypted = encryptSecret(newKey, input.organisationId, input.env);
    } catch (error) {
      if (error instanceof SecretBoxError) {
        throw new ProviderSettingsError(
          "encryption_not_configured",
          "Keys cannot be stored yet: the server has no encryption secret",
        );
      }
      throw error;
    }
    hint = newKey.slice(-4);
  } else if (newKey === null) {
    encrypted = null;
    hint = null;
  } else {
    encrypted = existing?.encrypted_key ?? null;
    hint = existing?.key_hint ?? null;
  }
  if (config.kind === "claude" && !encrypted) {
    throw new ProviderSettingsError("key_required", "Claude needs a key", {
      issues: ["Enter the Claude key."],
    });
  }

  const { data, error } = await db
    .from("ai_provider_settings")
    .upsert(
      {
        organisation_id: input.organisationId,
        kind: config.kind,
        base_url: config.kind === "openai_compatible" ? config.baseUrl : null,
        model: config.model ?? null,
        encrypted_key: encrypted,
        key_hint: hint,
        updated_by: input.authorId,
        updated_at: (input.now ?? new Date()).toISOString(),
      },
      { onConflict: "organisation_id" },
    )
    .select("*")
    .single();
  if (error || !data) {
    if (error?.code === "23503") {
      throw new ProviderSettingsError(
        "not_found",
        `Organisation ${input.organisationId} or the author does not exist`,
        { cause: error },
      );
    }
    throw new ProviderSettingsError(
      "query_failed",
      `Could not save the AI provider${error ? `: ${error.message}` : ""}`,
      { cause: error },
    );
  }
  return {
    config: configOf(data),
    hasKey: data.encrypted_key !== null,
    keyHint: data.key_hint,
    updatedAt: data.updated_at,
  };
}

/** Go back to the environment's Claude key. Removes the stored key too. */
export async function clearAiProviderSettings(
  db: Db,
  organisationId: string,
): Promise<void> {
  const { error } = await db
    .from("ai_provider_settings")
    .delete()
    .eq("organisation_id", organisationId);
  if (error) {
    throw new ProviderSettingsError(
      "query_failed",
      `Could not remove the AI provider: ${error.message}`,
      { cause: error },
    );
  }
}

/**
 * The client generation uses for an organisation: its own choice (the stored
 * key decrypted for this one call), or the Claude key from the environment
 * when it has no choice. `null` means "AI is not set up" (no choice and no
 * environment key, or Claude chosen without a usable key). A stored choice that
 * cannot be used (the encryption secret is missing or changed, or the row is
 * invalid) also gives `null` and is reported to the server log by name only:
 * it never falls back to the environment's key, because that would quietly
 * spend somebody else's allowance.
 */
export async function resolveAiClient(
  db: Db,
  organisationId: string,
  options: { env?: Env; fetch?: typeof fetch } = {},
): Promise<LlmClientSetup | null> {
  const env = options.env ?? process.env;
  let row: Row | null;
  try {
    row = await readRow(db, organisationId);
  } catch (error) {
    console.error(
      "[ai] provider_not_read:",
      error instanceof Error ? error.name : typeof error,
    );
    return null;
  }
  if (!row) return claudeClientFromEnv(env);

  try {
    const key = row.encrypted_key
      ? decryptSecret(row.encrypted_key, organisationId, env)
      : undefined;
    return createLlmClient(configOf(row), key, {
      ...(options.fetch ? { fetch: options.fetch } : {}),
    });
  } catch (error) {
    console.error(
      "[ai] provider_not_usable:",
      error instanceof Error ? error.name : typeof error,
    );
    return null;
  }
}
