// `pnpm run backup`: copy the hosted database and its stored files to a folder
// outside Supabase and outside this repository (X.22). Free: the Supabase CLI
// (already logged in and linked) and Docker. No key or password is stored.
//   pnpm run backup                      back up now
//   pnpm run backup -- --list            list the backups
//   pnpm run backup -- --restore-test    restore the latest into a throwaway database and compare
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import {
  backupName,
  destinationProblem,
  isBackupName,
  manifestProblem,
  parseArgs,
  pruneList,
} from "./lib.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const IMAGE = "public.ecr.aws/supabase/postgres:17.12.0.002";

// Row counts of the public tables, plus the sign-in accounts (auth.users).
const COUNTS_SQL = `select 'auth.users' as table_name, count(*)::int as n from auth.users union all select table_name, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text::int as n from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' `;

function fail(message) {
  console.error(`\nBackup stopped: ${message}`);
  process.exit(1);
}

function run(cmd, args, options = {}) {
  const r = spawnSync(cmd, args, {
    encoding: "utf8",
    maxBuffer: 1 << 30,
    ...options,
  });
  if (r.status !== 0) {
    throw new Error(
      `${cmd} ${args[0]} failed:\n${(r.stderr || r.stdout || "").slice(-1500)}`,
    );
  }
  return r.stdout;
}

