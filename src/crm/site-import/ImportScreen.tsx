"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SectionTitle } from "@/crm/PageFrame";
import { WaitBar } from "@/crm/WaitBar";
import {
  DEFAULT_TEMPLATE,
  normaliseSourceUrl,
  type ScrapedStyleChoice,
} from "@/spec";
import type { ImportFailure } from "./report";
import { StyleConfirm } from "./StyleConfirm";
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

/** The classes of a panel and of a row of buttons (tokens only). */
const PANEL = "flex min-w-0 flex-col items-start gap-4";
const BUTTONS = "flex flex-wrap gap-3";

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

  switch (state.step) {
    case "address": {
      const error = state.error ? UI.address[state.error] : null;
      return (
        <section className={PANEL} aria-labelledby={ids.title}>
          {titled(UI.address.title)}
          <p className="m-0">{UI.address.intro}</p>
          <p className="m-0">{UI.legal}</p>
          <form
            className="flex w-full min-w-0 flex-col gap-4"
            onSubmit={submitAddress}
            noValidate
          >
            <Field
              className="max-w-xl"
              data-invalid={error ? "true" : undefined}
            >
              <FieldLabel htmlFor={`${ids.title}-address`}>
                {UI.address.label}
              </FieldLabel>
              <FieldDescription id={ids.hint}>
                {UI.address.hint}
              </FieldDescription>
              <Input
                ref={field}
                id={`${ids.title}-address`}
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
              {error ? (
                <FieldError id={ids.error} role={undefined}>
                  {error}
                </FieldError>
              ) : null}
            </Field>
            <div className={BUTTONS}>
              <Button type="submit">{UI.address.submit}</Button>
            </div>
          </form>
        </section>
      );
    }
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
    case "confirm":
      return (
        <div className="flex min-w-0 flex-col gap-4">
          {state.read.notes.length > 0 ? (
            <Alert role="note" aria-labelledby={ids.notes}>
              <SectionTitle id={ids.notes} className="text-base">
                {UI.readNotesTitle}
              </SectionTitle>
              <ul className="m-0 list-disc pl-5">
                {state.read.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </Alert>
          ) : null}
          <StyleConfirm
            site={state.read.site}
            template={DEFAULT_TEMPLATE}
            onAccept={accept}
            headingRef={confirmHeading}
          />
          <div className={BUTTONS}>
            <Button
              type="button"
              variant="outline"
              onClick={() => startAgain(state.address)}
            >
              {UI.startAgain}
            </Button>
          </div>
        </div>
      );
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
            <Button type="button" onClick={retry}>
              {UI.tryAgain}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => startAgain(state.address)}
            >
              {UI.startAgain}
            </Button>
          </div>
        </Alert>
      );
    case "done":
      return (
        <section className={PANEL} aria-labelledby={ids.title}>
          {titled(UI.done.title)}
          <p className="m-0">{UI.done.body(state.version)}</p>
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
                <Link
                  href={`/sites/${encodeURIComponent(state.siteId)}/editor`}
                />
              }
            >
              {UI.done.openEditor}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => startAgain()}
            >
              {UI.done.another}
            </Button>
          </div>
        </section>
      );
  }
}
