"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { SectionTitle } from "@/crm/PageFrame";
import { WaitBar } from "@/crm/WaitBar";
import type { ImportFailure } from "./report";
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
  /** The company page, for "Back to the Company". */
  backHref: string;
  read: (request: ReadAgainRequest) => Promise<ReadAgainOutcome>;
  run: (request: ImportAgainRequest) => Promise<ImportAgainOutcome>;
  /** For the previews: the state to start in. */
  initialState?: ImportAgainState;
}

/** The classes of a panel and of a row of buttons (tokens only). */
const PANEL = "flex min-w-0 flex-col items-start gap-4";
const BUTTONS = "flex flex-wrap gap-3";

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
    <SectionTitle
      id={ids.title}
      ref={heading}
      tabIndex={-1}
      className="outline-none"
    >
      {title}
    </SectionTitle>
  );
  const back = (
    <Button variant="outline" render={<Link href={backHref} />}>
      {UI.again.back}
    </Button>
  );

  switch (state.step) {
    case "ready":
      return (
        <section className={PANEL} aria-labelledby={ids.title}>
          {titled(UI.again.title(hostOf(address)))}
          <p className="m-0">{UI.again.intro(address)}</p>
          <Alert role="note" aria-labelledby={ids.kept}>
            <h3 id={ids.kept} className="m-0 text-base font-semibold">
              {UI.again.keptTitle}
            </h3>
            <ul className="m-0 list-disc pl-5">
              {UI.again.kept.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </Alert>
          <p className="m-0">{UI.again.replaced}</p>
          <p className="m-0">{UI.legal}</p>
          <div className={BUTTONS}>
            <Button type="button" onClick={() => void doRead()}>
              {UI.again.submit}
            </Button>
            {back}
          </div>
        </section>
      );
    case "reading":
    case "importing": {
      const words = state.step === "reading" ? UI.reading : UI.importing;
      return (
        <section className={PANEL} aria-labelledby={ids.title}>
          {titled(words.title)}
          <Alert role="status">{words.status}</Alert>
          <WaitBar />
        </section>
      );
    }
    case "failed":
      return (
        <Alert
          variant="destructive"
          aria-labelledby={ids.title}
          className="items-start gap-3"
        >
          {titled(state.failure.title)}
          <p className="m-0">{state.failure.body}</p>
          <div className={BUTTONS}>
            {state.retry ? (
              <Button type="button" onClick={retry}>
                {UI.tryAgain}
              </Button>
            ) : null}
            {back}
          </div>
        </Alert>
      );
    case "done":
      return (
        <section className={PANEL} aria-labelledby={ids.title}>
          {titled(UI.again.done.title)}
          <p className="m-0">{UI.again.done.body(state.version)}</p>
          {state.notes.length > 0 ? (
            <Alert role="note" aria-labelledby={ids.notes}>
              <h3 id={ids.notes} className="m-0 text-base font-semibold">
                {UI.done.notesTitle}
              </h3>
              <ul aria-labelledby={ids.notes} className="m-0 list-disc pl-5">
                {state.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </Alert>
          ) : null}
          <div className={BUTTONS}>
            <Button
              render={
                <Link href={`/sites/${encodeURIComponent(siteId)}/editor`} />
              }
            >
              {UI.done.openEditor}
            </Button>
            {back}
          </div>
        </section>
      );
  }
}
