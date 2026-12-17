import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, matchesGlob } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkEnv,
  isolateConfig,
  mainProblem,
  nodeProblem,
  parseArgs,
  stackProblem,
} from "../../tools/deploy/lib.mjs";

// X.27: `pnpm run deploy` is the only gate before production. These cover its
// decisions; the steps themselves are exercised by `pnpm run deploy -- --check`.

const config = readFileSync(
  join(process.cwd(), "supabase/config.toml"),
  "utf8",
);

describe("parseArgs", () => {
  it("deploys with no option and only checks with --check", () => {
    expect(parseArgs([])).toEqual({ checkOnly: false });
    expect(parseArgs(["--check"])).toEqual({ checkOnly: true });
    // pnpm passes the separator of `pnpm run deploy -- --check` on to the script.
    expect(parseArgs(["--", "--check"])).toEqual({ checkOnly: true });
  });

  it.each([[["--chek"]], [["--check", "--prod"]], [["--skip-tests"]]])(
    "refuses %j, so a typo never deploys",
    (args) => {
      expect(() => parseArgs(args)).toThrow(/Unknown option/);
    },
  );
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
