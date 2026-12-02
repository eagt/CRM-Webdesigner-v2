"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  ReadAnswersOutcome,
  SaveAnswersOutcome,
} from "@/crm/edit-answers";
import {
  GenerationFlow,
  type GenerationFlowProps,
} from "@/crm/generation/GenerationFlow";
import { answersToDraft } from "@/crm/questionnaire/draft";
import {
  logoHostFor,
  type PrepareUpload,
} from "@/crm/questionnaire/logo-browser";
import { Questionnaire } from "@/crm/questionnaire/Questionnaire";
import styles from "@/crm/questionnaire/questionnaire.module.css";
import type { SiteView } from "@/crm/generation/types";
import type { QuestionnaireAnswers } from "@/spec";
import { UI } from "./strings";

/**
 * What the screen needs from its host to read and store the answers (P4.11).
 * Like the editor's `SaveHost`, the screen never reaches a database: the app
 * passes the two server actions, a test passes fakes, and the fixed example
 * passes none (the screen then says saving is unavailable). Both return an
 * outcome and never throw.
 */
export interface AnswersHost {
  read(request: { siteId: string }): Promise<ReadAnswersOutcome>;
  save(request: {
    siteId: string;
    baseVersion: number;
    answers: QuestionnaireAnswers;
  }): Promise<SaveAnswersOutcome>;
}

export interface EditAnswersScreenProps {
  siteId: string;
  /** The version the answers were read from: the `baseVersion` of the save. */
  version: number;
  /** The stored answers, or `null` for a site that has none (a URL or legacy site). */
  answers: QuestionnaireAnswers | null;
  /** Absent in the fixed example: saving is then unavailable, never an error. */
  host?: AnswersHost;
  /** The generation server step (P3.6); absent: writing again is unavailable. */
  generate?: GenerationFlowProps["run"];
  /** The server step that prepares a logo upload (P3.14); absent: no upload. */
  prepareUpload?: PrepareUpload;
}

type Notice =
  | { kind: "conflict"; current: number | null }
  | { kind: "unavailable" }
  | { kind: "loadFailed" }
  | { kind: "failed"; reason: Exclude<keyof typeof UI.failed, "status"> };

type Saved = { answers: QuestionnaireAnswers; site: SiteView };

/**
 * The screen that edits the answers of a stored site, then offers to write the
 * site again from them. The form is the questionnaire (not a copy). One
 * `role="status"` line announces saving, saved and not saved; a problem is a
 * panel whose heading takes focus in an effect after it appears. A conflict
 * keeps what was typed, and the newest answers are loaded only when asked for.
 * Saving never calls the AI: the rewrite is the generation flow's own,
 * explicit step, with its own confirmation and limits.
 */
