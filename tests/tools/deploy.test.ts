import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, matchesGlob } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkEnv,
  checkRecordProblem,
  deployDecision,
  filesChangedSinceLive,
  lastLiveCommit,
  makeCheckRecord,
  recordSaveProblem,
  isolateConfig,
  mainProblem,
  nodeProblem,
  parseArgs,
  SCREENSHOT_WORKERS,
  stackProblem,
} from "../../tools/deploy/lib.mjs";

// X.27: `pnpm run deploy` is the only gate before production. These cover its
// decisions; the steps themselves are exercised by `pnpm run deploy -- --check`.

const config = readFileSync(
  join(process.cwd(), "supabase/config.toml"),
  "utf8",
);

describe("parseArgs", () => {
  const plain = { checkOnly: false, redeploy: false, full: false };

  it("deploys with no option and only checks with --check", () => {
    expect(parseArgs([])).toEqual(plain);
    expect(parseArgs(["--check"])).toEqual({ ...plain, checkOnly: true });
    // pnpm passes the separator of `pnpm run deploy -- --check` on to the script.
    expect(parseArgs(["--", "--check"])).toEqual({ ...plain, checkOnly: true });
  });

  it("accepts --redeploy and --full (X.37)", () => {
    expect(parseArgs(["--redeploy"])).toEqual({ ...plain, redeploy: true });
    expect(parseArgs(["--full"])).toEqual({ ...plain, full: true });
    expect(parseArgs(["--", "--redeploy", "--full"])).toEqual({
      ...plain,
      redeploy: true,
      full: true,
    });
    expect(parseArgs(["--check", "--full"])).toEqual({
      ...plain,
      checkOnly: true,
      full: true,
    });
  });

  it("refuses --check with --redeploy: one deploys, the other never does", () => {
    expect(() => parseArgs(["--check", "--redeploy"])).toThrow(/--check/);
  });

  it.each([
    [["--chek"]],
    [["--check", "--prod"]],
    [["--skip-tests"]],
    [["--redeploy", "--force"]],
    [["--ful"]],
    [["--redeploy=1"]],
    [["check"]],
  ])("refuses %j, so a typo never deploys", (args) => {
    expect(() => parseArgs(args)).toThrow(/Unknown option/);
  });
});

describe("mainProblem", () => {
  const good = {
    branch: "main",
    status: "",
    head: "abc",
    originMain: "abc",
    sha: "abc",
  };

  it("accepts a clean main that equals origin/main", () => {
    expect(mainProblem(good)).toBeNull();
  });

  it.each([
    ["another branch", { branch: "feature" }, /main/],
    ["a detached HEAD", { branch: "" }, /main/],
    ["an edited file", { status: " M src/a.ts" }, /uncommitted or untracked/],
    ["an untracked file", { status: "?? new.ts" }, /uncommitted or untracked/],
    ["unpushed commits", { originMain: "old" }, /not the same commit/],
    ["a moved HEAD", { head: "new", originMain: "new" }, /not the same commit/],
  ])("refuses %s", (_name, change, message) => {
    expect(mainProblem({ ...good, ...change })).toMatch(message);
  });
});

describe("nodeProblem", () => {
  it("accepts the major in .nvmrc and refuses any other", () => {
    expect(nodeProblem("v26.0.0", "26\n")).toBeNull();
    expect(nodeProblem("v24.9.0", "26\n")).toMatch(/Node 26/);
    expect(nodeProblem("v260.0.0", "26\n")).toMatch(/Node 26/);
  });
});

describe("isolateConfig", () => {
  const isolated = isolateConfig(config, "webdesigner-crm-deploy-ab12cd34");

  it("gives the copy its own project id", () => {
    expect(isolated).toMatch(
      /^project_id = "webdesigner-crm-deploy-ab12cd34"$/m,
    );
    expect(isolated).not.toMatch(/^project_id = "webdesigner-crm"$/m);
  });

  it("moves every port out of the dev stack's range", () => {
    expect(isolated).not.toMatch(/^\w*port = 5462\d/m);
    expect(isolated).toMatch(/^port = 55821$/m);
    expect(isolated).toMatch(/^port = 55822$/m);
    expect(isolated).toMatch(/^shadow_port = 55820$/m);
    expect(isolated).toMatch(/^inspector_port = 55828$/m);
  });

  it("refuses a config it does not recognise", () => {
    expect(() => isolateConfig('project_id = "other"', "x")).toThrow(/isolate/);
    expect(() =>
      isolateConfig(config.replace("port = 54622", "port = 6000"), "x"),
    ).toThrow(/isolate/);
  });
});

