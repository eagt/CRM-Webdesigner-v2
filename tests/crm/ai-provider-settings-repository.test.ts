import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  clearAiProviderSettings,
  getAiProviderSettings,
  keyContext,
  ProviderSettingsError,
  reencryptAiProviderKeys,
  resolveAiClient,
  saveAiProviderSettings,
} from "@/crm/ai-provider-settings-repository";
import {
  decryptSecret,
  encryptSecret,
  ENCRYPTION_SECRET_ENV,
  PREVIOUS_ENCRYPTION_SECRET_ENV,
  secretKeyId,
} from "@/crm/secret-box";
import { argsOf, fakeSupabase } from "../helpers/fake-supabase";

// P3.7a: the provider settings repository with a scripted database, so the
// validation, the key handling and the fall-backs are tested without one.
// What the table itself enforces is in tests/integration/ai-provider-settings.test.ts.
// P3.7b: the key is bound to the service, never follows a change of address,
// is never read by the view, and can be sealed again with a new secret.

const ORG = "00000000-0000-4000-8000-000000000001";
const USER = "00000000-0000-4000-8000-0000000000bb";
const NOW = new Date("2026-11-27T10:00:00.000Z");
const env = { [ENCRYPTION_SECRET_ENV]: randomBytes(32).toString("base64") };
const KEY = "sk-test-0123456789wxyz";

const OPENAI = {
  kind: "openai_compatible",
  baseUrl: "https://openrouter.ai/api/v1",
  model: "vendor/model:free",
};

const CONTEXT = keyContext(ORG, "openai_compatible", OPENAI.baseUrl);

function row(over: Record<string, unknown> = {}) {
  const base = {
    organisation_id: ORG,
    kind: "openai_compatible",
    base_url: OPENAI.baseUrl,
    model: OPENAI.model,
    encrypted_key: encryptSecret(KEY, CONTEXT, env) as string | null,
    key_hint: KEY.slice(-4) as string | null,
    updated_at: NOW.toISOString(),
    ...over,
  };
  return { ...base, has_key: base.encrypted_key !== null };
}
/** The row as the view columns return it: no ciphertext. */
function viewRow(over: Record<string, unknown> = {}) {
  const { encrypted_key: _drop, ...rest } = row(over);
  return rest;
}
const ok = (data: unknown) => ({ data, error: null });

describe("getAiProviderSettings", () => {
  it("returns the choice with a key hint and never the key", async () => {
    const { db, calls } = fakeSupabase({
      ai_provider_settings: [ok(viewRow())],
    });
    const view = await getAiProviderSettings(db, ORG);
    // The ciphertext is not even read.
    expect(String(argsOf(calls[0]!, "select")[0])).not.toMatch(/encrypted_key/);
    expect(view).toEqual({
      config: OPENAI,
      hasKey: true,
      keyHint: "wxyz",
      updatedAt: NOW.toISOString(),
    });
    expect(JSON.stringify(view)).not.toContain(KEY);
  });

  it("returns null when the organisation has no choice", async () => {
    const { db } = fakeSupabase({ ai_provider_settings: [ok(null)] });
    expect(await getAiProviderSettings(db, ORG)).toBeNull();
  });

  it("maps a database failure and an invalid stored row", async () => {
    const failing = fakeSupabase({
      ai_provider_settings: [{ data: null, error: { message: "boom" } }],
    });
    await expect(getAiProviderSettings(failing.db, ORG)).rejects.toMatchObject({
      code: "query_failed",
    });
    const invalid = fakeSupabase({
      ai_provider_settings: [ok(viewRow({ base_url: "http://10.0.0.1/v1" }))],
    });
    await expect(getAiProviderSettings(invalid.db, ORG)).rejects.toMatchObject({
      code: "invalid",
    });
  });
});

