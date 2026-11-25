import { execFileSync } from "node:child_process";
import type { TestProject } from "vitest/node";

export interface SupabaseTestConfig {
  apiUrl: string;
  dbUrl: string;
  publishableKey: string;
  secretKey: string;
}

declare module "vitest" {
  export interface ProvidedContext {
    supabase: SupabaseTestConfig;
  }
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

/** Parse `KEY="value"` lines from `supabase status -o env`. */
export function parseEnvOutput(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line.trim());
    if (m) out[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  return out;
}

function readConfig(): SupabaseTestConfig {
  let stdout: string;
  try {
    stdout = execFileSync("supabase", ["status", "-o", "env"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    throw new Error(
      "Local Supabase is not running. Start it with `pnpm db:start`, then re-run.",
    );
  }
  const env = parseEnvOutput(stdout);
  const config: SupabaseTestConfig = {
    apiUrl: env.API_URL,
    dbUrl: env.DB_URL,
    publishableKey: env.PUBLISHABLE_KEY ?? env.ANON_KEY,
    secretKey: env.SECRET_KEY ?? env.SERVICE_ROLE_KEY,
  };
  for (const [name, value] of Object.entries(config)) {
    if (!value) throw new Error(`supabase status did not report ${name}`);
  }
  return config;
}

/** Refuse to reset anything that is not this machine's local stack. */
function assertLocal(config: SupabaseTestConfig): void {
  for (const url of [config.apiUrl, config.dbUrl]) {
    if (!LOCAL_HOSTS.has(new URL(url).hostname)) {
      throw new Error(`Refusing to reset a non-local database: ${url}`);
    }
  }
}

async function waitForReady(config: SupabaseTestConfig): Promise<void> {
  const checks = [
    `${config.apiUrl}/auth/v1/health`,
    `${config.apiUrl}/rest/v1/`,
  ];
  const deadline = Date.now() + 90_000;
  for (const url of checks) {
    for (;;) {
      try {
        const res = await fetch(url, {
          headers: { apikey: config.publishableKey },
        });
        if (res.ok) break;
      } catch {
        // stack still restarting
      }
      if (Date.now() > deadline)
        throw new Error(`Timed out waiting for ${url}`);
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

/**
 * Runs once per `pnpm test:integration`: resets this project's local database
 * (migrations, then supabase/seed.sql) so every run starts from a known state.
 * This wipes local dev data in this project's stack, and nothing else.
 */
export default async function setup(project: TestProject): Promise<void> {
  const config = readConfig();
  assertLocal(config);
  execFileSync("supabase", ["db", "reset", "--local"], { stdio: "inherit" });
  await waitForReady(config);
  project.provide("supabase", config);
}
