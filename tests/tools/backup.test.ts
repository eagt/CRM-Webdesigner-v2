import { describe, expect, it } from "vitest";
import {
  backupName,
  destinationProblem,
  manifestProblem,
  parseArgs,
  pruneList,
} from "../../tools/backup/lib.mjs";

// X.22: the backup of the hosted database. These cover its decisions; the
// steps themselves are exercised by a real backup and `--restore-test`.

describe("parseArgs", () => {
  it("backs up with no option", () => {
    expect(parseArgs([])).toEqual({ mode: "backup" });
  });
  it("accepts --restore-test, with or without a backup name", () => {
    expect(parseArgs(["--restore-test"])).toEqual({
      mode: "restore-test",
      name: null,
    });
    expect(parseArgs(["--restore-test", "2026-12-28T13-10-00Z"])).toEqual({
      mode: "restore-test",
      name: "2026-12-28T13-10-00Z",
    });
  });
  it("accepts --list", () => {
    expect(parseArgs(["--list"])).toEqual({ mode: "list" });
  });
  it("refuses anything else, so a typo never runs a backup by accident", () => {
    expect(() => parseArgs(["--restore"])).toThrow(/Unknown option/);
    expect(() => parseArgs(["--list", "x"])).toThrow(/Unknown option/);
  });
});

describe("backupName", () => {
  it("is a sortable UTC stamp that is safe in a file name", () => {
    expect(backupName(new Date("2026-12-28T13:10:05.123Z"))).toBe(
      "2026-12-28T13-10-05Z",
    );
  });
});

describe("destinationProblem", () => {
  const repo = "/Users/ag/dev/Gravity_Projects/CRM-Webdesiner";
  it("needs the folder to be set", () => {
    expect(destinationProblem(undefined, repo)).toMatch(/BACKUP_DIR/);
    expect(destinationProblem("  ", repo)).toMatch(/BACKUP_DIR/);
  });
  it("needs an absolute path", () => {
    expect(destinationProblem("backups", repo)).toMatch(/absolute/);
  });
  it("refuses a folder inside the repository, so backups are never committed", () => {
    expect(destinationProblem(`${repo}/backups`, repo)).toMatch(/repository/);
    expect(destinationProblem(repo, repo)).toMatch(/repository/);
  });
  it("accepts a folder outside the repository", () => {
    expect(destinationProblem("/Users/ag/Backups/crm", repo)).toBeNull();
    // a sibling that only shares a name prefix is outside
    expect(destinationProblem(`${repo}-ui1/backups`, repo)).toBeNull();
  });
});

describe("pruneList", () => {
  const names = [
    "2026-12-01T05-00-00Z",
    "2026-12-03T05-00-00Z",
    "2026-12-02T05-00-00Z",
    "2026-12-04T05-00-00Z",
  ];
  it("returns the oldest backups beyond the number to keep", () => {
    expect(pruneList(names, 2)).toEqual([
      "2026-12-01T05-00-00Z",
      "2026-12-02T05-00-00Z",
    ]);
  });
  it("returns nothing when there are fewer than the number to keep", () => {
    expect(pruneList(names, 10)).toEqual([]);
  });
  it("never lists anything that is not a backup folder", () => {
    expect(pruneList([...names, "notes.txt", ".DS_Store"], 1)).not.toContain(
      "notes.txt",
    );
    expect(pruneList([...names, "notes.txt", ".DS_Store"], 1)).toHaveLength(3);
  });
  it("refuses to keep fewer than one backup", () => {
    expect(() => pruneList(names, 0)).toThrow(/at least 1/);
  });
});

describe("manifestProblem", () => {
  const manifest = {
    files: {
      "schema.sql.gz": { bytes: 10, sha256: "a".repeat(64) },
      "data.sql.gz": { bytes: 20, sha256: "b".repeat(64) },
    },
  };
  it("passes when every file matches", () => {
    expect(
      manifestProblem(manifest, {
        "schema.sql.gz": { bytes: 10, sha256: "a".repeat(64) },
        "data.sql.gz": { bytes: 20, sha256: "b".repeat(64) },
      }),
    ).toBeNull();
  });
  it("reports a missing file", () => {
    expect(
      manifestProblem(manifest, {
        "schema.sql.gz": { bytes: 10, sha256: "a".repeat(64) },
      }),
    ).toMatch(/data\.sql\.gz.*missing/);
  });
  it("reports a changed file", () => {
    expect(
      manifestProblem(manifest, {
        "schema.sql.gz": { bytes: 10, sha256: "c".repeat(64) },
        "data.sql.gz": { bytes: 20, sha256: "b".repeat(64) },
      }),
    ).toMatch(/schema\.sql\.gz.*changed/);
  });
  it("reports an empty dump, which is never a good backup", () => {
    expect(
      manifestProblem(
        { files: { "data.sql.gz": { bytes: 0, sha256: "d".repeat(64) } } },
        { "data.sql.gz": { bytes: 0, sha256: "d".repeat(64) } },
      ),
    ).toMatch(/empty/);
  });
});