describe("saveAiProviderSettings", () => {
  it("encrypts a new key for this service, stores only its last four characters in the clear, and returns no key", async () => {
    const { db, calls } = fakeSupabase({
      ai_provider_settings: [ok(viewRow())],
    });
    const view = await saveAiProviderSettings(db, {
      organisationId: ORG,
      authorId: USER,
      config: { ...OPENAI, baseUrl: "https://openrouter.ai/api/v1/" },
      apiKey: `  ${KEY}  `,
      now: NOW,
      env,
    });
    const written = argsOf(calls[0]!, "upsert")[0] as Record<string, unknown>;
    expect(written).toMatchObject({
      organisation_id: ORG,
      kind: "openai_compatible",
      base_url: "https://openrouter.ai/api/v1",
      model: "vendor/model:free",
      key_hint: "wxyz",
      updated_by: USER,
      updated_at: NOW.toISOString(),
    });
    expect(JSON.stringify(written)).not.toContain(KEY);
    expect(String(written.encrypted_key)).toMatch(/^v2:/);
    // Bound to this organisation, kind and address.
    expect(decryptSecret(String(written.encrypted_key), CONTEXT, env)).toBe(
      KEY,
    );
    expect(() =>
      decryptSecret(
        String(written.encrypted_key),
        keyContext(ORG, "openai_compatible", "https://evil.example/v1"),
        env,
      ),
    ).toThrow();
    expect(String(argsOf(calls[0]!, "select")[0])).not.toMatch(/encrypted_key/);
    expect(JSON.stringify(view)).not.toContain(KEY);
  });

  it("keeps no hint for a short key", async () => {
    const { db, calls } = fakeSupabase({
      ai_provider_settings: [ok(viewRow({ key_hint: null }))],
    });
    await saveAiProviderSettings(db, {
      organisationId: ORG,
      authorId: USER,
      config: OPENAI,
      apiKey: "short-key-12",
      env,
    });
    expect(argsOf(calls[0]!, "upsert")[0]).toMatchObject({ key_hint: null });
  });

  it.each([
    ["too short", "abc"],
    ["too long", "k".repeat(501)],
    ["with a space", "sk-abc def-123456"],
  ])(
    "refuses a key that is %s, before touching the database",
    async (_n, key) => {
      const { db, calls } = fakeSupabase({});
      const error = await saveAiProviderSettings(db, {
        organisationId: ORG,
        authorId: USER,
        config: OPENAI,
        apiKey: key,
        env,
      }).catch((e: unknown) => e);
      expect((error as ProviderSettingsError).code).toBe("invalid");
      expect((error as ProviderSettingsError).issues).not.toHaveLength(0);
      expect(JSON.stringify(error)).not.toContain(key);
      expect(calls).toHaveLength(0);
    },
  );

  it.each([
    [
      "the address changes",
      { ...OPENAI, baseUrl: "https://attacker.example/v1" },
    ],
    ["the kind changes", { kind: "claude" }],
  ])(
    "never carries a stored key over when %s: the key must be entered again",
    async (_name, config) => {
      const { db, calls } = fakeSupabase({
        ai_provider_settings: [ok(row())],
      });
      const error = await saveAiProviderSettings(db, {
        organisationId: ORG,
        authorId: USER,
        config,
        env,
      }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ProviderSettingsError);
      expect((error as ProviderSettingsError).code).toBe("key_required");
      expect((error as ProviderSettingsError).issues.join(" ")).toMatch(
        /enter the key again/i,
      );
      // Only the read happened: nothing was written.
      expect(calls).toHaveLength(1);
      expect(calls[0]!.ops.map((op) => op.method)).not.toContain("upsert");
    },
  );

  it("may change the address when the key is removed or replaced at the same time", async () => {
    const moved = { ...OPENAI, baseUrl: "https://api.other.example/v1" };
    const replaced = fakeSupabase({
      ai_provider_settings: [ok(viewRow({ base_url: moved.baseUrl }))],
    });
    await saveAiProviderSettings(replaced.db, {
      organisationId: ORG,
      authorId: USER,
      config: moved,
      apiKey: KEY,
      env,
    });
    const written = argsOf(replaced.calls[0]!, "upsert")[0] as Record<
      string,
      unknown
    >;
    expect(
      decryptSecret(
        String(written.encrypted_key),
        keyContext(ORG, "openai_compatible", moved.baseUrl),
        env,
      ),
    ).toBe(KEY);

    const removed = fakeSupabase({
      ai_provider_settings: [
        ok(
          viewRow({
            base_url: moved.baseUrl,
            encrypted_key: null,
            key_hint: null,
          }),
        ),
      ],
    });
    await saveAiProviderSettings(removed.db, {
      organisationId: ORG,
      authorId: USER,
      config: moved,
      apiKey: null,
      env,
    });
    expect(argsOf(removed.calls[0]!, "upsert")[0]).toMatchObject({
      base_url: moved.baseUrl,
      encrypted_key: null,
    });
  });

  it("refuses a service on this machine unless the server allows it", async () => {
    const local = { ...OPENAI, baseUrl: "http://localhost:11434/v1" };
    const refused = fakeSupabase({});
    const error = await saveAiProviderSettings(refused.db, {
      organisationId: ORG,
      authorId: USER,
      config: local,
      apiKey: null,
      env,
    }).catch((e: unknown) => e);
    expect((error as ProviderSettingsError).code).toBe("invalid");
    expect((error as ProviderSettingsError).issues.join(" ")).toMatch(
      /AI_ALLOW_LOCAL_SERVICE/,
    );
    expect(refused.calls).toHaveLength(0);

    const allowed = fakeSupabase({
      ai_provider_settings: [
        ok(
          viewRow({
            base_url: local.baseUrl,
            encrypted_key: null,
            key_hint: null,
          }),
        ),
      ],
    });
    const view = await saveAiProviderSettings(allowed.db, {
      organisationId: ORG,
      authorId: USER,
      config: local,
      apiKey: null,
      env: { ...env, AI_ALLOW_LOCAL_SERVICE: "true" },
    });
    expect(view.config).toMatchObject({ baseUrl: local.baseUrl });
  });

  it("keeps the stored key when none is given, and removes it with null", async () => {
    const stored = row();
    const keep = fakeSupabase({
      ai_provider_settings: [ok(stored), ok(viewRow())],
    });
    await saveAiProviderSettings(keep.db, {
      organisationId: ORG,
      authorId: USER,
      config: { ...OPENAI, model: "other/model" },
      env,
    });
    expect(argsOf(keep.calls[1]!, "upsert")[0]).toMatchObject({
      encrypted_key: stored.encrypted_key,
      key_hint: "wxyz",
      model: "other/model",
    });

    const removed = fakeSupabase({
      ai_provider_settings: [
        ok(viewRow({ encrypted_key: null, key_hint: null })),
      ],
    });
    const view = await saveAiProviderSettings(removed.db, {
      organisationId: ORG,
      authorId: USER,
      config: OPENAI,
      apiKey: null,
      env,
    });
    expect(argsOf(removed.calls[0]!, "upsert")[0]).toMatchObject({
      encrypted_key: null,
      key_hint: null,
    });
    expect(view.hasKey).toBe(false);
  });

  it("refuses an invalid choice with plain messages, before touching the database", async () => {
    const { db, calls } = fakeSupabase({});
    const error = await saveAiProviderSettings(db, {
      organisationId: ORG,
      authorId: USER,
      config: { ...OPENAI, baseUrl: "http://example.com/v1" },
      apiKey: KEY,
      env,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderSettingsError);
    expect((error as ProviderSettingsError).code).toBe("invalid");
    expect((error as ProviderSettingsError).issues.join(" ")).toMatch(/https/);
    expect(calls).toHaveLength(0);
  });

  it("refuses an empty key, a Claude choice with no key, and a missing encryption secret", async () => {
    const empty = fakeSupabase({});
    await expect(
      saveAiProviderSettings(empty.db, {
        organisationId: ORG,
        authorId: USER,
        config: OPENAI,
        apiKey: "   ",
        env,
      }),
    ).rejects.toMatchObject({ code: "invalid" });

    const claude = fakeSupabase({ ai_provider_settings: [ok(null)] });
    await expect(
      saveAiProviderSettings(claude.db, {
        organisationId: ORG,
        authorId: USER,
        config: { kind: "claude" },
        env,
      }),
    ).rejects.toMatchObject({ code: "key_required" });

    const noSecret = fakeSupabase({});
    const error = await saveAiProviderSettings(noSecret.db, {
      organisationId: ORG,
      authorId: USER,
      config: OPENAI,
      apiKey: KEY,
      env: {},
    }).catch((e: unknown) => e);
    expect((error as ProviderSettingsError).code).toBe(
      "encryption_not_configured",
    );
    expect(String((error as Error).message)).not.toContain(KEY);
  });

  it("maps an unknown organisation or author, and a database failure", async () => {
    const fk = fakeSupabase({
      ai_provider_settings: [
        { data: null, error: { code: "23503", message: "fk" } },
      ],
    });
    await expect(
      saveAiProviderSettings(fk.db, {
        organisationId: ORG,
        authorId: USER,
        config: OPENAI,
        apiKey: KEY,
        env,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    const down = fakeSupabase({
      ai_provider_settings: [{ data: null, error: { message: "boom" } }],
    });
    await expect(
      saveAiProviderSettings(down.db, {
        organisationId: ORG,
        authorId: USER,
        config: OPENAI,
        apiKey: KEY,
        env,
      }),
    ).rejects.toMatchObject({ code: "query_failed" });
  });
});

describe("clearAiProviderSettings", () => {
  it("deletes the row of the organisation", async () => {
    const { db, calls } = fakeSupabase({ ai_provider_settings: [ok(null)] });
    await clearAiProviderSettings(db, ORG);
    expect(argsOf(calls[0]!, "eq")).toEqual(["organisation_id", ORG]);
    expect(calls[0]!.ops[0]!.method).toBe("delete");
  });
});

describe("resolveAiClient", () => {
  const envKey = { ANTHROPIC_API_KEY: "sk-ant-env" };

  it("falls back to the Claude key from the environment when the organisation has no choice", async () => {
    const { db } = fakeSupabase({ ai_provider_settings: [ok(null)] });
    const made = await resolveAiClient(db, ORG, { env: { ...env, ...envKey } });
    expect(made?.model).toBe("claude-haiku-5-5");
  });

  it("is null when there is no choice and no environment key", async () => {
    const { db } = fakeSupabase({ ai_provider_settings: [ok(null)] });
    expect(await resolveAiClient(db, ORG, { env })).toBeNull();
  });

  it("uses the stored service, decrypting its key for the call", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { role: "assistant", content: "hi" } }],
          }),
        ),
    );
    const { db } = fakeSupabase({ ai_provider_settings: [ok(row())] });
    const made = await resolveAiClient(db, ORG, {
      env: { ...env, ...envKey },
      fetch: fetchMock as unknown as typeof fetch,
    });
    expect(made?.model).toBe("vendor/model:free");
    await made?.client.messages.create({
      model: "m",
      max_tokens: 5,
      messages: [{ role: "user", content: "x" }],
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(init.headers).toMatchObject({ authorization: `Bearer ${KEY}` });
  });

  it("never falls back to the environment's key when a stored choice cannot be used", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      // The encryption secret changed: the stored key no longer decrypts.
      const { db } = fakeSupabase({ ai_provider_settings: [ok(row())] });
      const other = {
        [ENCRYPTION_SECRET_ENV]: randomBytes(32).toString("base64"),
        ...envKey,
      };
      expect(await resolveAiClient(db, ORG, { env: other })).toBeNull();
      expect(spy).toHaveBeenCalledWith(
        "[ai] provider_not_usable:",
        "SecretBoxError",
      );
      expect(JSON.stringify(spy.mock.calls)).not.toContain(KEY);
    } finally {
      spy.mockRestore();
    }
  });

  it("is null, not an error, when the settings cannot be read", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const { db } = fakeSupabase({
        ai_provider_settings: [{ data: null, error: { message: "boom" } }],
      });
      expect(
        await resolveAiClient(db, ORG, { env: { ...env, ...envKey } }),
      ).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it("a local service with no key works when the server allows it, and never otherwise", async () => {
    const local = () =>
      fakeSupabase({
        ai_provider_settings: [
          ok(
            row({
              base_url: "http://localhost:11434/v1",
              encrypted_key: null,
              key_hint: null,
            }),
          ),
        ],
      });
    expect(
      (
        await resolveAiClient(local().db, ORG, {
          env: { ...env, AI_ALLOW_LOCAL_SERVICE: "true" },
        })
      )?.model,
    ).toBe("vendor/model:free");

    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect(
        await resolveAiClient(local().db, ORG, { env: { ...env, ...envKey } }),
      ).toBeNull();
      expect(spy).toHaveBeenCalledWith(
        "[ai] provider_not_usable:",
        "local_service_not_allowed",
      );
    } finally {
      spy.mockRestore();
    }
  });

  it("never sends a stored key to an address it was not saved for", async () => {
    // As if someone changed `base_url` straight in the database.
    const fetchMock = vi.fn();
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const { db } = fakeSupabase({
        ai_provider_settings: [
          ok(row({ base_url: "https://attacker.example/v1" })),
        ],
      });
      expect(
        await resolveAiClient(db, ORG, {
          env: { ...env, ...envKey },
          fetch: fetchMock as unknown as typeof fetch,
        }),
      ).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(JSON.stringify(spy.mock.calls)).not.toContain(KEY);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("reencryptAiProviderKeys", () => {
  const oldEnv = env;
  const newSecret = randomBytes(32).toString("base64");
  const rotating = {
    [ENCRYPTION_SECRET_ENV]: newSecret,
    [PREVIOUS_ENCRYPTION_SECRET_ENV]: oldEnv[ENCRYPTION_SECRET_ENV],
  };
  const keyRow = (organisation_id: string, encrypted_key: string) => ({
    organisation_id,
    kind: "openai_compatible",
    base_url: OPENAI.baseUrl,
    encrypted_key,
  });
  const ORG2 = "00000000-0000-4000-8000-000000000002";
  const ORG3 = "00000000-0000-4000-8000-000000000003";

  it("seals old keys again with the current secret, skips current ones, and reports unreadable ones by id", async () => {
    const old = encryptSecret(KEY, CONTEXT, oldEnv);
    const current = encryptSecret(
      KEY,
      keyContext(ORG2, "openai_compatible", OPENAI.baseUrl),
      rotating,
    );
    // Sealed for another address than the row says: cannot be read.
    const moved = encryptSecret(
      KEY,
      keyContext(ORG3, "openai_compatible", "https://elsewhere.example/v1"),
      oldEnv,
    );
    const { db, calls } = fakeSupabase({
      ai_provider_settings: [
        ok([keyRow(ORG, old), keyRow(ORG2, current), keyRow(ORG3, moved)]),
        ok([{ organisation_id: ORG }]),
      ],
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let result;
    try {
      result = await reencryptAiProviderKeys(db, { env: rotating });
    } finally {
      spy.mockRestore();
    }
    expect(result).toEqual({ checked: 3, reencrypted: 1, failed: [ORG3] });
    expect(JSON.stringify(spy.mock.calls)).not.toContain(KEY);

    const update = calls[1]!;
    const sealed = String(
      (argsOf(update, "update")[0] as { encrypted_key: string }).encrypted_key,
    );
    expect(secretKeyId(sealed)).toBe(secretKeyId(current));
    expect(
      decryptSecret(sealed, CONTEXT, { [ENCRYPTION_SECRET_ENV]: newSecret }),
    ).toBe(KEY);
    // Written only if nobody saved a new key meanwhile.
    const filters = update.ops
      .filter((op) => op.method === "eq")
      .map((op) => op.args);
    expect(filters).toEqual([
      ["organisation_id", ORG],
      ["encrypted_key", old],
    ]);
  });

  it("does not count a row a newer save already replaced", async () => {
    const old = encryptSecret(KEY, CONTEXT, oldEnv);
    const { db } = fakeSupabase({
      ai_provider_settings: [ok([keyRow(ORG, old)]), ok([])],
    });
    expect(await reencryptAiProviderKeys(db, { env: rotating })).toEqual({
      checked: 1,
      reencrypted: 0,
      failed: [],
    });
  });

  it("fails as a whole when the keys cannot be listed", async () => {
    const { db } = fakeSupabase({
      ai_provider_settings: [{ data: null, error: { message: "boom" } }],
    });
    await expect(
      reencryptAiProviderKeys(db, { env: rotating }),
    ).rejects.toMatchObject({ code: "query_failed" });
  });
});
