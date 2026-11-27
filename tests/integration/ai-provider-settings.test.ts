import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  clearAiProviderSettings,
  getAiProviderSettings,
  resolveAiClient,
  saveAiProviderSettings,
} from "@/crm/ai-provider-settings-repository";
import { ENCRYPTION_SECRET_ENV } from "@/crm/secret-box";
import { SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb, withPg } from "../helpers/supabase";
import { failure, inRolledBackTx } from "../helpers/transaction";

// P3.7a: the provider settings table (constraints, grants), and the repository
// on top of it against the real local database. Rows are committed (the
// repository goes over HTTP) and removed by `SiteFixtures`.

const fixtures = new SiteFixtures();
const db = serviceDb();
const env = { [ENCRYPTION_SECRET_ENV]: randomBytes(32).toString("base64") };
const KEY = "sk-or-v1-integration-0123wxyz";
const OPENAI = {
  kind: "openai_compatible",
  baseUrl: "https://openrouter.ai/api/v1",
  model: "vendor/model:free",
} as const;

let author: string;
let orgA: string;
let orgB: string;

beforeAll(async () => {
  author = await fixtures.author();
  orgA = await fixtures.organisation();
  orgB = await fixtures.organisation();
});
afterAll(() => fixtures.cleanup());

const stored = async (organisationId: string) =>
  (
    await withPg((pg) =>
      pg.query(
        "select * from public.ai_provider_settings where organisation_id = $1",
        [organisationId],
      ),
    )
  ).rows[0];

describe("grants", () => {
  const privilege = async (role: string, what: string) =>
    (
      await withPg((pg) =>
        pg.query<{ ok: boolean }>(
          `select has_table_privilege($1, 'public.ai_provider_settings', $2) as ok`,
          [role, what],
        ),
      )
    ).rows[0]?.ok;

  it("anon and authenticated can do nothing", async () => {
    for (const role of ["anon", "authenticated"]) {
      for (const what of ["select", "insert", "update", "delete"]) {
        expect(await privilege(role, what), `${role} ${what}`).toBe(false);
      }
    }
  });

  it("service_role can read, write and delete, but not truncate", async () => {
    for (const what of ["select", "insert", "update", "delete"]) {
      expect(await privilege("service_role", what), what).toBe(true);
    }
    expect(await privilege("service_role", "truncate")).toBe(false);
  });

  it("RLS is on and there are no policies", async () => {
    const { rows } = await withPg((pg) =>
      pg.query<{ rls: boolean; policies: string }>(
        `select c.relrowsecurity as rls,
                (select count(*) from pg_policies p where p.tablename = 'ai_provider_settings') as policies
         from pg_class c where c.oid = 'public.ai_provider_settings'::regclass`,
      ),
    );
    expect(rows[0]?.rls).toBe(true);
    expect(Number(rows[0]?.policies)).toBe(0);
  });
});

describe("constraints", () => {
  const insert = (
    org: string,
    over: Record<string, unknown> = {},
  ): [string, unknown[]] => {
    const v = {
      kind: "openai_compatible",
      base_url: "https://a.test/v1",
      model: "m",
      encrypted_key: null,
      key_hint: null,
      ...over,
    };
    return [
      `insert into public.ai_provider_settings
         (organisation_id, kind, base_url, model, encrypted_key, key_hint, updated_by)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [org, v.kind, v.base_url, v.model, v.encrypted_key, v.key_hint, author],
    ];
  };

  it("accepts a service with no key, and Claude with a key", async () => {
    await inRolledBackTx(async (pg) => {
      await pg.query(...insert(orgA));
      await pg.query("delete from public.ai_provider_settings");
      await pg.query(
        ...insert(orgA, {
          kind: "claude",
          base_url: null,
          model: null,
          encrypted_key: "v1:aa:bb:cc",
          key_hint: "wxyz",
        }),
      );
    });
  });

  it.each([
    ["an unknown kind", { kind: "other" }],
    ["a service with no address", { base_url: null }],
    [
      "Claude with an address",
      {
        kind: "claude",
        base_url: "https://a.test",
        encrypted_key: "v1:a:b:c",
        key_hint: "abcd",
      },
    ],
    ["a service with no model", { model: null }],
    ["a model with a space", { model: "a b" }],
    ["a model that is too long", { model: "m".repeat(201) }],
    [
      "an address that is too long",
      { base_url: `https://a.test/${"a".repeat(300)}` },
    ],
    [
      "a key that is not in the stored form",
      { encrypted_key: "sk-plain-text", key_hint: "text" },
    ],
    ["a key with no hint", { encrypted_key: "v1:a:b:c", key_hint: null }],
    ["a hint with no key", { key_hint: "abcd" }],
    [
      "a hint that is too long",
      { encrypted_key: "v1:a:b:c", key_hint: "abcde" },
    ],
    ["Claude without a key", { kind: "claude", base_url: null, model: null }],
  ])("rejects %s", async (_name, over) => {
    await inRolledBackTx(async (pg) => {
      expect((await failure(pg, ...insert(orgA, over))).code).toBe("23514");
    });
  });

  it("allows one row per organisation and refuses an unknown organisation", async () => {
    await inRolledBackTx(async (pg) => {
      await pg.query(...insert(orgA));
      expect((await failure(pg, ...insert(orgA))).code).toBe("23505");
      expect(
        (await failure(pg, ...insert("00000000-0000-4000-8000-00000000dead")))
          .code,
      ).toBe("23503");
    });
  });
});

