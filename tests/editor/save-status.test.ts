import { describe, expect, it } from "vitest";
import {
  statusIsProblem,
  statusText,
  type SaveStatus,
} from "@/editor/save-status";

// P4.7: every state of the one status line has words, and only the failures are problems.

const cases: [SaveStatus, RegExp, boolean][] = [
  [
    { kind: "clean", version: 3 },
    /^No unsaved changes\. This is version 3\.$/,
    false,
  ],
  [{ kind: "clean", version: null }, /^No changes\.$/, false],
  [{ kind: "unsaved" }, /^Unsaved changes\.$/, false],
  [
    { kind: "unsaved-here" },
    /^Unsaved changes\. Saving is not available here/,
    false,
  ],
  [{ kind: "saving" }, /^Saving a version/, false],
  [{ kind: "saved", version: 4 }, /^Version 4 saved\.$/, false],
  [
    { kind: "conflict", currentVersion: 5 },
    /^Not saved: someone saved version 5 first\./,
    true,
  ],
  [
    { kind: "conflict", currentVersion: null },
    /^Not saved: someone saved a newer version first\./,
    true,
  ],
  [{ kind: "failed" }, /^Not saved: the version could not be written\./, true],
  [{ kind: "signed-out" }, /^Not saved: you are not signed in/, true],
  [{ kind: "invalid" }, /^Not saved: the site was refused/, true],
  // P5.5: refused because of who is saving.
  [
    { kind: "not-allowed", denied: ["client"] },
    /^Not saved: clients cannot change the site here\./,
    true,
  ],
  [
    { kind: "not-allowed", denied: ["unassigned"] },
    /^Not saved: you are not assigned to this project\./,
    true,
  ],
  [
    { kind: "not-allowed", denied: ["delete", "design"] },
    /^Not saved: you may not remove sections, pages, media or links, change the design\./,
    true,
  ],
];

describe("the status line", () => {
  it.each(cases)("%j says its words", (status, words, problem) => {
    expect(statusText(status)).toMatch(words);
    expect(statusIsProblem(status)).toBe(problem);
  });

  it("says in words that nothing was lost when a save fails", () => {
    for (const [status, , problem] of cases) {
      if (problem) expect(statusText(status)).toMatch(/still here/);
    }
  });
});
