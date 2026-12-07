"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import type { ImportFailure } from "./report";
import styles from "./import-screen.module.css";
import { UI } from "./strings";
import type {
  ImportAgainOutcome,
  ImportAgainRequest,
  ReadAgainOutcome,
  ReadAgainRequest,
} from "./types";

/**
 * "Import Again" (P7.11): says what is kept and what is written again, then
 * reads the stored address (`read`, step 1) and writes and saves the next
 * version (`run`, step 2) one after the other. No confirm step: the design is
 * kept. The steps are props (server actions on the page).
 *
 * One request at a time; focus moves to each new panel's heading. A failure
 * says what happened; "Try Again" sends the same request, except after a
 * conflict, where only loading the page again can help.
 */

export type ImportAgainState =
  | { step: "ready" }
  | { step: "reading" }
  | { step: "importing" }
  | {
      step: "failed";
      failure: Pick<ImportFailure, "title" | "body">;
      /** `null`: asking again cannot help (a conflict: reload the page). */
      retry: Retry | null;
    }
  | { step: "done"; version: number; notes: string[] };

type ReadDone = Extract<ReadAgainOutcome, { ok: true }>;
type Retry =
  | { kind: "read" }
  | { kind: "import"; request: ImportAgainRequest; read: ReadDone };

export interface ImportAgainScreenProps {
  siteId: string;
  /** The version the person sees: the save is refused if it is not the latest. */
  baseVersion: number;
  /** The stored address, as shown. */
  address: string;
  /** The project page, for "Back to the Project". */
  backHref: string;
  read: (request: ReadAgainRequest) => Promise<ReadAgainOutcome>;
  run: (request: ImportAgainRequest) => Promise<ImportAgainOutcome>;
  /** For the previews: the state to start in. */
  initialState?: ImportAgainState;
}

const hostOf = (address: string) => {
  try {
    return new URL(address).hostname;
  } catch {
    return address;
  }
};

export function ImportAgainScreen({
  siteId,
  baseVersion,
  address,
  backHref,
  read,
  run,
  initialState,
}: ImportAgainScreenProps) {
  const [state, setState] = useState<ImportAgainState>(
    initialState ?? { step: "ready" },
  );
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const ids = { title: useId(), kept: useId(), notes: useId() };

  useEffect(() => {
    if (moved.current) heading.current?.focus();
    moved.current = true;
  }, [state]);

  async function doImport(request: ImportAgainRequest, done: ReadDone) {
    setState({ step: "importing" });
    let outcome: ImportAgainOutcome | null;
    try {
      outcome = await run(request);
    } catch {
      outcome = null;
    }
    if (outcome?.ok) {
      setState({
        step: "done",
        version: outcome.version,
        notes: [...done.notes, ...outcome.notes],
      });
    } else {
      setState({
        step: "failed",
        failure: outcome ? outcome.failure : UI.noResponse,
        retry:
          outcome?.failure.code === "conflict"
            ? null
            : { kind: "import", request, read: done },
      });
    }
  }

  async function doRead() {
    setState({ step: "reading" });
    let outcome: ReadAgainOutcome | null;
    try {
      outcome = await read({ siteId });
    } catch {
      outcome = null;
    }
    if (outcome?.ok) {
      await doImport({ siteId, baseVersion, site: outcome.site }, outcome);
    } else {
      setState({
        step: "failed",
        failure: outcome ? outcome.failure : UI.noResponse,
        retry: { kind: "read" },
      });
    }
  }

  function retry() {
    if (state.step !== "failed") return;
    const { retry: again } = state;
    if (!again) return;
    if (again.kind === "read") void doRead();
    else void doImport(again.request, again.read);
  }

  const titled = (title: string) => (
    <h2 id={ids.title} ref={heading} tabIndex={-1} className={styles.heading}>
      {title}
    </h2>
  );
  const back = (
    <Link href={backHref} className={styles.secondaryButton}>
      {UI.again.back}
    </Link>
  );

  switch (state.step) {
    case "ready":
      return (
        <section className={styles.panel} aria-labelledby={ids.title}>
          {titled(UI.again.title(hostOf(address)))}
          <p>{UI.again.intro(address)}</p>
          <section className={styles.notes} aria-labelledby={ids.kept}>
            <h3 id={ids.kept} className={styles.subheading}>
              {UI.again.keptTitle}
            </h3>
            <ul>
              {UI.again.kept.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
          <p>{UI.again.replaced}</p>
          <p>{UI.legal}</p>
          <div className={styles.buttons}>
            <button
              type="button"
              className={styles.primaryButton}
              onClick={() => void doRead()}
            >
              {UI.again.submit}
            </button>
            {back}
          </div>
        </section>
      );
    case "reading":
    case "importing": {
      const words = state.step === "reading" ? UI.reading : UI.importing;
      return (
        <section className={styles.panel} aria-labelledby={ids.title}>
          {titled(words.title)}
          <p role="status">{words.status}</p>
          <div className={styles.progress} aria-hidden="true" />
        </section>
      );
    }
    case "failed":
      return (
        <section
          className={`${styles.panel} ${styles.error}`}
          aria-labelledby={ids.title}
        >
          {titled(state.failure.title)}
          <p>{state.failure.body}</p>
          <div className={styles.buttons}>
            {state.retry ? (
              <button
                type="button"
                className={styles.primaryButton}
                onClick={retry}
              >
                {UI.tryAgain}
              </button>
            ) : null}
            {back}
          </div>
        </section>
      );
    case "done":
      return (
        <section className={styles.panel} aria-labelledby={ids.title}>
          {titled(UI.again.done.title)}
          <p>{UI.again.done.body(state.version)}</p>
          {state.notes.length > 0 ? (
            <section className={styles.notes} aria-labelledby={ids.notes}>
              <h3 id={ids.notes} className={styles.subheading}>
                {UI.done.notesTitle}
              </h3>
              <ul aria-labelledby={ids.notes}>
                {state.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </section>
          ) : null}
          <div className={styles.buttons}>
            <Link
              href={`/sites/${encodeURIComponent(siteId)}/editor`}
              className={styles.primaryButton}
            >
              {UI.done.openEditor}
            </Link>
            {back}
          </div>
        </section>
      );
  }
}