describe("stackProblem", () => {
  const status = (api: string, db: string) =>
    `API_URL="${api}"\nDB_URL="${db}"\nSECRET_KEY="not-shown"\n`;

  it("accepts the throwaway stack", () => {
    expect(
      stackProblem(
        status(
          "http://127.0.0.1:55821",
          "postgresql://postgres:postgres@127.0.0.1:55822/postgres",
        ),
      ),
    ).toBeNull();
  });

  it.each([
    [
      "the dev stack",
      status(
        "http://127.0.0.1:54621",
        "postgresql://postgres:postgres@127.0.0.1:54622/postgres",
      ),
    ],
    [
      "a dev database behind a throwaway API",
      status(
        "http://127.0.0.1:55821",
        "postgresql://postgres:postgres@127.0.0.1:54622/postgres",
      ),
    ],
    [
      "a hosted project",
      status(
        "https://ref.supabase.co",
        "postgresql://postgres:x@db.ref.supabase.co:55822/postgres",
      ),
    ],
    ["no answer", ""],
  ])("refuses %s", (_name, output) => {
    expect(stackProblem(output)).toMatch(/throwaway/);
  });
});

describe("checkEnv", () => {
  it("passes on only what the tools need, never keys or app settings", () => {
    expect(
      checkEnv({
        PATH: "/bin",
        HOME: "/home/x",
        TMPDIR: "/tmp/x",
        SUPABASE_SECRET_KEY: "s",
        ANTHROPIC_API_KEY: "s",
        NEXT_PUBLIC_SUPABASE_URL: "https://hosted",
        DATABASE_URL: "postgres://hosted",
        VERCEL_TOKEN: "s",
        CI: "1",
      }),
    ).toEqual({
      PATH: "/bin",
      HOME: "/home/x",
      TMPDIR: "/tmp/x",
      NEXT_TELEMETRY_DISABLED: "1",
      DEPLOY_CHECK: "1",
    });
  });
});

describe("the repository around the command", () => {
  const read = (file: string) =>
    readFileSync(join(process.cwd(), file), "utf8");

  it("has the deploy script", () => {
    expect(JSON.parse(read("package.json")).scripts.deploy).toBe(
      "node tools/deploy/deploy.mjs",
    );
  });

  it("does not let a push deploy, which would bypass the checks", () => {
    expect(JSON.parse(read("vercel.json")).git.deploymentEnabled).toBe(false);
  });

  it("never lets a check reuse a server that is already running", () => {
    const playwright = read("playwright.config.ts");
    expect(playwright).not.toContain("reuseExistingServer: !process.env.CI,");
    expect(playwright.match(/reuseExistingServer,/g)).toHaveLength(2);
    expect(playwright).toContain(
      "const reuseExistingServer = !process.env.CI && !process.env.DEPLOY_CHECK;",
    );
  });

  // The build on Vercel type-checks every TypeScript file tsconfig.json
  // includes, so a file left out of the upload can fail it after every local
  // check has passed (playwright.config.ts imports screenshots/widths.ts).
  it("uploads every TypeScript file to Vercel", () => {
    const patterns = read(".vercelignore")
      .split("\n")
      .filter((line) => line && !line.startsWith("#"));
    const sources = [
      "playwright.config.ts",
      ...["src", "tests", "e2e", "screenshots", "tools"].flatMap((dir) =>
        (readdirSync(join(process.cwd(), dir), { recursive: true }) as string[])
          .filter((file) => /\.tsx?$/.test(file))
          .map((file) => `${dir}/${file}`),
      ),
    ];
    const excluded = sources.filter((file) =>
      patterns.some(
        (p) => matchesGlob(file, p) || matchesGlob(file, `${p}/**`),
      ),
    );
    expect(sources).toContain("screenshots/widths.ts");
    expect(excluded).toEqual([]);
  });

  it("has one workflow left, the keep-alive", () => {
    const dir = join(process.cwd(), ".github/workflows");
    expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([
      "supabase-keepalive.yml",
    ]);
  });
});

