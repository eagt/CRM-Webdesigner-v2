"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  DEFAULT_TEMPLATE,
  normaliseSourceUrl,
  type ScrapedStyleChoice,
} from "@/spec";
import type { ImportFailure } from "./report";
import { StyleConfirm } from "./StyleConfirm";
import styles from "./import-screen.module.css";
import { UI } from "./strings";
import type {
  ImportOutcome,
  ImportRequest,
  ReadOutcome,
  ReadRequest,
} from "./types";

/**
 * The site import (P7.10): the address, then the site is read (`read`, the
 * server's step 1), its colours and fonts are confirmed (`StyleConfirm`,
 * P7.5), then it is written and saved (`run`, step 2). The steps are props
 * (server actions on the page), so the screen imports nothing server-side.
 *
 * One request at a time: each step replaces the panel, so nothing can be sent
 * twice. Focus moves to the heading of each new panel. A failure says what
 * happened and what to do; "Try Again" sends the same request, "Start Again"
 * goes back to the address (kept).
 */

export type ImportScreenState =
  | { step: "address"; address: string; error?: "empty" | "invalid" }
  | { step: "reading"; address: string }
  | { step: "confirm"; address: string; read: ReadDone }
  | { step: "importing"; address: string; read: ReadDone }
  | {
      step: "failed";
      address: string;
      failure: Pick<ImportFailure, "title" | "body">;
      retry: Retry;
    }
  | { step: "done"; siteId: string; version: number; notes: string[] };

type ReadDone = Extract<ReadOutcome, { ok: true }>;
type Retry =
  | { kind: "read"; request: ReadRequest }
  | { kind: "import"; request: ImportRequest; read: ReadDone };

export interface ImportScreenProps {
  read: (request: ReadRequest) => Promise<ReadOutcome>;
  run: (request: ImportRequest) => Promise<ImportOutcome>;
  /** For the previews: the state to start in. */
  initialState?: ImportScreenState;
}

const START: ImportScreenState = { step: "address", address: "" };

