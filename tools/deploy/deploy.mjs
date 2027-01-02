// Production deploy with local checks. There is no CI, so these checks are the gate.
//
//   pnpm run deploy               check main, then deploy it to production if everything passes
//   pnpm run deploy -- --check    run the same checks on the current commit and deploy nothing
//   pnpm run deploy -- --redeploy deploy even when no app file differs from the live version
//   pnpm run deploy -- --full     ignore a saved check and run everything
//
// Nothing is deployed when only docs, tests and screenshots differ from the
// last version that went live. A full check that passed is saved for exactly
// those files and reused for 24 hours (X.37, docs/deployment.md).
//
// The checks and the upload each use a fresh export of one commit, so
// uncommitted files and .env.local take no part. Database tests get a
// throwaway Supabase. Migrations are not applied here. See docs/deployment.md.
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  TEST_PORTS,
  checkEnv,
  checkRecordProblem,
  deployDecision,
  filesChangedSinceLive,
  isolateConfig,
  mainProblem,
  makeCheckRecord,
  nodeProblem,
  parseArgs,
  recordSaveProblem,
  SCREENSHOT_WORKERS,
  stackProblem,
} from "./lib.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const env = checkEnv(process.env);
const link = join(root, ".vercel/project.json");
const deploymentsLog = join(root, ".vercel/deployments.log");
const checkRecord = join(root, ".vercel/check-record.json");

let scratch;
let database; // { directory, project } while a throwaway stack may exist
let child;
let interrupted = false;

class Refusal extends Error {}
const refuse = (message) => {
  throw new Refusal(message);
};

function read(file, argv, options = {}) {
  return execFileSync(file, argv, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...options,
  }).trim();
}

/** What listens on a TCP port, as process ids. */
function listeners(port) {
  try {
    return read("lsof", ["-nP", "-t", `-iTCP:${port}`, "-sTCP:LISTEN"]).split(
      "\n",
    );
  } catch {
    return []; // lsof exits 1 when nothing matches
  }
}

/** Runs one step in its own process group, so Ctrl+C can stop all of it. */
function step(name, file, argv, { quiet = false, ...options } = {}) {
  if (interrupted) refuse("Interrupted.");
  console.log(`\n=== ${name}`);
  const started = Date.now();
  return new Promise((resolve, reject) => {
    child = spawn(file, argv, {
      stdio: ["ignore", quiet ? "ignore" : "inherit", "inherit"],
      env,
      detached: true,
      ...options,
    });
    child.on("error", (error) =>
      reject(new Refusal(`Failed at "${name}": ${error.message}`)),
    );
    child.on("close", (code) => {
      child = undefined;
      if (interrupted)
        return reject(new Refusal(`Interrupted during "${name}".`));
      if (code !== 0)
        return reject(new Refusal(`Failed at "${name}". The output is above.`));
      console.log(
        `--- ${name}: ok (${Math.round((Date.now() - started) / 1000)} s)`,
      );
      resolve();
    });
  });
}

function onSignal() {
  interrupted = true;
  if (!child) return;
  const { pid } = child;
  const send = (signal) => {
    try {
      process.kill(-pid, signal);
    } catch {
      // already gone
    }
  };
  // SIGINT first: Playwright uses it to stop its own servers.
  send("SIGINT");
  setTimeout(() => send("SIGKILL"), 15_000).unref();
}

function requireMain(sha) {
  read("git", ["fetch", "--quiet", "origin", "main"]);
  const problem = mainProblem({
    branch: read("git", ["branch", "--show-current"]),
    status: read("git", ["status", "--porcelain"]),
    head: read("git", ["rev-parse", "HEAD"]),
    originMain: read("git", ["rev-parse", "origin/main"]),
    sha,
  });
  if (problem) refuse(problem);
}

function exportCommit(sha, directory) {
  mkdirSync(directory);
  const archive = `${directory}.tar`;
  read("git", ["archive", "--format=tar", "--output", archive, sha]);
  read("tar", ["-xf", archive, "-C", directory]);
  rmSync(archive);
}

