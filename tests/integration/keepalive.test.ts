import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupRlsFixture, signInAs, teardownRlsFixture } from "../helpers/rls";
import { supabaseConfig, withPg } from "../helpers/supabase";

// P1.5c: public.keepalive(). The scheduled workflow calls it with the
// publishable key, so the test makes the same request (POST /rest/v1/rpc/
// keepalive, key on the `apikey` header) and checks that nothing else can.
// A request with no key is not tested here: the local gateway lets it through
// as `anon`, and the hosted gateway's refusal is checked by hand (docs/deployment.md).

const FIVE_TABLES = [
  "organisations",
  "companies",
  "sites",
  "site_versions",
  "organisation_settings",
];

function rpc(headers: Record<string, string>) {
  const { apiUrl } = supabaseConfig();
  return fetch(`${apiUrl}/rest/v1/rpc/keepalive`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: "{}",
  });
}

describe("keepalive()", () => {
  beforeAll(setupRlsFixture);
  afterAll(teardownRlsFixture);

  it("returns the current server time to the publishable key", async () => {
    const before = Date.now();
    const res = await rpc({ apikey: supabaseConfig().publishableKey });
    expect(res.status).toBe(200);
    const value: unknown = await res.json();
    expect(typeof value).toBe("string");
    const time = new Date(value as string).getTime();
    expect(Number.isNaN(time)).toBe(false);
    // Server and test run on the same machine; allow a generous margin.
    expect(Math.abs(time - before)).toBeLessThan(60_000);
  });

  it("is refused for the secret key (service_role)", async () => {
    const res = await rpc({ apikey: supabaseConfig().secretKey });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe("42501");
  });

  it("is refused for a signed-in user (authenticated)", async () => {
    const user = await signInAs("admin");
    const { data, error } = await user.rpc("keepalive");
    expect(data).toBeNull();
    expect(error?.code).toBe("42501");
  });

  it("is executable by anon only: not PUBLIC, authenticated or service_role", async () => {
    const { rows } = await withPg((db) =>
      db.query<{ role: string; allowed: boolean }>(`
        select r as role,
               has_function_privilege(r, 'public.keepalive()', 'execute') as allowed
        from unnest(array['anon', 'authenticated', 'service_role']) as r
      `),
    );
    expect(Object.fromEntries(rows.map((r) => [r.role, r.allowed]))).toEqual({
      anon: true,
      authenticated: false,
      service_role: false,
    });

    // PUBLIC (the pseudo-role) has no entry in the function's ACL.
    const { rows: acl } = await withPg((db) =>
      db.query<{ grantee: string }>(`
        select coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') as grantee
        from pg_proc p
        cross join lateral aclexplode(
          coalesce(p.proacl, acldefault('f', p.proowner))
        ) a
        where p.oid = 'public.keepalive()'::regprocedure
          and a.privilege_type = 'EXECUTE'
        order by 1
      `),
    );
    expect(acl.map((r) => r.grantee)).not.toContain("PUBLIC");
    expect(acl.map((r) => r.grantee).sort()).toEqual(["anon", "postgres"]);
  });

  it("reads and writes nothing: it grants anon no privilege on the five tables (authenticated's are P5.3's, tested in rls-policies.test.ts)", async () => {
    const { rows } = await withPg((db) =>
      db.query<{ tbl: string; priv: string; role: string }>(
        `
        select t as tbl, p as priv, r as role
        from unnest($1::text[]) as t,
             unnest(array['select', 'insert', 'update', 'delete', 'truncate',
                          'references', 'trigger']) as p,
             unnest(array['anon']) as r
        where has_table_privilege(r, 'public.' || t, p)
        `,
        [FIVE_TABLES],
      ),
    );
    expect(rows).toEqual([]);
  });

  it("is a plain, side-effect-free function with a fixed search path", async () => {
    const { rows } = await withPg((db) =>
      db.query<{
        prosecdef: boolean;
        provolatile: string;
        proconfig: string[];
      }>(
        `select prosecdef, provolatile, proconfig
         from pg_proc where oid = 'public.keepalive()'::regprocedure`,
      ),
    );
    expect(rows[0].prosecdef).toBe(false); // security invoker
    expect(rows[0].provolatile).toBe("s"); // stable
    expect(rows[0].proconfig).toContain('search_path=""');
  });
});
