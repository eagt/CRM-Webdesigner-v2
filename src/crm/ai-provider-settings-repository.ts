import type { SupabaseClient } from "@supabase/supabase-js";
import {
  apiKeySchema,
  claudeClientFromEnv,
  createLlmClient,
  isLocalBaseUrl,
  keyHintOf,
  LOCAL_SERVICE_ENV,
  localServiceAllowed,
  providerConfigSchema,
  type LlmClientSetup,
  type ProviderConfig,
} from "@/ai";
import type { Database } from "@/types/database.types";
import {
  decryptSecret,
  encryptSecret,
  needsReencryption,
  reencryptSecret,
  SecretBoxError,
} from "./secret-box";

/**
 * Which AI service an organisation uses (P3.7a, hardened in P3.7b), over the
 * table `ai_provider_settings` (migrations `20261127120000_ai_provider_settings.sql`
 * and `20261127150000_ai_provider_key_hardening.sql`). Pass a server-side
 * `service_role` client: nothing else can reach the table, and the key must
 * never reach the browser. The table stays `service_role` only for good: the
 * admin screen (P5.6) checks the person in its server action and calls this.
 *
 * - `getAiProviderSettings` never reads the key: only whether there is one and,
 *   for a long enough key, its last four characters.
 * - `saveAiProviderSettings` validates the choice and the key, encrypts the
 *   key and writes one row. `apiKey: undefined` keeps the stored key, but only
 *   while the service stays the same: a stored key is never sent to a new
 *   kind or address (`key_required`). `null` removes it, a string replaces it.
 * - `resolveAiClient` is what generation calls: the organisation's own choice,
 *   or the Claude key from the environment when it has none.
 * - `reencryptAiProviderKeys` seals every stored key again with the current
 *   encryption secret (rotation).
 *
 * The stored key is bound to the organisation, the kind and the address
 * (`keyContext`), so even a change made straight in the database (a new
 * `base_url` on a row) makes the key unreadable instead of sending it to the
 * new address.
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
  /** Plain-language problems for a form (`invalid` and `key_required`). */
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
  /** The last four characters of a long key, for "key ending in ...". Never the key; `null` for a short key. */
  keyHint: string | null;
  updatedAt: string;
}

/** What a screen may see. The ciphertext is not in it. */
const VIEW_COLUMNS =
  "organisation_id, kind, base_url, model, has_key, key_hint, updated_at" as const;
/** What a decrypt needs. Read only where the key is used or kept. */
const KEY_COLUMNS = `${VIEW_COLUMNS}, encrypted_key` as const;

type ViewRow = Pick<
  Database["public"]["Tables"]["ai_provider_settings"]["Row"],
  | "organisation_id"
  | "kind"
  | "base_url"
  | "model"
  | "has_key"
  | "key_hint"
  | "updated_at"
>;
type KeyRow = ViewRow & { encrypted_key: string | null };

/**
 * The authenticated data of a stored key: where it may be used. A key sealed
 * for one organisation, kind and address does not decrypt for another.
 */
export function keyContext(
  organisationId: string,
  kind: string,
  baseUrl: string | null,
): string {
  return JSON.stringify([
    "ai_provider_settings",
    organisationId,
    kind,
    baseUrl,
  ]);
}

const LOCAL_NOT_ALLOWED = `A service on this machine is allowed only when the server sets ${LOCAL_SERVICE_ENV}=true.`;

