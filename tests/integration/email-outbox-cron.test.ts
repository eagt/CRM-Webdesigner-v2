import { describe, expect, it } from "vitest";
import { withPg } from "../helpers/supabase";

// X.26: the outbox timer is a pg_cron job in the database, which calls
// POST /api/email/drain through pg_net with the address and the secret read
// from Vault. pg_net sends a request only after its transaction commits, so
// every call here runs in a transaction that is rolled back: nothing leaves.

type Secrets = { url?: string; secret?: string };

async function callWith(secrets: Secrets) {
  return withPg(async (db) => {
    await db.query("begin");
    try {
      if (secrets.url !== undefined)
        await db.query("select vault.create_secret($1, 'outbox_drain_url')", [
          secrets.url,
        ]);
      if (secrets.secret !== undefined)
        await db.query(
          "select vault.create_secret($1, 'outbox_drain_secret')",
          [secrets.secret],
        );
      const { rows } = await db.query<{ id: string | null }>(
        "select private.drain_email_outbox() as id",
      );
      const id = rows[0]!.id;
      if (id === null) return null;
      const queued = await db.query<{
        method: string;
        url: string;
        headers: Record<string, string>;
        timeout_milliseconds: number;
      }>(
        `select method, url, headers, timeout_milliseconds
         from net.http_request_queue where id = $1`,
        [id],
      );
      return queued.rows[0];
    } finally {
      await db.query("rollback");
    }
  });
}

describe("the email outbox cron job", () => {
  it("is scheduled every 15 minutes and active", async () => {
    const { rows } = await withPg((db) =>
      db.query(
        `select schedule, command, active from cron.job
         where jobname = 'email-outbox-drain'`,
      ),
    );
    expect(rows).toEqual([
      {
        schedule: "7,22,37,52 * * * *",
        command: "select private.drain_email_outbox()",
        active: true,
      },
    ]);
  });

  it("queues a POST to the drain route with the secret as a bearer token", async () => {
    const request = await callWith({
      url: "https://app.example.invalid",
      secret: "test-drain-secret",
    });
    expect(request).toMatchObject({
      method: "POST",
      url: "https://app.example.invalid/api/email/drain",
      headers: { Authorization: "Bearer test-drain-secret" },
      timeout_milliseconds: 55_000,
    });
  });

  it("accepts an app address with a trailing slash", async () => {
    const request = await callWith({
      url: "https://app.example.invalid/",
      secret: "test-drain-secret",
    });
    expect(request?.url).toBe("https://app.example.invalid/api/email/drain");
  });

  it.each<[string, Secrets]>([
    ["no secrets", {}],
    ["no address", { secret: "test-drain-secret" }],
    ["no secret", { url: "https://app.example.invalid" }],
    ["an empty secret", { url: "https://app.example.invalid", secret: "" }],
    [
      "a plain http address",
      { url: "http://app.example.invalid", secret: "x" },
    ],
  ])("does nothing with %s", async (_name, secrets) => {
    expect(await callWith(secrets)).toBeNull();
  });

  it("cannot be run by any API role", async () => {
    const { rows } = await withPg((db) =>
      db.query<{ role: string; allowed: boolean }>(`
        select r as role,
               has_schema_privilege(r, 'private', 'usage')
               and has_function_privilege(r, 'private.drain_email_outbox()', 'execute') as allowed
        from unnest(array['anon', 'authenticated', 'service_role']) as r
      `),
    );
    expect(Object.fromEntries(rows.map((r) => [r.role, r.allowed]))).toEqual({
      anon: false,
      authenticated: false,
      service_role: false,
    });
  });
});
