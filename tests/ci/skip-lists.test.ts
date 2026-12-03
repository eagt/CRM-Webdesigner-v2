import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// P0.8: the stack job of `.github/workflows/ci.yml` runs integration, e2e and
// screenshots only when a pull request's files can affect them ("Decide what
// to run"). These tests read the skip lists from the workflow itself and check
// them on the kinds of pull request the task names, so an edit that loosens or
// breaks a list fails here before it costs a run (or skips a part it needs).

const workflow = readFileSync(
  join(process.cwd(), ".github", "workflows", "ci.yml"),
  "utf8",
);

/** A bash variable set in the step, with `${docs}` filled in. */
function pattern(name: string, docs = ""): RegExp {
  const line = new RegExp(`^\\s*${name}=(['"])(.*)\\1\\s*$`, "m").exec(
    workflow,
  );
  if (!line) throw new Error(`${name}= not found in ci.yml`);
  return new RegExp(line[2]!.replace("${docs}", docs));
}

const docs = pattern("docs").source;
const skip = {
  integration: pattern("skip_integration", docs),
  e2e: pattern("skip_e2e", docs),
  shots: pattern("skip_shots", docs),
};

/** What the step decides: a part runs when some file is outside its skip list. */
function plan(files: string[]) {
  const runs = (list: RegExp) => files.some((file) => !list.test(file));
  return {
    integration: runs(skip.integration),
    e2e: runs(skip.e2e),
    shots: runs(skip.shots),
  };
}

describe("the CI skip lists", () => {
  it("run nothing in the stack for a docs-only pull request", () => {
    expect(
      plan(["docs/tasks.md", "src/editor/README.md", "CLAUDE.md"]),
    ).toEqual({ integration: false, e2e: false, shots: false });
  });

  it("run only integration for a tests-only pull request", () => {
    expect(plan(["tests/crm/rls.test.ts", "docs/tasks.md"])).toEqual({
      integration: true,
      e2e: false,
      shots: false,
    });
  });

  it("run only the screenshots for a screenshots-only pull request", () => {
    expect(
      plan([
        "screenshots/sections.spec.ts",
        "screenshots/sections.spec.ts-snapshots/x-linux.png",
      ]),
    ).toEqual({ integration: false, e2e: false, shots: true });
  });

  it("skip integration but run e2e and screenshots for a src/sections pull request", () => {
    expect(
      plan(["src/sections/hero/Hero.tsx", "src/sections/hero/hero.css"]),
    ).toEqual({ integration: false, e2e: true, shots: true });
    expect(plan(["src/renderer/css.ts"])).toEqual({
      integration: false,
      e2e: true,
      shots: true,
    });
  });

  it("run everything for config, the lockfile, a workflow or the database", () => {
    for (const file of [
      "package.json",
      "pnpm-lock.yaml",
      ".github/workflows/ci.yml",
      "playwright.config.ts",
    ]) {
      expect(plan([file]), file).toEqual({
        integration: true,
        e2e: true,
        shots: true,
      });
    }
    expect(plan(["supabase/migrations/1_x.sql"])).toEqual({
      integration: true,
      e2e: true,
      shots: false,
    });
  });

  it("skip the screenshots for the scraper, which cannot change how a page looks (P7.1)", () => {
    expect(plan(["src/scrape/crawl.ts"])).toEqual({
      integration: true,
      e2e: true,
      shots: false,
    });
  });

  it("run the screenshots when src/crm changes (#39)", () => {
    expect(plan(["src/crm/portal/ProjectScreen.tsx"]).shots).toBe(true);
  });
});