describe("the repository over the table", () => {
  it("saves an encrypted key, reads it back without the key, and resolves a working client", async () => {
    const view = await saveAiProviderSettings(db, {
      organisationId: orgA,
      authorId: author,
      config: OPENAI,
      apiKey: KEY,
      env,
    });
    expect(view).toMatchObject({
      config: OPENAI,
      hasKey: true,
      keyHint: "wxyz",
    });

    const row = await stored(orgA);
    expect(row.encrypted_key).toMatch(/^v1:/);
    expect(JSON.stringify(row)).not.toContain(KEY);

    expect(await getAiProviderSettings(db, orgA)).toMatchObject({
      config: OPENAI,
      keyHint: "wxyz",
    });

    let seen: { url: string; authorization: string | undefined } | undefined;
    const fetchStub = (async (url: string, init: RequestInit) => {
      seen = {
        url,
        authorization: (init.headers as Record<string, string>).authorization,
      };
      return new Response(
        JSON.stringify({
          choices: [{ message: { role: "assistant", content: "hi" } }],
          usage: { prompt_tokens: 3, completion_tokens: 4 },
        }),
      );
    }) as unknown as typeof fetch;
    const made = await resolveAiClient(db, orgA, { env, fetch: fetchStub });
    expect(made?.model).toBe("vendor/model:free");
    const reply = await made!.client.messages.create({
      model: made!.model,
      max_tokens: 5,
      messages: [{ role: "user", content: "x" }],
    });
    expect(reply.usage).toEqual({ input_tokens: 3, output_tokens: 4 });
    expect(seen).toEqual({
      url: "https://openrouter.ai/api/v1/chat/completions",
      authorization: `Bearer ${KEY}`,
    });
  });

  it("keeps the key when only the model changes, replaces it, and removes it", async () => {
    const before = (await stored(orgA)).encrypted_key;
    await saveAiProviderSettings(db, {
      organisationId: orgA,
      authorId: author,
      config: { ...OPENAI, model: "vendor/other" },
      env,
    });
    expect((await stored(orgA)).encrypted_key).toBe(before);
    expect((await stored(orgA)).model).toBe("vendor/other");

    await saveAiProviderSettings(db, {
      organisationId: orgA,
      authorId: author,
      config: OPENAI,
      apiKey: "sk-replacement-9999",
      env,
    });
    const replaced = await stored(orgA);
    expect(replaced.encrypted_key).not.toBe(before);
    expect(replaced.key_hint).toBe("9999");

    await saveAiProviderSettings(db, {
      organisationId: orgA,
      authorId: author,
      config: OPENAI,
      apiKey: null,
      env,
    });
    expect(await stored(orgA)).toMatchObject({
      encrypted_key: null,
      key_hint: null,
    });
  });

  it("a ciphertext copied to another organisation does not decrypt there", async () => {
    await saveAiProviderSettings(db, {
      organisationId: orgA,
      authorId: author,
      config: OPENAI,
      apiKey: KEY,
      env,
    });
    const copied = (await stored(orgA)).encrypted_key as string;
    await withPg((pg) =>
      pg.query(
        `insert into public.ai_provider_settings
           (organisation_id, kind, base_url, model, encrypted_key, key_hint, updated_by)
         values ($1, 'openai_compatible', 'https://a.test/v1', 'm', $2, 'wxyz', $3)`,
        [orgB, copied, author],
      ),
    );
    const prev = console.error;
    console.error = () => undefined;
    try {
      expect(await resolveAiClient(db, orgB, { env })).toBeNull();
    } finally {
      console.error = prev;
    }
  });

  it("clearing removes the row and the ciphertext, and falls back to the environment's key", async () => {
    await clearAiProviderSettings(db, orgA);
    expect(await stored(orgA)).toBeUndefined();
    expect(await getAiProviderSettings(db, orgA)).toBeNull();
    expect(await resolveAiClient(db, orgA, { env })).toBeNull();
    const fallback = await resolveAiClient(db, orgA, {
      env: { ...env, ANTHROPIC_API_KEY: "sk-ant-env" },
    });
    expect(fallback?.model).toBe("claude-haiku-5-5");
  });

  it("an unknown organisation is reported, not written", async () => {
    await expect(
      saveAiProviderSettings(db, {
        organisationId: "00000000-0000-4000-8000-00000000dead",
        authorId: author,
        config: OPENAI,
        apiKey: KEY,
        env,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
