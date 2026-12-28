// Local development setup: a local admin, one company with one sample site, an email sender and the local
// AI service, so a fresh `pnpm db:reset` is usable after one command
// (`pnpm db:dev-setup`).
// Safe to run again. Refuses to run unless .env.local points at this machine.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { setUpLocalAi } from "./ai-provider.mjs";

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split("\n")
    .filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
const url = env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const key = env.SUPABASE_SECRET_KEY ?? "";
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(url)) {
  console.error(
    "Refusing: NEXT_PUBLIC_SUPABASE_URL in .env.local is not local.",
  );
  process.exit(1);
}

const EMAIL = "admin@local.test";
const PASSWORD = "1234567890";
const container = "supabase_db_webdesigner-crm";
const sql = (q) =>
  execFileSync(
    "docker",
    ["exec", container, "psql", "-U", "postgres", "-tA", "-c", q],
    { encoding: "utf8" },
  ).trim();

const headers = {
  apikey: key,
  Authorization: `Bearer ${key}`,
  "Content-Type": "application/json",
};

let userId = sql(`select id from auth.users where email='${EMAIL}'`);
if (!userId) {
  const res = await fetch(`${url}/auth/v1/admin/users`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      email: EMAIL,
      password: PASSWORD,
      email_confirm: true,
    }),
  });
  if (!res.ok) throw new Error(`creating the admin failed: ${res.status}`);
  userId = (await res.json()).id;
} else {
  // A test run can recreate this user with another password: set it again.
  const res = await fetch(`${url}/auth/v1/admin/users/${userId}`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ password: PASSWORD, email_confirm: true }),
  });
  if (!res.ok) throw new Error(`resetting the password failed: ${res.status}`);
}

const org = sql("select id from organisations order by created_at limit 1");
if (!org) throw new Error("No organisation: run `pnpm db:reset` first.");

sql(
  `insert into memberships (organisation_id, user_id, role) values ('${org}', '${userId}', 'admin') on conflict do nothing`,
);
sql(
  `insert into companies (organisation_id, name) select '${org}', 'First company' where not exists (select 1 from companies where organisation_id='${org}' and archived_at is null)`,
);
// A sample site, so a fresh reset leaves something to open and edit. Only when
// the company has no site at all, so it never adds a second one or touches a
// site you built. It is an ordinary site: edit it, publish it, delete it.
const company = sql(
  `select id from companies where organisation_id='${org}' and archived_at is null order by created_at limit 1`,
);
if (!sql(`select id from sites where company_id='${company}' limit 1`)) {
  const siteId = randomUUID();
  const spec = JSON.parse(
    readFileSync("tests/fixtures/spec/valid-small.json", "utf8"),
  );
  spec.meta = {
    ...spec.meta,
    id: siteId,
    name: "First site",
    version: 1,
    status: "draft",
    updatedBy: userId,
    updatedAt: new Date().toISOString(),
  };
  const json = JSON.stringify(spec).replaceAll("'", "''");
  sql(
    `select public.create_site('${org}', '${company}', '${siteId}', '${json}'::jsonb, '${userId}', 'Sample site')`,
  );
  console.log("Sample site created: First site.");
}
sql(
  `update organisation_settings set email_sender_address='crm@example.com', email_sender_name=coalesce(email_sender_name,'Webdesigner CRM') where organisation_id='${org}'`,
);

console.log(
  await setUpLocalAi({ env, sql, fetch, organisationId: org, userId }),
);

console.log(`Local setup done. Sign in with ${EMAIL} / ${PASSWORD}`);