// X.37, 1A: no deploy when the live app is unchanged.
describe("deployDecision", () => {
  it.each([
    ["docs only", ["docs/tasks.md", "docs/plans/x.md"]],
    ["tests only", ["tests/tools/deploy.test.ts", "tests/unit/a.test.ts"]],
    ["end-to-end tests only", ["e2e/ui-forms.spec.ts"]],
    ["pictures only", ["screenshots/editor.spec.ts-snapshots/a-darwin.png"]],
    ["root markdown only", ["CLAUDE.md", "README.md"]],
    [
      "all of those together",
      ["docs/a.md", "tests/a.ts", "e2e/b.ts", "CLAUDE.md"],
    ],
    ["nothing changed", []],
  ])("says nothing to deploy for %s", (_name, files) => {
    expect(deployDecision(files).deploy).toBe(false);
  });

  it.each([
    [
      "one src file among many docs",
      ["docs/a.md", "docs/b.md", "src/app/page.tsx", "tests/a.ts"],
    ],
    ["package.json", ["package.json"]],
    ["the lockfile", ["pnpm-lock.yaml"]],
    ["supabase", ["supabase/migrations/20270102000000_x.sql"]],
    ["public", ["public/logo.svg"]],
    ["the deploy tools", ["tools/deploy/lib.mjs"]],
    ["an unknown new folder", ["newthing/file.ts"]],
    ["an unknown root file", ["something.config.js"]],
    ["a hidden root file", [".vercelignore"]],
    ["a file in a folder named like a safe one", ["src/docs/a.md"]],
    ["a root file that only ends like markdown", ["notes.md.js"]],
    [
      "a folder that only starts like a safe one",
      ["docsx/a.md", "tests-extra/a.ts"],
    ],
    ["a path that climbs out of docs", ["docs/../src/a.ts"]],
    ["an absolute path", ["/etc/passwd"]],
    ["an empty name", [""]],
  ])("deploys for %s", (_name, files) => {
    expect(deployDecision(files).deploy).toBe(true);
  });

  it("deploys for a file moved out of src (the old path counts too)", () => {
    // `git diff --no-renames` lists the old path as deleted and the new one as added.
    expect(deployDecision(["src/lib/a.ts", "docs/a.ts"]).deploy).toBe(true);
    expect(deployDecision(["src/lib/a.ts"]).deploy).toBe(true);
  });

  it("deploys when the files could not be listed", () => {
    expect(deployDecision(null).deploy).toBe(true);
  });

  it("names the file that caused a deploy, in one line", () => {
    const { reason } = deployDecision(["docs/a.md", "src/x.ts"]);
    expect(reason).toContain("src/x.ts");
    expect(reason).not.toContain("\n");
  });
});

describe("lastLiveCommit", () => {
  const a = "a".repeat(40);
  const b = "b".repeat(40);

  it("takes the last line", () => {
    expect(
      lastLiveCommit(
        `2027-01-01T00:00:00.000Z ${a}\n2027-01-02T00:00:00.000Z ${b}\n`,
      ),
    ).toBe(b);
    expect(lastLiveCommit(`2027-01-02T00:00:00.000Z ${b}`)).toBe(b);
  });

  it("ignores trailing blank lines", () => {
    expect(lastLiveCommit(`2027-01-02T00:00:00.000Z ${b}\n\n\n`)).toBe(b);
  });

  it.each([
    ["an empty log", ""],
    ["only blank lines", "\n\n"],
    [
      "a broken last line",
      `2027-01-01T00:00:00.000Z ${"a".repeat(40)}\nhalf a li`,
    ],
    ["a short hash", "2027-01-01T00:00:00.000Z abc123"],
    [
      "a hash with other characters",
      `2027-01-01T00:00:00.000Z ${"g".repeat(40)}`,
    ],
    ["no time", a],
    ["a branch name instead of a hash", "2027-01-01T00:00:00.000Z main"],
    ["an option-like value", "2027-01-01T00:00:00.000Z --all"],
  ])("answers null for %s, so the deploy goes ahead", (_name, log) => {
    expect(lastLiveCommit(log)).toBeNull();
  });
});

