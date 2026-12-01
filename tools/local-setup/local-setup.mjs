// Local development setup: a local admin, one project and an email sender, so a
// fresh `pnpm db:reset` can be made usable with one command (`pnpm db:dev-setup`).
// Safe to run again. Refuses to run unless .env.local points at this machine.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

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
const PASSWORD = "local-admin-pass-1";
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
}

const org = sql("select id from organisations order by created_at limit 1");
if (!org) throw new Error("No organisation: run `pnpm db:reset` first.");

sql(
  `insert into memberships (organisation_id, user_id, role) values ('${org}', '${userId}', 'admin') on conflict do nothing`,
);
sql(
  `insert into projects (organisation_id, name) select '${org}', 'First project' where not exists (select 1 from projects where organisation_id='${org}' and archived_at is null)`,
);
sql(
  `update organisation_settings set email_sender_address='crm@example.com', email_sender_name=coalesce(email_sender_name,'Webdesigner CRM') where organisation_id='${org}'`,
);

console.log(`Local setup done. Sign in with ${EMAIL} / ${PASSWORD}`);
