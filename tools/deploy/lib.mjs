// The decisions of `pnpm run deploy`, without side effects, so they can be
// unit tested (tests/tools/deploy.test.ts).

/** The throwaway stack uses 55820 to 55829 where the dev stack uses 54620 to 54629. */
export const API_PORT = "55821";
export const DB_PORT = "55822";

/** The fixed ports of the Playwright servers and fakes (playwright.config.ts, e2e/). */
export const TEST_PORTS = [3100, 3101, 3190, 3191];

/**
 * Workers for the screenshot step of a check (X.38). The screenshots open the
 * /dev previews and use no database and no organisation, so they can run side
 * by side; the end-to-end tests cannot and stay at one worker (playwright.config.ts).
 * Measured on 1,022 screenshots: 1 worker 514 s, 2: 284 s, 3: 217 s, 4: 198 s.
 * Three leaves room for the rest of the machine.
 */
export const SCREENSHOT_WORKERS = 3;

const OPTIONS = ["--check", "--redeploy", "--full"];

export function parseArgs(argv) {
  // pnpm passes the "--" of `pnpm run deploy -- --check` on to the script.
  const args = argv[0] === "--" ? argv.slice(1) : argv;
  const unknown = args.filter((arg) => !OPTIONS.includes(arg));
  if (unknown.length > 0) {
    throw new Error(
      `Unknown option "${args.join(" ")}". Use no option to deploy, --check to only run the checks, --full to ignore a saved check, or --redeploy to deploy although no file changed.`,
    );
  }
  const has = (option) => args.includes(option);
  if (has("--check") && has("--redeploy")) {
    throw new Error(
      "--check never deploys and --redeploy always deploys. Use only one of them.",
    );
  }
  return {
    checkOnly: has("--check"),
    redeploy: has("--redeploy"),
    full: has("--full"),
  };
}

// X.37, 1A. Only these are known not to be part of the live app. Anything else,
// including a file this list has never heard of, means deploy.
const NOT_IN_THE_APP = ["docs/", "tests/", "e2e/", "screenshots/"];

function notInTheApp(file) {
  if (!file || file.startsWith("/") || file.split("/").includes("..")) {
    return false;
  }
  if (NOT_IN_THE_APP.some((folder) => file.startsWith(folder))) return true;
  return !file.includes("/") && file.endsWith(".md") && file.length > 3;
}

/**
 * `files` are the paths that differ from the version that is live (renames
 * listed as a delete and an add), or null when they could not be listed.
 */
export function deployDecision(files) {
  if (files === null) {
    return {
      deploy: true,
      reason:
        "Could not compare with the version that is live, so it is not assumed to be unchanged.",
    };
  }
  const app = files.filter((file) => !notInTheApp(file));
  if (app.length === 0) {
    return {
      deploy: false,
      reason:
        files.length === 0
          ? "No file differs from the version that is live."
          : `Only docs, tests and screenshots differ from the version that is live (${files.length} file${files.length === 1 ? "" : "s"}).`,
    };
  }
  return {
    deploy: true,
    reason: `${app[0]} differs from the version that is live${app.length > 1 ? ` (and ${app.length - 1} more outside docs, tests and screenshots)` : ""}.`,
  };
}

const COMMIT = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

/** The last line of `.vercel/deployments.log`: "<ISO time> <commit>". */
export function lastLiveCommit(log) {
  const lines = String(log ?? "")
    .split("\n")
    .filter((line) => line.trim());
  const match = /^(\S+) (\S+)$/.exec(lines.at(-1) ?? "");
  if (!match || Number.isNaN(Date.parse(match[1]))) return null;
  return COMMIT.test(match[2]) ? match[2] : null;
}

/** `git(args)` returns stdout and throws when git fails. Null means "do not skip". */
export function filesChangedSinceLive({ log, sha, git }) {
  const live = lastLiveCommit(log);
  if (!live) return null;
  try {
    git(["cat-file", "-e", `${live}^{commit}`]);
    const out = git([
      "diff",
      "--name-only",
      "--no-renames",
      "-z",
      live,
      sha,
      "--",
    ]);
    return out.split("\0").filter(Boolean);
  } catch {
    return null;
  }
}