export function EditAnswersScreen({
  siteId,
  version: initialVersion,
  answers: initialAnswers,
  host,
  generate,
  prepareUpload,
}: EditAnswersScreenProps) {
  const logoHost = useMemo(() => logoHostFor(prepareUpload), [prepareUpload]);
  const [version, setVersion] = useState(initialVersion);
  const [stored, setStored] = useState(initialAnswers);
  const [formKey, setFormKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [status, setStatus] = useState("");
  const noticeRef = useRef<HTMLHeadingElement>(null);
  const savedRef = useRef<HTMLHeadingElement>(null);
  const [noticeToken, setNoticeToken] = useState(0);
  const [savedToken, setSavedToken] = useState(0);

  // Focus moves in an effect, after the new panel is on the page.
  useEffect(() => {
    if (noticeToken > 0) noticeRef.current?.focus();
  }, [noticeToken]);
  useEffect(() => {
    if (savedToken > 0) savedRef.current?.focus();
  }, [savedToken]);

  function raise(next: Notice, text: string) {
    setNotice(next);
    setStatus(text);
    setNoticeToken((n) => n + 1);
  }

  async function save(answers: QuestionnaireAnswers) {
    if (saving) return;
    setNotice(null);
    if (!host) return raise({ kind: "unavailable" }, UI.unavailable);
    setSaving(true);
    setStatus(UI.saving);
    let outcome: SaveAnswersOutcome;
    try {
      outcome = await host.save({ siteId, baseVersion: version, answers });
    } catch {
      outcome = { ok: false, reason: "failed" };
    }
    setSaving(false);
    if (outcome.ok) {
      setVersion(outcome.site.version);
      setStored(outcome.answers);
      setSaved({ answers: outcome.answers, site: outcome.site });
      setStatus(UI.saved.status(outcome.site.version));
      setSavedToken((n) => n + 1);
    } else if (outcome.reason === "conflict") {
      raise(
        { kind: "conflict", current: outcome.currentVersion },
        UI.conflict.status,
      );
    } else {
      raise({ kind: "failed", reason: outcome.reason }, UI.failed.status);
    }
  }

  async function loadNewest() {
    if (!host || saving) return;
    setSaving(true);
    let outcome: ReadAnswersOutcome;
    try {
      outcome = await host.read({ siteId });
    } catch {
      outcome = { ok: false, reason: "failed" };
    }
    setSaving(false);
    if (outcome.ok) {
      setVersion(outcome.version);
      setStored(outcome.answers);
      setFormKey((n) => n + 1);
      setNotice(null);
      setStatus("");
    } else {
      raise({ kind: "loadFailed" }, UI.conflict.loadFailed);
    }
  }

  const live = (
    <p role="status" className={styles.visuallyHidden}>
      {status}
    </p>
  );

  if (!stored) {
    return (
      <section className={styles.page} aria-labelledby="ea-none">
        <h2 id="ea-none" className={styles.stepHeading}>
          {UI.none.title}
        </h2>
        <p>{UI.none.body}</p>
      </section>
    );
  }

  if (saved) {
    return (
      <section className={styles.page} aria-labelledby="ea-saved">
        {live}
        <h2
          id="ea-saved"
          ref={savedRef}
          tabIndex={-1}
          className={styles.stepHeading}
        >
          {UI.saved.title}
        </h2>
        <p>{UI.saved.body(saved.site.version)}</p>
        {generate ? (
          <>
            <p>{UI.saved.next}</p>
            <p role="note">{UI.saved.notKept}</p>
            <GenerationFlow
              // A new version after each rewrite is shown by the flow itself.
              answers={saved.answers}
              run={generate}
              initialState={{
                phase: "done",
                site: saved.site,
                warnings: [],
              }}
              onEditAnswers={() => setSaved(null)}
            />
          </>
        ) : (
          <p>{UI.saved.noWrite}</p>
        )}
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => {
            setSaved(null);
            setStatus("");
          }}
        >
          {UI.saved.editAgain}
        </button>
      </section>
    );
  }

  return (
    <div className={styles.page}>
      {live}
      <p>{UI.intro(version)}</p>
      {notice ? (
        <div className={styles.summary} data-testid="answers-notice">
          <h2 ref={noticeRef} tabIndex={-1} className={styles.summaryTitle}>
            {noticeTitle(notice)}
          </h2>
          <p>{noticeBody(notice)}</p>
          {notice.kind === "conflict" && host ? (
            <>
              <p>{UI.conflict.loadHint}</p>
              <button
                type="button"
                className={styles.secondaryButton}
                aria-disabled={saving}
                onClick={loadNewest}
              >
                {UI.conflict.load}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
      <Questionnaire
        key={formKey}
        initialDraft={answersToDraft(stored)}
        submitLabel={UI.submit}
        onComplete={save}
        logoHost={logoHost}
      />
    </div>
  );
}

function noticeTitle(notice: Notice): string {
  switch (notice.kind) {
    case "conflict":
      return UI.conflict.title;
    case "unavailable":
      return UI.unavailableTitle;
    case "loadFailed":
      return UI.conflict.title;
    case "failed":
      return UI.failed[notice.reason].title;
  }
}

function noticeBody(notice: Notice): string {
  switch (notice.kind) {
    case "conflict":
      return UI.conflict.body(notice.current);
    case "unavailable":
      return UI.unavailable;
    case "loadFailed":
      return UI.conflict.loadFailed;
    case "failed":
      return UI.failed[notice.reason].body;
  }
}
