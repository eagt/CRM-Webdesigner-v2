import { useCallback, useEffect, useRef, useState } from "react";
import type { SiteSpec } from "@/spec";
import type { SaveHost } from "./save-types";

/** How often the editor asks whether the site moved on, while the tab is visible (ms). */
export const NEWER_CHECK_MS = 60_000;

/** The newer version's spec, as far as it could be read. */
export type Theirs =
  | { kind: "loading" }
  | { kind: "unreadable" }
  | { kind: "ready"; spec: SiteSpec };

export interface NewerVersion {
  /** The newest version someone saved after the one this editor is on, or `null`. */
  newer: number | null;
  /** The spec of that version, for "what changed" and the merge. */
  theirs: Theirs;
  /** Note a version number learnt elsewhere (a refused save). Never lowers what is known. */
  seen: (version: number) => void;
  /** Ask the host now. */
  check: () => Promise<void>;
}

/**
 * Finds out early that someone else saved (P4.10): on window focus, when the
 * tab becomes visible again, and on a slow timer, by asking the host for the
 * newest version number (`SaveHost.latest`, read-only). A host without it (the
 * fixture) is never asked and nothing is shown. Nothing here writes, and the
 * repository's `baseVersion` check on save is untouched: this only tells the
 * person sooner.
 *
 * `onFound` runs when a newer version is learnt of for the first time.
 */
export function useNewerVersion(
  host: SaveHost | null,
  version: number | null,
  onFound: (newer: number) => void,
): NewerVersion {
  const [latest, setLatest] = useState<number | null>(null);
  const [fetched, setFetched] = useState<{
    version: number;
    spec: SiteSpec | null;
  } | null>(null);
  const knownRef = useRef<number | null>(null);
  const versionRef = useRef(version);
  const onFoundRef = useRef(onFound);
  useEffect(() => {
    versionRef.current = version;
    onFoundRef.current = onFound;
  });

  const note = useCallback((found: number, announce: boolean) => {
    const before = knownRef.current;
    if (before !== null && before >= found) return;
    knownRef.current = found;
    setLatest(found);
    if (announce) onFoundRef.current(found);
  }, []);

  const latestHost = host?.latest;
  const check = useCallback(async () => {
    if (!host || !latestHost) return;
    const outcome = await latestHost.call(host).catch(() => null);
    if (!outcome?.ok) return;
    const mine = versionRef.current;
    if (mine !== null && outcome.version > mine) note(outcome.version, true);
  }, [host, latestHost, note]);

  useEffect(() => {
    if (!latestHost) return;
    const run = () => {
      if (document.visibilityState !== "hidden") void check();
    };
    window.addEventListener("focus", run);
    document.addEventListener("visibilitychange", run);
    const timer = setInterval(run, NEWER_CHECK_MS);
    return () => {
      window.removeEventListener("focus", run);
      document.removeEventListener("visibilitychange", run);
      clearInterval(timer);
    };
  }, [latestHost, check]);

  const newer =
    latest !== null && version !== null && latest > version ? latest : null;

  const compare = host?.history?.compare;
  useEffect(() => {
    if (newer === null || !host || !compare) return;
    let stale = false;
    void compare
      .call(host.history, { version: newer })
      .catch(() => null)
      .then((outcome) => {
        if (stale) return;
        setFetched({
          version: newer,
          spec: outcome?.ok ? outcome.spec : null,
        });
      });
    return () => {
      stale = true;
    };
  }, [newer, host, compare]);

  const theirs: Theirs =
    newer === null || !compare
      ? { kind: "unreadable" }
      : fetched?.version !== newer
        ? { kind: "loading" }
        : fetched.spec
          ? { kind: "ready", spec: fetched.spec }
          : { kind: "unreadable" };

  const seen = useCallback((found: number) => note(found, false), [note]);
  return { newer, theirs, seen, check };
}
