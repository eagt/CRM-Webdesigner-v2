// The decisions of `pnpm run backup`, without side effects, so they can be
// unit tested (tests/tools/backup.test.ts).
import { isAbsolute, relative } from "node:path";

const NAME = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z$/;

export function parseArgs(argv) {
  const args = argv[0] === "--" ? argv.slice(1) : argv;
  if (args.length === 0) return { mode: "backup" };
  if (args.length === 1 && args[0] === "--list") return { mode: "list" };
  if (args[0] === "--restore-test" && args.length <= 2) {
    return { mode: "restore-test", name: args[1] ?? null };
  }
  throw new Error(
    `Unknown option "${args.join(" ")}". Use no option to back up, --list, or --restore-test [name].`,
  );
}

/** 2026-12-28T13:10:05.123Z -> 2026-12-28T13-10-05Z (sortable, no colons). */
export function backupName(date) {
  return date
    .toISOString()
    .replace(/\.\d+Z$/, "Z")
    .replaceAll(":", "-");
}

export function isBackupName(name) {
  return NAME.test(name);
}

/** Backups hold client data: never inside the repository, where a commit could publish them. */
export function destinationProblem(dir, repoRoot) {
  if (!dir || !dir.trim()) {
    return "Set BACKUP_DIR to the folder for the backups, for example in iCloud Drive or on an external disk.";
  }
  if (!isAbsolute(dir)) return "BACKUP_DIR must be an absolute path.";
  const rel = relative(repoRoot, dir);
  if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) {
    return "BACKUP_DIR is inside the repository. Choose a folder outside it, so a backup is never committed.";
  }
  return null;
}

/** The backups to delete: the oldest beyond `keep`. Other files are never touched. */
export function pruneList(names, keep) {
  if (!Number.isInteger(keep) || keep < 1) {
    throw new Error("Keep at least 1 backup.");
  }
  const backups = names.filter(isBackupName).sort();
  return backups.slice(0, Math.max(0, backups.length - keep));
}

/** `manifest.files` is what was written; `actual` is what is on disk now. */
export function manifestProblem(manifest, actual) {
  for (const [file, want] of Object.entries(manifest.files)) {
    const got = actual[file];
    if (!got) return `${file} is missing.`;
    if (want.bytes === 0 || got.bytes === 0) return `${file} is empty.`;
    if (got.bytes !== want.bytes || got.sha256 !== want.sha256) {
      return `${file} has changed since the backup was made.`;
    }
  }
  return null;
}
