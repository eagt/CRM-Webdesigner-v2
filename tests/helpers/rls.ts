import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { serviceClient, supabaseConfig, withPg } from "./supabase";

/**
 * RLS test helpers: real sign-ins (Supabase Auth) as each role, plus a user of
 * a second organisation, so policies are exercised exactly as the app will hit
 * them (PostgREST with a user JWT).
 *
 * Until the real tables exist (P0.4, P1.5, P5.2) these run against the
 * test-only schema in tests/db/rls-fixture.sql. To switch to the real tables,
 * change only `seedMembership` below and the table names used in the tests.
 * See docs/testing.md.
 */

export type Role = "admin" | "team" | "client";
export type OrgKey = "A" | "B";
export type PersonaKey = "admin" | "team" | "client" | "outsider";

export interface Persona {
  key: PersonaKey;
  email: string;
  password: string;
  org: OrgKey;
  role: Role;
}

export const ORG_IDS: Record<OrgKey, string> = {
  A: "00000000-0000-4000-8000-00000000000a",
  B: "00000000-0000-4000-8000-00000000000b",
};

/** Three roles in organisation A, and one admin of a second organisation B. */
export const PERSONAS: Record<PersonaKey, Persona> = {
  admin: persona("admin", "A", "admin"),
  team: persona("team", "A", "team"),
  client: persona("client", "A", "client"),
  outsider: persona("outsider", "B", "admin"),
};

function persona(key: PersonaKey, org: OrgKey, role: Role): Persona {
  return {
    key,
    email: `rls-${key}@example.test`,
    password: "test-password-123",
    org,
    role,
  };
}

const sql = (file: string) =>
  readFileSync(join(process.cwd(), "tests/db", file), "utf8");

const userIds = new Map<PersonaKey, string>();

export function userId(key: PersonaKey): string {
  const id = userIds.get(key);
  if (!id) throw new Error("RLS fixture not set up: call setupRlsFixture()");
  return id;
}

async function waitForFixtureTable(admin: SupabaseClient): Promise<void> {
  const deadline = Date.now() + 30_000;
  for (;;) {
    const { error } = await admin
      .from("rls_fixture_items")
      .select("id")
      .limit(1);
    if (!error) return;
    if (Date.now() > deadline) {
      throw new Error(
        `PostgREST never saw the fixture schema: ${error.message}`,
      );
    }
    await new Promise((r) => setTimeout(r, 250)); // schema cache reloading
  }
}

/**
 * The one place that decides who belongs to which organisation with which
 * role. Replace the body with inserts into the real `organisations` and
 * `memberships` tables once they exist.
 */
async function seedMembership(
  admin: SupabaseClient,
  members: { persona: Persona; id: string }[],
): Promise<void> {
  const orgs = (Object.keys(ORG_IDS) as OrgKey[]).map((k) => ({
    id: ORG_IDS[k],
    name: `Fixture organisation ${k}`,
  }));
  const { error: orgError } = await admin.from("rls_fixture_orgs").insert(orgs);
  if (orgError) throw orgError;
  const { error } = await admin.from("rls_fixture_memberships").insert(
    members.map(({ persona: p, id }) => ({
      organisation_id: ORG_IDS[p.org],
      user_id: id,
      role: p.role,
    })),
  );
  if (error) throw error;
}

/** Create the fixture schema, the four users, memberships and one item per organisation. */
export async function setupRlsFixture(): Promise<void> {
  await teardownRlsFixture(); // idempotent: clears leftovers from a crashed run
  await withPg((db) => db.query(sql("rls-fixture.sql")));
  const admin = serviceClient();
  await waitForFixtureTable(admin);

  const members: { persona: Persona; id: string }[] = [];
  for (const p of Object.values(PERSONAS)) {
    const { data, error } = await admin.auth.admin.createUser({
      email: p.email,
      password: p.password,
      email_confirm: true,
    });
    if (error) throw error;
    userIds.set(p.key, data.user.id);
    members.push({ persona: p, id: data.user.id });
  }
  await seedMembership(admin, members);

  const { error } = await admin.from("rls_fixture_items").insert([
    { organisation_id: ORG_IDS.A, title: "Org A item" },
    { organisation_id: ORG_IDS.B, title: "Org B item" },
  ]);
  if (error) throw error;
}

/** Drop the fixture schema and delete the test users, leaving the database clean. */
export async function teardownRlsFixture(): Promise<void> {
  await withPg((db) => db.query(sql("rls-fixture-drop.sql")));
  const admin = serviceClient();
  const emails = new Set(Object.values(PERSONAS).map((p) => p.email));
  const { data } = await admin.auth.admin.listUsers({ perPage: 200 });
  for (const user of data?.users ?? []) {
    if (user.email && emails.has(user.email)) {
      await admin.auth.admin.deleteUser(user.id);
    }
  }
  userIds.clear();
}

/** A client signed in as the given persona. Queries run under that user's RLS. */
export async function signInAs(key: PersonaKey): Promise<SupabaseClient> {
  const { apiUrl, publishableKey } = supabaseConfig();
  const client = createClient(apiUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { email, password } = PERSONAS[key];
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Sign-in as ${key} failed: ${error.message}`);
  return client;
}