export function ImportScreen({ read, run, initialState }: ImportScreenProps) {
  const [state, setState] = useState<ImportScreenState>(initialState ?? START);
  const heading = useRef<HTMLHeadingElement>(null);
  const confirmHeading = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const moved = useRef(false);
  const ids = {
    title: useId(),
    hint: useId(),
    error: useId(),
    notes: useId(),
  };

  // Focus the new panel's heading after a change (not on the first render).
  // A refused address focuses the field; the confirm step has its own heading.
  useEffect(() => {
    if (moved.current) {
      if (state.step === "address" && state.error) field.current?.focus();
      else if (state.step === "confirm") confirmHeading.current?.focus();
      else heading.current?.focus();
    }
    moved.current = true;
  }, [state]);

  async function doRead(request: ReadRequest) {
    setState({ step: "reading", address: request.address });
    let outcome: ReadOutcome | null;
    try {
      outcome = await read(request);
    } catch {
      outcome = null;
    }
    if (outcome?.ok) {
      setState({ step: "confirm", address: request.address, read: outcome });
    } else {
      setState({
        step: "failed",
        address: request.address,
        failure: outcome ? outcome.failure : UI.noResponse,
        retry: { kind: "read", request },
      });
    }
  }

  async function doImport(
    request: ImportRequest,
    done: ReadDone,
    address: string,
  ) {
    setState({ step: "importing", address, read: done });
    let outcome: ImportOutcome | null;
    try {
      outcome = await run(request);
    } catch {
      outcome = null;
    }
    if (outcome?.ok) {
      setState({
        step: "done",
        siteId: outcome.siteId,
        version: outcome.version,
        notes: [...done.notes, ...outcome.notes],
      });
    } else {
      setState({
        step: "failed",
        address,
        failure: outcome ? outcome.failure : UI.noResponse,
        retry: { kind: "import", request, read: done },
      });
    }
  }

  function submitAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.step !== "address") return;
    const address = state.address.trim();
    if (!address) return setState({ ...state, error: "empty" });
    if (!normaliseSourceUrl(address)) {
      return setState({ ...state, error: "invalid" });
    }
    void doRead({ address });
  }

  function accept(style: ScrapedStyleChoice) {
    if (state.step !== "confirm") return;
    const { read: done } = state;
    void doImport(
      { address: done.address, site: done.site, style },
      done,
      state.address,
    );
  }

  function retry() {
    if (state.step !== "failed") return;
    const { retry: again } = state;
    if (again.kind === "read") void doRead(again.request);
    else void doImport(again.request, again.read, state.address);
  }

  const startAgain = (address = "") => setState({ step: "address", address });

  const titled = (title: string, className = styles.heading) => (
    <h2 id={ids.title} ref={heading} tabIndex={-1} className={className}>
      {title}
    </h2>
  );

  switch (state.step) {
    case "address": {
      const error = state.error ? UI.address[state.error] : null;
      return (
        <section className={styles.panel} aria-labelledby={ids.title}>
          {titled(UI.address.title)}
          <p>{UI.address.intro}</p>
          <p>{UI.legal}</p>
          <form className={styles.form} onSubmit={submitAddress} noValidate>
            <div className={styles.field}>
              <label htmlFor={`${ids.title}-address`} className={styles.label}>
                {UI.address.label}
              </label>
              <span id={ids.hint} className={styles.hint}>
                {UI.address.hint}
              </span>
              {error ? (
                <span id={ids.error} className={styles.fieldError}>
                  {error}
                </span>
              ) : null}
              <input
                ref={field}
                id={`${ids.title}-address`}
                className={styles.control}
                type="url"
                inputMode="url"
                autoComplete="url"
                spellCheck={false}
                value={state.address}
                aria-describedby={error ? `${ids.hint} ${ids.error}` : ids.hint}
                aria-invalid={error ? true : undefined}
                onChange={(event) =>
                  setState({ step: "address", address: event.target.value })
                }
              />
            </div>
            <div className={styles.buttons}>
              <button type="submit" className={styles.primaryButton}>
                {UI.address.submit}
              </button>
            </div>
          </form>
        </section>
      );
    }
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
    case "confirm":
      return (
        <div className={styles.stack}>
          {state.read.notes.length > 0 ? (
            <section className={styles.notes} aria-labelledby={ids.notes}>
              <h2 id={ids.notes} className={styles.subheading}>
                {UI.readNotesTitle}
              </h2>
              <ul>
                {state.read.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </section>
          ) : null}
          <StyleConfirm
            site={state.read.site}
            template={DEFAULT_TEMPLATE}
            onAccept={accept}
            headingRef={confirmHeading}
          />
          <div className={styles.buttons}>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => startAgain(state.address)}
            >
              {UI.startAgain}
            </button>
          </div>
        </div>
      );
    case "failed":
      return (
        <section
          className={`${styles.panel} ${styles.error}`}
          aria-labelledby={ids.title}
        >
          {titled(state.failure.title)}
          <p>{state.failure.body}</p>
          <div className={styles.buttons}>
            <button
              type="button"
              className={styles.primaryButton}
              onClick={retry}
            >
              {UI.tryAgain}
            </button>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => startAgain(state.address)}
            >
              {UI.startAgain}
            </button>
          </div>
        </section>
      );
    case "done":
      return (
        <section className={styles.panel} aria-labelledby={ids.title}>
          {titled(UI.done.title)}
          <p>{UI.done.body(state.version)}</p>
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
              href={`/sites/${encodeURIComponent(state.siteId)}/editor`}
              className={styles.primaryButton}
            >
              {UI.done.openEditor}
            </Link>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => startAgain()}
            >
              {UI.done.another}
            </button>
          </div>
        </section>
      );
  }
}
