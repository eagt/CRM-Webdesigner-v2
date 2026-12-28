import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { Client } from "pg";

/**
 * What the end-to-end tests that write sites (P3.9, P4.1, P4.11, P4.12) need
 * around the app, all on this machine:
 *
 * - `localStack()`: the address and keys of this project's local Supabase
 *   stack, from `supabase status -o env` (nothing is stored). Refuses anything
 *   that is not a loopback address.
 * - `seedTestOrganisation` / `removeTestOrganisation`: an organisation, its
 *   company, an administrator who can sign in (a real Auth account made through
 *   the Auth admin API, with a membership), and the organisation's AI settings
 *   pointing at the fake service below. The specs sign in as that person
 *   (`./sign-in.ts`); there is no test-only way past sign-in.
 *   Removal is the same test-only door as `tests/helpers/site-fixtures.ts`:
 *   `site_versions` rows cannot be deleted, so the table owner switches the
 *   immutability trigger off inside one transaction that removes only what
 *   the test created.
 * - `startFakeAi`: a service on 127.0.0.1 that speaks the OpenAI-compatible
 *   chat API and answers with the recorded fixture. The app's real AI code
 *   runs against it, and no real AI is called.
 */

import { createClient } from "@supabase/supabase-js";

/** Fixed ids and credentials of what the seeding creates. Valid v4 UUIDs. */
export const E2E_ORGANISATION_ID = "00000000-0000-4000-8000-0000000e2e01";
export const E2E_COMPANY_ID = "00000000-0000-4000-8000-0000000e2e02";
/** The administrator's `auth.users` id: the author of every version the specs write. */
export const E2E_AUTHOR_ID = "00000000-0000-4000-8000-0000000e2e03";
/** `.invalid` never resolves, so no mail could ever reach it. */
export const E2E_EMAIL = "e2e-admin@e2e.invalid";
export const E2E_PASSWORD = "e2e-local-password-1";

export interface LocalStack {
  apiUrl: string;
  dbUrl: string;
  secretKey: string;
  publishableKey: string;
}

const LOOPBACK = new Set(["127.0.0.1", "localhost"]);
const CACHE_ENV = "E2E_LOCAL_STACK";

function readStack(): LocalStack | null {
  let stdout: string;
  try {
    stdout = execFileSync("supabase", ["status", "-o", "env"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 20_000,
    });
  } catch {
    return null;
  }
  const env: Record<string, string> = {};
  for (const line of stdout.split("\n")) {
    const match = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line.trim());
    if (match) env[match[1]] = match[2].replace(/^"(.*)"$/, "$1");
  }
  const stack = {
    apiUrl: env.API_URL,
    dbUrl: env.DB_URL,
    secretKey: env.SECRET_KEY ?? env.SERVICE_ROLE_KEY,
    publishableKey: env.PUBLISHABLE_KEY ?? env.ANON_KEY,
  };
  if (
    !stack.apiUrl ||
    !stack.dbUrl ||
    !stack.secretKey ||
    !stack.publishableKey
  ) {
    return null;
  }
  for (const url of [stack.apiUrl, stack.dbUrl]) {
    // Never seed, or point a server at, anything but this machine.
    if (!LOOPBACK.has(new URL(url).hostname)) return null;
  }
  return stack;
}

/**
 * The local stack, or `null` when it is not running. Read once and passed on
 * through the environment (Playwright loads the config in every worker).
 */
export function localStack(): LocalStack | null {
  const cached = process.env[CACHE_ENV];
  if (cached !== undefined) {
    return cached === "" ? null : (JSON.parse(cached) as LocalStack);
  }
  const stack = readStack();
  process.env[CACHE_ENV] = stack ? JSON.stringify(stack) : "";
  return stack;
}

export function requireLocalStack(): LocalStack {
  const stack = localStack();
  if (!stack) {
    throw new Error(
      "Local Supabase is not running. Start it with `pnpm db:start`, then re-run.",
    );
  }
  return stack;
}

async function withPg<T>(
  stack: LocalStack,
  fn: (db: Client) => Promise<T>,
): Promise<T> {
  const db = new Client({ connectionString: stack.dbUrl });
  await db.connect();
  try {
    return await fn(db);
  } finally {
    await db.end();
  }
}

/** Removes everything the test created (and anything a crashed run left). */
/** Remove the files the test organisation uploaded (P4.4). */
async function removeTestMedia(stack: LocalStack) {
  const bucket = createClient(stack.apiUrl, stack.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).storage.from("media");
  // Folders have no id. Files lie under `company/<company id>/<unique>/`.
  async function filesUnder(folder: string): Promise<string[]> {
    const { data } = await bucket.list(folder, { limit: 1000 });
    const nested = await Promise.all(
      (data ?? []).map((entry) =>
        entry.id
          ? [`${folder}/${entry.name}`]
          : filesUnder(`${folder}/${entry.name}`),
      ),
    );
    return nested.flat();
  }
  const paths = await filesUnder(`org/${E2E_ORGANISATION_ID}`);
  if (paths.length > 0) await bucket.remove(paths);
}