function configOf(row: ViewRow): ProviderConfig {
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

function viewOf(row: ViewRow): ProviderSettingsView {
  return {
    config: configOf(row),
    hasKey: row.has_key === true,
    keyHint: row.key_hint,
    updatedAt: row.updated_at,
  };
}

async function readRow<C extends typeof VIEW_COLUMNS | typeof KEY_COLUMNS>(
  db: Db,
  organisationId: string,
  columns: C,
): Promise<(C extends typeof KEY_COLUMNS ? KeyRow : ViewRow) | null> {
  const { data, error } = await db
    .from("ai_provider_settings")
    .select(columns)
    .eq("organisation_id", organisationId)
    .maybeSingle();
  if (error) {
    throw new ProviderSettingsError(
      "query_failed",
      `Could not read the AI provider of organisation ${organisationId}: ${error.message}`,
      { cause: error },
    );
  }
  // The column list is one of the two constants above, so the row has exactly
  // those columns; supabase-js cannot infer that through the generic.
  return data as unknown as
    (C extends typeof KEY_COLUMNS ? KeyRow : ViewRow) | null;
}

/** The organisation's choice without its key, or `null` when it has none (the environment's Claude key is used). */
export async function getAiProviderSettings(
  db: Db,
  organisationId: string,
): Promise<ProviderSettingsView | null> {
  const row = await readRow(db, organisationId, VIEW_COLUMNS);
  return row ? viewOf(row) : null;
}

export interface SaveProviderInput {
  organisationId: string;
  /** Who changed it (an `auth.users` id). */
  authorId: string;
  /** Checked with `providerConfigSchema`; the form's raw values are fine. */
  config: unknown;
  /**
   * `undefined` keeps the stored key (only while the kind and address stay the
   * same), `null` removes it, a string replaces it (checked with `apiKeySchema`).
   */
  apiKey?: string | null;
  now?: Date;
  /** For tests: the environment holding the encryption secret and `AI_ALLOW_LOCAL_SERVICE`. */
  env?: Env;
}

export async function saveAiProviderSettings(
  db: Db,
  input: SaveProviderInput,
): Promise<ProviderSettingsView> {
  const env = input.env ?? process.env;
  const parsed = providerConfigSchema.safeParse(input.config);
  if (!parsed.success) {
    throw new ProviderSettingsError("invalid", "The AI provider is not valid", {
      issues: parsed.error.issues.map((issue) => issue.message),
    });
  }
  const config = parsed.data;
  const baseUrl = config.kind === "openai_compatible" ? config.baseUrl : null;
  if (baseUrl && isLocalBaseUrl(baseUrl) && !localServiceAllowed(env)) {
    throw new ProviderSettingsError(
      "invalid",
      "A local service is not allowed",
      {
        issues: [LOCAL_NOT_ALLOWED],
      },
    );
  }

  let newKey: string | null | undefined = input.apiKey;
  if (typeof input.apiKey === "string") {
    if (input.apiKey.trim() === "") {
      throw new ProviderSettingsError("invalid", "The key is empty", {
        issues: ["Enter the key, or leave it out to keep the current one."],
      });
    }
    const key = apiKeySchema.safeParse(input.apiKey);
    if (!key.success) {
      throw new ProviderSettingsError("invalid", "The key is not valid", {
        issues: key.error.issues.map((issue) => issue.message),
      });
    }
    newKey = key.data;
  }

  const context = keyContext(input.organisationId, config.kind, baseUrl);
  const existing =
    newKey === undefined
      ? await readRow(db, input.organisationId, KEY_COLUMNS)
      : null;
  let encrypted: string | null;
  let hint: string | null;
  if (typeof newKey === "string") {
    try {
      encrypted = encryptSecret(newKey, context, env);
    } catch (error) {
      if (error instanceof SecretBoxError) {
        throw new ProviderSettingsError(
          "encryption_not_configured",
          "Keys cannot be stored yet: the server has no encryption secret",
        );
      }
      throw error;
    }
    hint = keyHintOf(newKey);
  } else if (newKey === null) {
    encrypted = null;
    hint = null;
  } else {
    const sameService =
      existing !== null &&
      existing.kind === config.kind &&
      (existing.base_url ?? null) === baseUrl;
    if (existing?.encrypted_key && !sameService) {
      // The stored key belongs to the old service. Sending it to a new address
      // would hand it to whoever runs that address.
      throw new ProviderSettingsError(
        "key_required",
        "The service changed: the key must be entered again",
        {
          issues: [
            "The service or its address changed. Enter the key again: a saved key is never sent to a new address.",
          ],
        },
      );
    }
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
        base_url: baseUrl,
        model: config.model ?? null,
        encrypted_key: encrypted,
        key_hint: hint,
        updated_by: input.authorId,
        updated_at: (input.now ?? new Date()).toISOString(),
      },
      { onConflict: "organisation_id" },
    )
    .select(VIEW_COLUMNS)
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
  return viewOf(data);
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
 * cannot be used also gives `null` and is reported to the server log by name
 * only: the encryption secret is missing or changed, the row is invalid, the
 * kind or address was changed without a new key, or a service on this machine
 * while `AI_ALLOW_LOCAL_SERVICE` is off. It never falls back to the
 * environment's key, because that would quietly spend somebody else's
 * allowance.
 */
export async function resolveAiClient(
  db: Db,
  organisationId: string,
  options: { env?: Env; fetch?: typeof fetch } = {},
): Promise<LlmClientSetup | null> {
  const env = options.env ?? process.env;
  let row: KeyRow | null;
  try {
    row = await readRow(db, organisationId, KEY_COLUMNS);
  } catch (error) {
    console.error(
      "[ai] provider_not_read:",
      error instanceof Error ? error.name : typeof error,
    );
    return null;
  }
  if (!row) return claudeClientFromEnv(env);

  try {
    const config = configOf(row);
    if (
      config.kind === "openai_compatible" &&
      isLocalBaseUrl(config.baseUrl) &&
      !localServiceAllowed(env)
    ) {
      console.error("[ai] provider_not_usable:", "local_service_not_allowed");
      return null;
    }
    const key = row.encrypted_key
      ? decryptSecret(
          row.encrypted_key,
          keyContext(organisationId, row.kind, row.base_url),
          env,
        )
      : undefined;
    return createLlmClient(config, key, {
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

export interface ReencryptResult {
  /** Rows with a key that were looked at. */
  checked: number;
  /** Rows sealed again with the current secret. */
  reencrypted: number;
  /** Organisations whose key could not be read or written (by id; never a key). */
  failed: string[];
}

/** Rows read per page; the API returns at most 1,000 at a time. */
const REENCRYPT_PAGE = 500;

/**
 * Key rotation (P3.7b): every stored key that was sealed with another secret
 * (`AI_KEY_ENCRYPTION_SECRET_PREVIOUS`) is sealed again with the current one
 * (`AI_KEY_ENCRYPTION_SECRET`). Run it once after setting both secrets, from a
 * reviewed one-off on the server; when `failed` is empty and a second run
 * re-encrypts nothing, remove the previous secret.
 *
 * Each row is written only if its ciphertext is still the one that was read,
 * so a key saved meanwhile is never overwritten. A row that cannot be read is
 * reported by organisation id and left as it is. `updated_by` and
 * `updated_at` stay: the choice did not change.
 */
export async function reencryptAiProviderKeys(
  db: Db,
  options: { env?: Env } = {},
): Promise<ReencryptResult> {
  const env = options.env ?? process.env;
  const result: ReencryptResult = { checked: 0, reencrypted: 0, failed: [] };
  for (let from = 0; ; from += REENCRYPT_PAGE) {
    const { data, error } = await db
      .from("ai_provider_settings")
      .select("organisation_id, kind, base_url, encrypted_key")
      .not("encrypted_key", "is", null)
      .order("organisation_id")
      .range(from, from + REENCRYPT_PAGE - 1);
    if (error) {
      throw new ProviderSettingsError(
        "query_failed",
        `Could not read the stored keys: ${error.message}`,
        { cause: error },
      );
    }
    for (const row of data) {
      const stored = row.encrypted_key;
      if (!stored) continue;
      result.checked += 1;
      try {
        if (!needsReencryption(stored, env)) continue;
        const sealed = reencryptSecret(
          stored,
          keyContext(row.organisation_id, row.kind, row.base_url),
          env,
        );
        const { data: written, error: writeError } = await db
          .from("ai_provider_settings")
          .update({ encrypted_key: sealed })
          .eq("organisation_id", row.organisation_id)
          .eq("encrypted_key", stored)
          .select("organisation_id");
        if (writeError) throw writeError;
        if (written.length > 0) result.reencrypted += 1;
      } catch (failure) {
        console.error(
          "[ai] key_not_reencrypted:",
          failure instanceof Error ? failure.name : typeof failure,
        );
        result.failed.push(row.organisation_id);
      }
    }
    if (data.length < REENCRYPT_PAGE) return result;
  }
}