// X.37, 1B. A passed full check is remembered in .vercel/check-record.json
// (local, not committed) for exactly the files it ran on.
export const RECORD_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function makeCheckRecord({ tree, node, now }) {
  return JSON.stringify({ tree, node, time: now.toISOString() });
}

/** Null when the record may stand in for a full check of `current.tree`. */
export function checkRecordProblem(text, { tree, node, now }) {
  let record;
  try {
    record = JSON.parse(text ?? "");
  } catch {
    return "There is no usable check record.";
  }
  const time =
    typeof record?.time === "string" ? Date.parse(record.time) : Number.NaN;
  if (
    typeof record?.tree !== "string" ||
    typeof record?.node !== "string" ||
    !record.tree ||
    Number.isNaN(time)
  ) {
    return "The check record is damaged.";
  }
  if (!tree || record.tree !== tree) {
    return "The check record is for other files.";
  }
  if (record.node !== node) {
    return `The check record was made with Node ${record.node}, this is ${node}.`;
  }
  const age = now.getTime() - time;
  if (age < 0) return "The check record is dated in the future.";
  if (age >= RECORD_MAX_AGE_MS)
    return "The check record is too old (24 hours).";
  return null;
}

/** Null when a passed check may be saved. Both statuses are `git status --porcelain`. */
export function recordSaveProblem({ passed, statusBefore, statusAfter }) {
  if (!passed) return "The check did not pass completely.";
  if (statusBefore || statusAfter) {
    return "The working folder has uncommitted or untracked files, and the check script runs from it.";
  }
  return null;
}

export function mainProblem({ branch, status, head, originMain, sha }) {
  if (branch !== "main") return "Switch to main first.";
  if (status)
    return (
      "There are uncommitted or untracked files. Commit or remove them first:\n" +
      status
    );
  if (head !== sha || originMain !== sha)
    return "Local main and GitHub main are not the same commit. Pull first, or wait until nothing is moving main.";
  return null;
}

export function nodeProblem(version, nvmrc) {
  const major = nvmrc.trim();
  return version.startsWith(`v${major}.`)
    ? null
    : `Use Node ${major} (see .nvmrc). This is ${version}.`;
}

export function isolateConfig(toml, projectId) {
  const config = toml
    .replace(/^project_id = "webdesigner-crm"$/m, `project_id = "${projectId}"`)
    .replace(/^(\w*port = )5462(\d)$/gm, "$15582$2");
  const has = (line) => config.split("\n").includes(line);
  if (
    !has(`project_id = "${projectId}"`) ||
    !has(`port = ${API_PORT}`) ||
    !has(`port = ${DB_PORT}`) ||
    /^\w*port = 5462\d/m.test(config)
  ) {
    throw new Error(
      "Could not isolate the test database from the development one: supabase/config.toml is not what tools/deploy/lib.mjs expects.",
    );
  }
  return config;
}

/** `output` is `supabase status -o env`. It holds keys, so it is never echoed. */
export function stackProblem(output) {
  const port = (name) => {
    const value = new RegExp(`^${name}="?([^"\\n]+)"?$`, "m").exec(output)?.[1];
    try {
      const url = new URL(value);
      return url.hostname === "127.0.0.1" ? url.port : null;
    } catch {
      return null;
    }
  };
  return port("API_URL") === API_PORT && port("DB_URL") === DB_PORT
    ? null
    : "The tests would not run against the throwaway database. Stopped before anything was reset.";
}

export function checkEnv(env) {
  const { PATH, HOME, TMPDIR } = env;
  return {
    PATH,
    HOME,
    TMPDIR,
    NEXT_TELEMETRY_DISABLED: "1",
    DEPLOY_CHECK: "1",
  };
}