export async function removeTestOrganisation(stack: LocalStack) {
  await removeTestMedia(stack);
  await withPg(stack, async (db) => {
    await db.query("begin");
    try {
      await db.query(
        "alter table public.site_versions disable trigger site_versions_immutable_row",
      );
      // Review comments (P6.2) cannot be deleted by anyone; the trigger is off
      // inside this transaction only.
      await db.query(
        "alter table public.review_comments disable trigger review_comments_resolve_only",
      );
      await db.query(
        "delete from public.review_comments where organisation_id = $1",
        [E2E_ORGANISATION_ID],
      );
      await db.query(
        "alter table public.review_comments enable trigger review_comments_resolve_only",
      );
      await db.query(
        "alter table public.review_events disable trigger review_events_immutable_row",
      );
      await db.query(
        "delete from public.review_events where organisation_id = $1",
        [E2E_ORGANISATION_ID],
      );
      await db.query(
        "alter table public.review_events enable trigger review_events_immutable_row",
      );
      await db.query(
        "alter table public.export_events disable trigger export_events_immutable_row",
      );
      await db.query(
        "delete from public.export_events where organisation_id = $1",
        [E2E_ORGANISATION_ID],
      );
      await db.query(
        "alter table public.export_events enable trigger export_events_immutable_row",
      );
      await db.query(
        "alter table public.text_edits disable trigger text_edits_decide_only",
      );
      await db.query(
        "delete from public.text_edits where organisation_id = $1",
        [E2E_ORGANISATION_ID],
      );
      await db.query(
        "alter table public.text_edits enable trigger text_edits_decide_only",
      );
      await db.query(
        "alter table public.company_notes disable trigger company_notes_immutable_row",
      );
      await db.query(
        "delete from public.company_notes where organisation_id = $1",
        [E2E_ORGANISATION_ID],
      );
      await db.query(
        "alter table public.company_notes enable trigger company_notes_immutable_row",
      );
      await db.query("delete from public.ai_usage where organisation_id = $1", [
        E2E_ORGANISATION_ID,
      ]);
      await db.query(
        "delete from public.ai_provider_settings where organisation_id = $1",
        [E2E_ORGANISATION_ID],
      );
      await db.query(
        "delete from public.organisation_settings where organisation_id = $1",
        [E2E_ORGANISATION_ID],
      );
      await db.query(
        "delete from public.site_versions where organisation_id = $1",
        [E2E_ORGANISATION_ID],
      );
      // Access rows (P5.2) hang on sites, companies and memberships.
      for (const table of [
        "section_grants",
        "capability_grants",
        "company_assignments",
      ]) {
        await db.query(
          `delete from public.${table} where organisation_id = $1`,
          [E2E_ORGANISATION_ID],
        );
      }
      await db.query("delete from public.sites where organisation_id = $1", [
        E2E_ORGANISATION_ID,
      ]);
      // Everyone who joined this organisation (the administrator, and anyone a
      // spec invited), then their accounts.
      const people = await db.query<{ user_id: string }>(
        "select user_id from public.memberships where organisation_id = $1",
        [E2E_ORGANISATION_ID],
      );
      await db.query(
        "delete from public.memberships where organisation_id = $1",
        [E2E_ORGANISATION_ID],
      );
      // The seeded company, and any a spec made (P5.9).
      await db.query(
        "delete from public.companies where id = $1 or organisation_id = $2",
        [E2E_COMPANY_ID, E2E_ORGANISATION_ID],
      );
      await db.query("delete from public.organisations where id = $1", [
        E2E_ORGANISATION_ID,
      ]);
      const ids = [...people.rows.map((row) => row.user_id), E2E_AUTHOR_ID];
      await db.query("delete from auth.users where id = any($1::uuid[])", [
        ids,
      ]);
      await db.query(
        "alter table public.site_versions enable trigger site_versions_immutable_row",
      );
      await db.query("commit");
    } catch (error) {
      await db.query("rollback");
      throw error;
    }
  });
}

/**
 * A clean organisation and company, an administrator who can sign in, and AI
 * settings that use the fake service.
 */
