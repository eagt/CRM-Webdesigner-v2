import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// X.30: the domain concept "project" is now "company". This test fails on a
// leftover use of the old word. Only the uses below are allowed: they are other
// things that are called a project (a Vercel project, a Supabase project, the
// brief document) or the old migrations, which stay as they were applied.

const ROOT = join(__dirname, "..", "..");
const SCAN = ["src", "tests", "e2e", "screenshots", "tools", "supabase"];
const SKIP_DIRS = new Set(["node_modules", ".next", "snapshots", ".temp"]);
const EXTENSIONS = /\.(ts|tsx|css|sql|mjs|json|md|toml)$/;

/** A line that matches one of these may keep the word. */
const ALLOWED: RegExp[] = [
  /\b(?:Vercel|Supabase|hosted|Playwright|Vitest)(?:'s)?(?: \w+)? projects?\b/i,
  /\.vercel\/project|vercel-project|Vercel's project file/i,
  /<project>\.supabase\.co|\bproject reference\b|\bproject team\b/,
  /this project's (?:own ports|local Supabase)/,
  /form-and-project-settings/,
  /project-brief/,
  /Project Authors|is the project bar|Tell us about the project/,
  /\bproject root\b|project of our Vercel team|project-name prefix/,
  /Gravity_Projects|tonys-projects/,
];

/** Files that may name the old word as a whole. */
const SKIP_FILES = [
  /^tests\/lint\/no-project-word\.test\.ts$/,
  /^tests\/integration\/company-rename\.test\.ts$/,
  /^tests\/setup\/integration-global\.ts$/, // Vitest's TestProject
  /^tests\/tools\/deploy\.test\.ts$/, // a Supabase project id
  /^tests\/fixtures\/spec\//, // sample site copy (a design studio's projects)
  /^src\/app\/\(site\)\/dev\/site\/variants\.ts$/, // sample site copy
  /^tools\/deploy\//, // a Supabase project id
  /^src\/crm\/domains\/adapters\.ts$/, // the Vercel API's own project (URL paths, VERCEL_PROJECT_ID)
  /^tests\/crm\/domains\/adapters\.test\.ts$/, // the same, as a fake Vercel API
  /^supabase\/seed\.sql$/, // "the hosted\n-- project"
  /^supabase\/migrations/,
  /^supabase\/config\.toml$/,
];

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (EXTENSIONS.test(entry)) yield full;
  }
}

describe("the word project", () => {
  it("is not used for a company in any file or file name", () => {
    const hits: string[] = [];
    for (const top of SCAN) {
      for (const file of walk(join(ROOT, top))) {
        const rel = relative(ROOT, file);
        if (SKIP_FILES.some((re) => re.test(rel))) continue;
        if (/project/i.test(rel)) hits.push(`${rel}: file name`);
        readFileSync(file, "utf8")
          .split("\n")
          .forEach((line, i) => {
            if (!/project/i.test(line)) return;
            if (ALLOWED.some((re) => re.test(line))) return;
            hits.push(`${rel}:${i + 1}: ${line.trim().slice(0, 100)}`);
          });
      }
    }
    expect(hits.slice(0, 40)).toEqual([]);
    expect(hits).toHaveLength(0);
  });
});
