import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  clearAiProviderSettings,
  getAiProviderSettings,
  ProviderSettingsError,
  resolveAiClient,
  saveAiProviderSettings,
} from "@/crm/ai-provider-settings-repository";
import { encryptSecret, ENCRYPTION_SECRET_ENV } from "@/crm/secret-box";
import { argsOf, fakeSupabase } from "../helpers/fake-supabase";

// P3.7a: the provider settings repository with a scripted database, so the
// validation, the key handling and the fall-backs are tested without one.
// What the table itself enforces is in tests/integration/ai-provider-settings.test.ts.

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

function row(over: Record<string, unknown> = {}) {
  return {
    organisation_id: ORG,
    kind: "openai_compatible",
    base_url: OPENAI.baseUrl,
    model: OPENAI.model,
    encrypted_key: encryptSecret(KEY, ORG, env),
    key_hint: KEY.slice(-4),
    updated_by: USER,
    updated_at: NOW.toISOString(),
    ...over,
  };
}
const ok = (data: unknown) => ({ data, error: null });

describe("getAiProviderSettings", () => {
  it("returns the choice with a key hint and never the key", async () => {
    const { db } = fakeSupabase({ ai_provider_settings: [ok(row())] });
    const view = await getAiProviderSettings(db, ORG);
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
      ai_provider_settings: [ok(row({ base_url: "http://10.0.0.1/v1" }))],
    });
    await expect(getAiProviderSettings(invalid.db, ORG)).rejects.toMatchObject({
      code: "invalid",
    });
  });
});

describe("saveAiProviderSettings", () => {
  it("encrypts a new key, stores only its last four characters in the clear, and returns no key", async () => {
    const { db, calls } = fakeSupabase({
      ai_provider_settings: [ok(null), ok(row())],
    });
    const view = await saveAiProviderSettings(db, {
      organisationId: ORG,
      authorId: USER,
      config: { ...OPENAI, baseUrl: "https://openrouter.ai/api/v1/" },
      apiKey: `  ${KEY}  `,
      now: NOW,
      env,
    });
    const written = argsOf(calls[1]!, "upsert")[0] as Record<string, unknown>;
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
    expect(String(written.encrypted_key)).toMatch(/^v1:/);
    expect(JSON.stringify(view)).not.toContain(KEY);
  });

  it("keeps the stored key when none is given, and removes it with null", async () => {
    const stored = row();
    const keep = fakeSupabase({
      ai_provider_settings: [ok(stored), ok(stored)],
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
        ok(stored),
        ok(row({ encrypted_key: null, key_hint: null })),
      ],
    });
    const view = await saveAiProviderSettings(removed.db, {
      organisationId: ORG,
      authorId: USER,
      config: OPENAI,
      apiKey: null,
      env,
    });
    expect(argsOf(removed.calls[1]!, "upsert")[0]).toMatchObject({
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

    const noSecret = fakeSupabase({ ai_provider_settings: [ok(null)] });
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
        ok(null),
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
      ai_provider_settings: [
        ok(null),
        { data: null, error: { message: "boom" } },
      ],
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

  it("a local service with no key still works", async () => {
    const { db } = fakeSupabase({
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
    expect((await resolveAiClient(db, ORG, { env }))?.model).toBe(
      "vendor/model:free",
    );
  });
});