function backupDir() {
  let dir = process.env.BACKUP_DIR;
  const envFile = join(repo, ".env.local");
  if (!dir && existsSync(envFile)) {
    dir = readFileSync(envFile, "utf8")
      .match(/^BACKUP_DIR=(.*)$/m)?.[1]
      ?.trim();
  }
  const problem = destinationProblem(dir, repo);
  if (problem) fail(problem);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function fileInfo(path) {
  const data = readFileSync(path);
  return {
    bytes: data.length,
    sha256: createHash("sha256").update(data).digest("hex"),
  };
}

function listBackups(dir) {
  return readdirSync(dir).filter(isBackupName).sort();
}

function counts(output) {
  const rows = JSON.parse(output).rows ?? JSON.parse(output);
  return Object.fromEntries(rows.map((r) => [r.table_name, r.n]));
}

function backup(dir) {
  const name = backupName(new Date());
  const work = join(dir, `${name}.partial`);
  mkdirSync(work, { recursive: true });
  try {
    for (const [file, flags] of [
      ["platform.sql", ["--schema", "auth,storage"]],
      ["schema.sql", []],
      ["data.sql", ["--data-only", "--use-copy"]],
    ]) {
      console.log(`Dumping ${file} ...`);
      run("supabase", [
        "db",
        "dump",
        "--linked",
        ...flags,
        "-f",
        join(work, file),
      ]);
      writeFileSync(
        join(work, `${file}.gz`),
        gzipSync(readFileSync(join(work, file))),
      );
      rmSync(join(work, file));
    }
    console.log("Copying stored files ...");
    const storage = join(work, "storage");
    mkdirSync(storage);
    const buckets =
      JSON.parse(
        run("supabase", [
          "storage",
          "ls",
          "ss:///",
          "--linked",
          "--experimental",
        ])
          .split("\n")
          .find((l) => l.startsWith("{")) ?? "{}",
      ).paths ?? [];
    for (const bucket of buckets) {
      run("supabase", [
        "storage",
        "cp",
        "-r",
        `ss:///${bucket.replace(/\/$/, "")}`,
        storage,
        "--linked",
        "--experimental",
      ]);
    }
    console.log("Counting rows ...");
    const rowCounts = counts(
      run("supabase", ["db", "query", "--linked", "-o", "json", COUNTS_SQL]),
    );

    const files = {};
    for (const file of ["platform.sql.gz", "schema.sql.gz", "data.sql.gz"])
      files[file] = fileInfo(join(work, file));
    const manifest = {
      name,
      createdAt: new Date().toISOString(),
      buckets,
      rowCounts,
      files,
    };
    const problem = manifestProblem(manifest, files);
    if (problem) throw new Error(problem);
    writeFileSync(
      join(work, "manifest.json"),
      JSON.stringify(manifest, null, 2),
    );
  } catch (error) {
    rmSync(work, { recursive: true, force: true });
    throw error;
  }
  renameSync(work, join(dir, name));
  const keep = Number(process.env.BACKUP_KEEP ?? 14);
  for (const old of pruneList(readdirSync(dir), keep))
    rmSync(join(dir, old), { recursive: true });
  console.log(`\nBackup written: ${join(dir, name)}`);
  return name;
}

function restoreTest(dir, requested) {
  const name = requested ?? listBackups(dir).at(-1);
  if (!name) fail("there is no backup to test. Run `pnpm run backup` first.");
  const path = join(dir, name);
  const manifest = JSON.parse(
    readFileSync(join(path, "manifest.json"), "utf8"),
  );
  const actual = {};
  for (const file of Object.keys(manifest.files))
    actual[file] = fileInfo(join(path, file));
  const problem = manifestProblem(manifest, actual);
  if (problem) fail(problem);

  const container = `crm-restore-test-${randomBytes(3).toString("hex")}`;
  const psql = (input, ...extra) =>
    spawnSync(
      "docker",
      [
        "exec",
        "-i",
        container,
        "psql",
        "-U",
        "supabase_admin",
        "-d",
        "postgres",
        "-v",
        "ON_ERROR_STOP=0",
        "-q",
        ...extra,
      ],
      { input, encoding: "utf8", maxBuffer: 1 << 30 },
    );
  console.log(`Starting a throwaway database (${container}) ...`);
  run("docker", [
    "run",
    "-d",
    "--rm",
    "--name",
    container,
    "-e",
    "POSTGRES_PASSWORD=restore-test",
    IMAGE,
  ]);
  try {
    for (let i = 0; ; i++) {
      if (
        spawnSync("docker", [
          "exec",
          container,
          "pg_isready",
          "-U",
          "supabase_admin",
        ]).status === 0
      )
        break;
      if (i > 60) throw new Error("the throwaway database did not start.");
      execFileSync("sleep", ["1"]);
    }
    execFileSync("sleep", ["3"]);
    // The image ships older auth and storage tables; replace them with the hosted ones.
    psql(
      "drop schema if exists auth cascade; drop schema if exists storage cascade;",
    );
    // platform twice: the storage policies need functions that schema.sql creates.
    for (const [i, file] of [
      "platform.sql.gz",
      "schema.sql.gz",
      "platform.sql.gz",
      "data.sql.gz",
    ].entries()) {
      console.log(`Restoring ${file} ...`);
      const r = psql(gunzipSync(readFileSync(join(path, file))));
      const errors = (r.stderr || "")
        .split("\n")
        .filter(
          (l) =>
            /ERROR/.test(l) && !/already exists|multiple primary keys/.test(l),
        );
      if (i > 0) for (const e of errors) console.log(`  ${e}`); // the first pass is expected to report the missing functions
    }
    const r = psql(`copy (${COUNTS_SQL}) to stdout with (format csv)`);
    const restored = Object.fromEntries(
      r.stdout
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((l) => l.split(","))
        .map(([t, n]) => [t, Number(n)]),
    );
    const wrong = Object.entries(manifest.rowCounts).filter(
      ([t, n]) => restored[t] !== n,
    );
    for (const [t, n] of Object.entries(manifest.rowCounts))
      console.log(
        `  ${t}: ${n} in backup, ${restored[t] ?? "missing"} restored`,
      );
    if (wrong.length)
      fail(
        `restore differs from the backup in: ${wrong.map(([t]) => t).join(", ")}.`,
      );
    console.log(
      `\nRestore test passed for ${name}: every table has the same number of rows.`,
    );
  } finally {
    spawnSync("docker", ["rm", "-f", container]);
  }
}

let options;
try {
  options = parseArgs(process.argv.slice(2));
} catch (e) {
  fail(e.message);
}
const dir = backupDir();
try {
  if (options.mode === "list") {
    for (const n of listBackups(dir))
      console.log(
        `${n}  ${(statSync(join(dir, n, "data.sql.gz")).size / 1024).toFixed(0)} KB data`,
      );
  } else if (options.mode === "restore-test") {
    restoreTest(dir, options.name);
  } else {
    backup(dir);
  }
} catch (e) {
  fail(e.message);
}