function cleanUp() {
  if (database) {
    const { directory, project } = database;
    try {
      read(
        "supabase",
        [
          "stop",
          "--workdir",
          directory,
          "--project-id",
          project,
          "--no-backup",
        ],
        { env },
      );
      database = undefined;
    } catch {
      console.error(
        `Could not remove the throwaway database. Run: supabase stop --project-id ${project} --no-backup`,
      );
    }
  }
  if (scratch) {
    // A test server that outlived its runner. Only one started from our own
    // temp folder is stopped, never anything else on the port.
    for (const port of TEST_PORTS) {
      for (const pid of listeners(port)) {
        try {
          const cwd = read("lsof", ["-a", "-p", pid, "-d", "cwd", "-Fn"]);
          if (cwd.includes(`n${scratch}/`))
            process.kill(Number(pid), "SIGKILL");
        } catch {
          // gone meanwhile
        }
      }
    }
    rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
    scratch = undefined;
  }
}

function readOrNull(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

async function checks(sha, work) {
  // A failed or interrupted run must leave no old record behind.
  rmSync(checkRecord, { force: true });
  exportCommit(sha, work);
  const run = (name, argv, extra = {}) =>
    step(name, "pnpm", argv, { cwd: work, env: { ...env, ...extra } });
  const previews = { ENABLE_DEV_PREVIEWS: "true" };
  const serveBuild = { ...previews, PLAYWRIGHT_SKIP_BUILD: "1" };

  await run("Install", ["install", "--frozen-lockfile"]);
  await run("Typecheck", ["typecheck"]);
  await run("Lint", ["lint"]);
  await run("Format check", ["format:check"]);
  await run("Unit and component tests", ["test"]);
  await run("Build", ["build"], previews);
  await run("Test browser", ["exec", "playwright", "install", "chromium"]);

  const project = `webdesigner-crm-deploy-${randomUUID().slice(0, 8)}`;
  const configPath = join(work, "supabase/config.toml");
  writeFileSync(
    configPath,
    isolateConfig(readFileSync(configPath, "utf8"), project),
  );
  database = { directory: work, project };
  // `quiet`: the normal output of `supabase start` prints the stack's keys.
  await step(
    "Start a throwaway database",
    "supabase",
    [
      "start",
      "--workdir",
      work,
      "--exclude",
      "studio,mailpit,imgproxy,edge-runtime,postgres-meta,logflare,vector,supavisor,realtime",
    ],
    { cwd: work, quiet: true },
  );
  // The integration and e2e setups find their database with `supabase status`
  // in this folder. Ask the same question first: they reset what it answers.
  let status = "";
  try {
    status = read("supabase", ["status", "-o", "env"], { cwd: work, env });
  } catch {
    // reported below
  }
  const problem = stackProblem(status);
  if (problem) refuse(problem);

  try {
    await run("Integration tests", ["test:integration"]);
    await run("End-to-end tests", ["test:e2e"], serveBuild);
    await run(
      "Screenshot tests",
      ["test:screenshots", `--workers=${SCREENSHOT_WORKERS}`],
      serveBuild,
    );
  } catch (error) {
    const results = join(work, "test-results");
    if (!interrupted && existsSync(results)) {
      const kept = join(root, "test-results/deploy-failure");
      rmSync(kept, { recursive: true, force: true });
      cpSync(results, kept, { recursive: true });
      console.error(
        `\nTest output (screenshots, diffs, traces) was kept in ${kept}`,
      );
    }
    throw error;
  }
}

async function runFullCheck(sha, tree) {
  try {
    read("docker", ["info"]);
  } catch {
    refuse("Docker is not running. Start Docker Desktop and try again.");
  }
  for (const port of TEST_PORTS) {
    const pids = listeners(port);
    if (pids.length)
      refuse(
        `Port ${port} is in use (process ${pids.join(", ")}). The tests need it. Nothing was stopped.`,
      );
  }

  scratch = realpathSync(
    mkdtempSync(join(tmpdir(), "webdesigner-crm-deploy-")),
  );
  console.log(`Checking commit ${sha}`);
  // The check script itself runs from this folder, not from the export, so a
  // pass is only saved when the folder matches the commit.
  const statusBefore = read("git", ["status", "--porcelain"]);
  await checks(sha, join(scratch, "checks"));
  cleanUp();
  const problem = recordSaveProblem({
    passed: true,
    statusBefore,
    statusAfter: read("git", ["status", "--porcelain"]),
  });
  if (problem) {
    console.log(`The passed check was not saved for reuse. ${problem}`);
    return;
  }
  mkdirSync(dirname(checkRecord), { recursive: true });
  writeFileSync(
    checkRecord,
    makeCheckRecord({ tree, node: process.version, now: new Date() }),
  );
}

async function main() {
  const { checkOnly, redeploy, full } = parseArgs(process.argv.slice(2));
  const sha = read("git", ["rev-parse", "HEAD"]);
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, onSignal);

  if (!checkOnly) requireMain(sha);
  if (!checkOnly && !redeploy) {
    const { deploy, reason } = deployDecision(
      filesChangedSinceLive({
        log: readOrNull(deploymentsLog),
        sha,
        git: (argv) =>
          execFileSync("git", argv, { cwd: root, encoding: "utf8" }),
      }),
    );
    if (!deploy) {
      console.log(
        `Nothing to deploy. ${reason} Use --redeploy to deploy anyway.`,
      );
      return;
    }
    console.log(`Deploying: ${reason}`);
  }
  const node = nodeProblem(
    process.version,
    readFileSync(join(root, ".nvmrc"), "utf8"),
  );
  if (node) refuse(node);
  if (!existsSync(link)) {
    const message =
      "This folder is not linked to the Vercel project (.vercel/project.json is missing).";
    if (!checkOnly) refuse(message);
    console.log(`Note: ${message} A real deploy would refuse.`);
  }

  // A saved pass for exactly these files stands in for the checks. --check
  // always runs them, because it is what makes the record.
  const tree = read("git", ["rev-parse", `${sha}^{tree}`]);
  const saved = checkOnly || full ? "Not reused (--check or --full)." : null;
  const recordProblem =
    saved ??
    checkRecordProblem(readOrNull(checkRecord), {
      tree,
      node: process.version,
      now: new Date(),
    });
  const started = Date.now();
  if (recordProblem === null) {
    console.log(
      `Reusing the full check that passed for these exact files (tree ${tree.slice(0, 12)}, Node ${process.version}). Use --full to run it again.`,
    );
  } else {
    console.log(`Running the full check. ${recordProblem}`);
    await runFullCheck(sha, tree);
  }
  const minutes = Math.round((Date.now() - started) / 60_000);

  if (checkOnly) {
    console.log(
      `\nAll checks passed for ${sha} in ${minutes} min. Nothing was deployed (--check).`,
    );
    return;
  }

  // The checks take a while. Make sure main did not move meanwhile.
  requireMain(sha);
  scratch = realpathSync(
    mkdtempSync(join(tmpdir(), "webdesigner-crm-deploy-")),
  );
  const release = join(scratch, "release");
  exportCommit(sha, release);
  mkdirSync(join(release, ".vercel"));
  cpSync(link, join(release, ".vercel/project.json"));
  try {
    // Vercel uses the owner's own login, so this step keeps the shell's environment.
    await step(
      "Deploy to production",
      "vercel",
      [
        "deploy",
        "--prod",
        "--yes",
        "--archive=tgz",
        "--meta",
        `gitCommitSha=${sha}`,
      ],
      { cwd: release, env: process.env },
    );
  } catch {
    cleanUp();
    console.error(
      "\nThe Vercel deploy did not finish cleanly. It MAY OR MAY NOT BE LIVE. Check the Vercel dashboard before doing anything else.",
    );
    process.exit(1);
  }
  appendFileSync(deploymentsLog, `${new Date().toISOString()} ${sha}\n`);
  cleanUp();
  console.log(
    `\nDeployed ${sha} to production. Recorded in .vercel/deployments.log and on the Vercel deployment.`,
  );
}

try {
  await main();
} catch (error) {
  cleanUp();
  const message =
    error instanceof Refusal ? error.message : (error?.stack ?? String(error));
  console.error(`\nNot deployed. ${message}`);
  process.exit(1);
}