describe("filesChangedSinceLive", () => {
  const git = (cwd: string) => (args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8" });

  const repo = () => {
    const cwd = mkdtempSync(join(tmpdir(), "deploy-test-"));
    const run = git(cwd);
    run(["init", "-q", "-b", "main"]);
    run(["config", "user.email", "t@example.com"]);
    run(["config", "user.name", "t"]);
    run(["config", "commit.gpgsign", "false"]);
    const commit = (files: Record<string, string | null>) => {
      for (const [name, body] of Object.entries(files)) {
        const path = join(cwd, name);
        if (body === null) rmSync(path);
        else {
          mkdirSync(dirname(path), { recursive: true });
          writeFileSync(path, body);
        }
      }
      run(["add", "-A"]);
      run(["commit", "-q", "-m", "c"]);
      return run(["rev-parse", "HEAD"]).trim();
    };
    return { cwd, run, commit };
  };
  const logLine = (sha: string) => `2027-01-02T00:00:00.000Z ${sha}\n`;

  it("compares with the last version that went live, not with the last commit", () => {
    const { cwd, run, commit } = repo();
    try {
      const live = commit({ "src/a.ts": "1", "docs/a.md": "1" });
      commit({ "src/a.ts": "2" }); // an app change merged, never deployed
      const head = commit({ "docs/a.md": "2" }); // a docs-only change on top
      const files = filesChangedSinceLive({
        log: logLine(live),
        sha: head,
        git: run,
      });
      expect(files).toEqual(["docs/a.md", "src/a.ts"].sort());
      expect(deployDecision(files).deploy).toBe(true);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("lists nothing app-related after a docs-only change", () => {
    const { cwd, run, commit } = repo();
    try {
      const live = commit({ "src/a.ts": "1" });
      const head = commit({ "docs/a.md": "x", "tests/a.test.ts": "x" });
      const files = filesChangedSinceLive({
        log: logLine(live),
        sha: head,
        git: run,
      });
      expect(files).toEqual(["docs/a.md", "tests/a.test.ts"]);
      expect(deployDecision(files).deploy).toBe(false);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("lists both paths of a moved file", () => {
    const { cwd, run, commit } = repo();
    try {
      const live = commit({
        "src/a.ts": "same content, long enough to be a rename",
      });
      const head = commit({
        "src/a.ts": null,
        "docs/a.ts": "same content, long enough to be a rename",
      });
      const files = filesChangedSinceLive({
        log: logLine(live),
        sha: head,
        git: run,
      });
      expect(files).toEqual(["docs/a.ts", "src/a.ts"]);
      expect(deployDecision(files).deploy).toBe(true);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("lists nothing when the live version is this commit", () => {
    const { cwd, run, commit } = repo();
    try {
      const head = commit({ "src/a.ts": "1" });
      expect(
        filesChangedSinceLive({ log: logLine(head), sha: head, git: run }),
      ).toEqual([]);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("answers null (so: deploy) for a missing log, a broken line or an unknown commit", () => {
    const { cwd, run, commit } = repo();
    try {
      const head = commit({ "src/a.ts": "1" });
      const unknown = "1".repeat(40);
      expect(
        filesChangedSinceLive({ log: null, sha: head, git: run }),
      ).toBeNull();
      expect(
        filesChangedSinceLive({ log: "garbage", sha: head, git: run }),
      ).toBeNull();
      expect(
        filesChangedSinceLive({ log: logLine(unknown), sha: head, git: run }),
      ).toBeNull();
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("answers null when git itself fails", () => {
    const failing = () => {
      throw new Error("git broke");
    };
    expect(
      filesChangedSinceLive({
        log: logLine("a".repeat(40)),
        sha: "b".repeat(40),
        git: failing,
      }),
    ).toBeNull();
  });
});

// X.37, 1B: never check identical code twice.
describe("the check record", () => {
  const tree = "f".repeat(40);
  const node = "v26.1.0";
  const now = new Date("2027-01-02T12:00:00.000Z");
  const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);
  const record = (
    over: Partial<{ tree: string; node: string; time: Date }> = {},
  ) =>
    makeCheckRecord({
      tree,
      node,
      now: minutesAgo(10),
      ...over,
      ...(over.time ? { now: over.time } : {}),
    });
  const current = { tree, node, now };

  it("matches the same files, the same Node and a young record", () => {
    expect(checkRecordProblem(record(), current)).toBeNull();
  });

  it("stores the fingerprint, the Node version and the time", () => {
    expect(JSON.parse(record())).toEqual({
      tree,
      node,
      time: minutesAgo(10).toISOString(),
    });
  });

  it("is accepted just under 24 hours old and refused at 24 hours", () => {
    expect(
      checkRecordProblem(record({ time: minutesAgo(24 * 60 - 1) }), current),
    ).toBeNull();
    expect(
      checkRecordProblem(record({ time: minutesAgo(24 * 60) }), current),
    ).toMatch(/old/);
  });

  it.each([
    ["one file different", { tree: "e".repeat(40) }, /files/],
    ["another Node version", { node: "v24.9.0" }, /Node/],
    ["25 hours old", { time: new Date(now.getTime() - 25 * 3600_000) }, /old/],
    [
      "a time in the future",
      { time: new Date(now.getTime() + 60_000) },
      /future/,
    ],
  ])("is not reused for %s", (_name, over, message) => {
    expect(checkRecordProblem(record(over), current)).toMatch(message);
  });

  it.each([
    ["a missing file", null],
    ["an empty file", ""],
    ["text that is not JSON", "not json {"],
    ["JSON that is not an object", "[1,2]"],
    ["JSON null", "null"],
    [
      "a missing tree",
      JSON.stringify({ node, time: minutesAgo(1).toISOString() }),
    ],
    [
      "a missing node",
      JSON.stringify({ tree, time: minutesAgo(1).toISOString() }),
    ],
    ["a missing time", JSON.stringify({ tree, node })],
    [
      "a time that is not a date",
      JSON.stringify({ tree, node, time: "yesterday" }),
    ],
    ["a time that is a number", JSON.stringify({ tree, node, time: 5 })],
    [
      "a tree that is not a string",
      JSON.stringify({ tree: 1, node, time: minutesAgo(1).toISOString() }),
    ],
  ])("is not reused for %s", (_name, text) => {
    expect(checkRecordProblem(text, current)).toMatch(/record/i);
  });

  it("is never trusted when the current fingerprint is missing", () => {
    expect(
      checkRecordProblem(record(), { ...current, tree: "" }),
    ).not.toBeNull();
  });
});

describe("recordSaveProblem", () => {
  const ok = { passed: true, statusBefore: "", statusAfter: "" };

  it("saves after a full pass from a clean folder", () => {
    expect(recordSaveProblem(ok)).toBeNull();
  });

  it.each([
    ["a failed or interrupted check", { passed: false }],
    ["changes before the check", { statusBefore: " M tools/deploy/lib.mjs" }],
    ["untracked files before the check", { statusBefore: "?? new.ts" }],
    [
      "changes made during the check",
      { statusAfter: " M tools/deploy/deploy.mjs" },
    ],
  ])("does not save after %s", (_name, over) => {
    expect(recordSaveProblem({ ...ok, ...over })).toMatch(/\S/);
  });
});

describe("the deploy script (X.37)", () => {
  const script = readFileSync(
    join(process.cwd(), "tools/deploy/deploy.mjs"),
    "utf8",
  );

  it("keeps the record out of git", () => {
    expect(readFileSync(join(process.cwd(), ".gitignore"), "utf8")).toMatch(
      /^\/?\.vercel\/?$/m,
    );
  });

  it("still runs every safety step when the checks are skipped", () => {
    // The Git checks run before and after, and the upload is a fresh export.
    expect(script.match(/requireMain\(sha\)/g)?.length).toBeGreaterThanOrEqual(
      2,
    );
    expect(script).toContain("exportCommit(sha, release)");
    expect(script).toContain("deployments.log");
  });
});

// X.38: the screenshots use no database and no shared organisation (they open
// the /dev previews), so they may run in parallel. The end-to-end tests write
// to one seeded organisation and stay at one worker.
describe("worker counts (X.38)", () => {
  const read = (file: string) =>
    readFileSync(join(process.cwd(), file), "utf8");

  it("gives the screenshot step more than one worker, and a number measured to be stable", () => {
    expect(Number.isInteger(SCREENSHOT_WORKERS)).toBe(true);
    expect(SCREENSHOT_WORKERS).toBeGreaterThan(1);
    expect(SCREENSHOT_WORKERS).toBeLessThanOrEqual(4);
  });

  it("passes that number to the screenshot step only", () => {
    const deploy = read("tools/deploy/deploy.mjs");
    expect(deploy).toContain(
      '["test:screenshots", `--workers=${SCREENSHOT_WORKERS}`]',
    );
    expect(deploy).toContain(
      'run("End-to-end tests", ["test:e2e"], serveBuild)',
    );
    expect(deploy.match(/--workers/g)).toHaveLength(1);
  });

  it("keeps one worker for everything else in a deploy check", () => {
    expect(read("playwright.config.ts")).toContain(
      "...(process.env.DEPLOY_CHECK ? { workers: 1 } : {}),",
    );
  });

  it("has no screenshot spec that uses the seeded organisation", () => {
    const specs = readdirSync(join(process.cwd(), "screenshots")).filter((f) =>
      f.endsWith(".ts"),
    );
    for (const spec of specs) {
      const text = read(`screenshots/${spec}`);
      expect(text, spec).not.toMatch(
        /e2e\/support\/(e2e-stack|sign-in)|E2E_ORGANISATION/,
      );
    }
  });
});
