// The decisions of `pnpm run deploy`, without side effects, so they can be
// unit tested (tests/tools/deploy.test.ts).

/** The throwaway stack uses 55820 to 55829 where the dev stack uses 54620 to 54629. */
export const API_PORT = "55821";
export const DB_PORT = "55822";

/** The fixed ports of the Playwright servers and fakes (playwright.config.ts, e2e/). */
export const TEST_PORTS = [3100, 3101, 3190, 3191];

export function parseArgs(argv) {
  // pnpm passes the "--" of `pnpm run deploy -- --check` on to the script.
  const args = argv[0] === "--" ? argv.slice(1) : argv;
  if (args.length === 0) return { checkOnly: false };
  if (args.length === 1 && args[0] === "--check") return { checkOnly: true };
  throw new Error(
    `Unknown option "${args.join(" ")}". Use no option to deploy, or --check to only run the checks.`,
  );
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
