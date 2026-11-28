import type { Denial } from "@/crm/save-permission";
import { UI } from "./strings";

/**
 * What the one status line says (P4.7). A union, so the words are chosen in
 * one place and a test can list every case.
 */
export type SaveStatus =
  | { kind: "clean"; version: number | null }
  | { kind: "unsaved" }
  /** Unsaved, and this host has nowhere to save (the fixture). */
  | { kind: "unsaved-here" }
  | { kind: "saving" }
  | { kind: "saved"; version: number }
  | { kind: "conflict"; currentVersion: number | null }
  /** A newer version exists (found early, P4.10); nothing was refused yet. */
  | { kind: "behind"; newer: number; version: number | null }
  | { kind: "failed" }
  /** The person may not make this change (P5.5); `denied` says which rules. */
  | { kind: "not-allowed"; denied: readonly Denial[] }
  | { kind: "signed-out" }
  | { kind: "invalid" };

const S = UI.save.status;

export function statusText(status: SaveStatus): string {
  switch (status.kind) {
    case "clean":
      return S.clean(status.version);
    case "unsaved":
      return S.unsaved;
    case "unsaved-here":
      return S.unsavedHere;
    case "saving":
      return S.saving;
    case "saved":
      return S.saved(status.version);
    case "conflict":
      return S.conflict(status.currentVersion);
    case "behind":
      return S.behind(status.newer, status.version);
    case "failed":
      return S.failed;
    case "not-allowed":
      return S.notAllowed(status.denied);
    case "signed-out":
      return S.signedOut;
    case "invalid":
      return S.invalid;
  }
}

/** Is this a problem (drawn in the error colour, and with a word, never colour alone)? */
export const statusIsProblem = (status: SaveStatus) =>
  status.kind === "conflict" ||
  status.kind === "behind" ||
  status.kind === "failed" ||
  status.kind === "not-allowed" ||
  status.kind === "signed-out" ||
  status.kind === "invalid";