export async function seedTestOrganisation(
  stack: LocalStack,
  ai: { baseUrl: string; model: string },
) {
  await removeTestOrganisation(stack);
  // A real account, made the way the app makes one (the Auth admin API), with
  // a fixed id so the specs can say who the author of a version is.
  const { error } = await createClient(stack.apiUrl, stack.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).auth.admin.createUser({
    // `id` is accepted by the Auth server but missing from the typings.
    ...({ id: E2E_AUTHOR_ID } as object),
    email: E2E_EMAIL,
    password: E2E_PASSWORD,
    email_confirm: true,
  });
  if (error)
    throw new Error(`Could not create the test account: ${error.message}`);
  await withPg(stack, async (db) => {
    await db.query(
      "insert into public.organisations (id, name) values ($1, 'E2E organisation')",
      [E2E_ORGANISATION_ID],
    );
    await db.query(
      "insert into public.companies (id, organisation_id, name) values ($1, $2, 'E2E company')",
      [E2E_COMPANY_ID, E2E_ORGANISATION_ID],
    );
    await db.query(
      "insert into public.memberships (organisation_id, user_id, role) values ($1, $2, 'admin')",
      [E2E_ORGANISATION_ID, E2E_AUTHOR_ID],
    );
    // A service on this machine needs no key (so no encryption secret).
    await db.query(
      `insert into public.ai_provider_settings
         (organisation_id, kind, base_url, model, updated_by)
       values ($1, 'openai_compatible', $2, $3, $4)`,
      [E2E_ORGANISATION_ID, ai.baseUrl, ai.model, E2E_AUTHOR_ID],
    );
  });
}

/** What the test reads back from the database. */
export interface StoredVersion {
  version: number;
  changeSummary: string | null;
  authorId: string;
  spec: Record<string, unknown>;
}

export async function readSites(
  stack: LocalStack,
): Promise<{ siteId: string; versions: StoredVersion[] }[]> {
  return withPg(stack, async (db) => {
    const sites = await db.query<{ id: string }>(
      "select id from public.sites where organisation_id = $1 order by created_at",
      [E2E_ORGANISATION_ID],
    );
    const result = [];
    for (const { id } of sites.rows) {
      const versions = await db.query<{
        version: number;
        change_summary: string | null;
        author_id: string;
        spec: Record<string, unknown>;
      }>(
        "select version, change_summary, author_id, spec from public.site_versions where site_id = $1 order by version",
        [id],
      );
      result.push({
        siteId: id,
        versions: versions.rows.map((row) => ({
          version: row.version,
          changeSummary: row.change_summary,
          authorId: row.author_id,
          spec: row.spec,
        })),
      });
    }
    return result;
  });
}

export async function readUsage(stack: LocalStack) {
  return withPg(stack, async (db) => {
    const { rows } = await db.query<{
      kind: string;
      calls: number;
      input_tokens: number;
      output_tokens: number;
    }>(
      "select kind, calls, input_tokens, output_tokens from public.ai_usage where organisation_id = $1",
      [E2E_ORGANISATION_ID],
    );
    return rows;
  });
}

export interface FakeAi {
  /** The address to store as the service (`…/v1`). */
  baseUrl: string;
  /** The request bodies received, in order. */
  requests: Record<string, unknown>[];
  /** Answer with another recorded fixture from now on (P8.7b: a second site). */
  use(fixture: string): void;
  close(): Promise<void>;
}

/** The recorded tool call and usage of `tests/fixtures/claude/<fixture>.json`. */
function recordedAnswer(fixture: string) {
  const recorded = JSON.parse(
    readFileSync(
      join(process.cwd(), "tests/fixtures/claude", `${fixture}.json`),
      "utf8",
    ),
  ) as {
    response: {
      toolUses: { name: string; input: unknown }[];
      usage?: { input_tokens: number; output_tokens: number };
    };
  };
  const [tool] = recorded.response.toolUses;
  const usage = recorded.response.usage ?? {
    input_tokens: 0,
    output_tokens: 0,
  };
  return { tool: tool!, usage };
}

/**
 * An OpenAI-compatible service on 127.0.0.1 that answers a forced tool call
 * with the recorded fixture's input (`tests/fixtures/claude/<fixture>.json`).
 * Any call it cannot answer (another tool, another path) is a 500, so an
 * unexpected extra call shows up as a failed site, never a silent success.
 */
export async function startFakeAi(fixture: string): Promise<FakeAi> {
  let answer = recordedAnswer(fixture);
  const requests: Record<string, unknown>[] = [];

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<
          string,
          unknown
        >;
      } catch {
        // answered below
      }
      requests.push(body);
      const { tool, usage } = answer;
      const forced = (
        body.tool_choice as { function?: { name?: string } } | undefined
      )?.function?.name;
      if (
        req.method !== "POST" ||
        req.url !== "/v1/chat/completions" ||
        forced !== tool.name
      ) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { message: "unexpected request" } }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          id: "chatcmpl-e2e",
          model: body.model,
          choices: [
            {
              index: 0,
              finish_reason: "tool_calls",
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "call_e2e_1",
                    type: "function",
                    function: {
                      name: tool.name,
                      arguments: JSON.stringify(tool.input),
                    },
                  },
                ],
              },
            },
          ],
          usage: {
            prompt_tokens: usage.input_tokens,
            completion_tokens: usage.output_tokens,
          },
        }),
      );
    });
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    requests,
    use: (next) => {
      answer = recordedAnswer(next);
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
