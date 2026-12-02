"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import type { RewriteSummary } from "@/ai/carry-over";
import type { QuestionnaireAnswers } from "@/spec";
import styles from "./generation.module.css";
import {
  flowReducer,
  INITIAL_STATE,
  retryRequest,
  rewriteSection,
  rewriteSite,
  type FlowState,
} from "./state";
import { describeRewrite, FAILURE, sectionLabel, UI } from "./strings";
import type { GenerationOutcome, GenerationRequest, SiteView } from "./types";

/** How long the wait is silent before the screen says it is slower than usual. */
export const LONG_WAIT_MS = 20_000;

export interface GenerationFlowProps {
  /** The complete answers from the questionnaire. */
  answers: QuestionnaireAnswers;
  /**
   * Sends a request to the server step (the server action `generateSiteAction`
   * in the app; a stand-in in tests). It must resolve with an outcome; if it
   * throws or never answers, the screen says no answer came back.
   */
  run: (request: GenerationRequest) => Promise<GenerationOutcome>;
  /**
   * "Edit Answers". With the saved site when the answers are already saved
   * (the answers are then edited where they are stored); without it when
   * nothing was saved, and the questionnaire comes back with its values.
   */
  onEditAnswers: (site?: SiteView) => void;
  /**
   * Save the answers as a site the moment the screen opens, with no AI (P3.15),
   * and offer the writing as a second step. The questionnaire turns it on. Off
   * (the default), the screen starts at "ready" and one button saves and
   * writes (the dev preview and the older tests).
   */
  autoSave?: boolean;
  /** Start in a given state. For the dev preview page and tests only. */
  initialState?: FlowState;
}

/**
 * The generation screen (P3.6) after the questionnaire: ready, working, failed
 * or done. It owns no data: every change goes through `run`, and what it shows
 * comes from the outcome. Focus moves to the heading of each new panel so a
 * screen reader hears what happened; the wait is announced once, and again if
 * it is slow.
 *
 * Rules the screen keeps: one request at a time (the buttons disappear while
 * working), a retry never makes a second site (`retryRequest`), writing the
 * whole site again asks first, and a failure never hides the saved site.
 */
export function GenerationFlow({
  answers,
  run,
  onEditAnswers,
  autoSave = false,
  initialState,
}: GenerationFlowProps) {
  const [state, dispatch] = useReducer(
    flowReducer,
    initialState ??
      (autoSave
        ? flowReducer(INITIAL_STATE, {
            type: "start",
            request: { kind: "save", answers },
          })
        : INITIAL_STATE),
  );
  const autoSaved = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const confirmRef = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [slow, setSlow] = useState(false);

  // Focus the new panel's heading after a change (not on the first render).
  useEffect(() => {
    if (moved.current) (confirming ? confirmRef : headingRef).current?.focus();
    moved.current = true;
  }, [state.phase, confirming]);

  useEffect(() => {
    if (state.phase !== "working") return;
    const timer = setTimeout(() => setSlow(true), LONG_WAIT_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [state.phase]);

  function execute(request: GenerationRequest) {
    // `run` may throw at once or reject later: either way no answer came back.
    let pending: Promise<GenerationOutcome>;
    try {
      pending = Promise.resolve(run(request));
    } catch (error) {
      pending = Promise.reject(error);
    }
    pending.then(
      (outcome) => dispatch({ type: "finished", outcome }),
      () =>
        dispatch({
          type: "finished",
          outcome: { ok: false, code: "no_response" },
        }),
    );
  }

  function send(request: GenerationRequest) {
    if (state.phase === "working") return;
    setConfirming(false);
    dispatch({ type: "start", request });
    execute(request);
  }

  // The first request of an auto-saving screen. The ref keeps it to one even
  // when React runs the effect twice (development), so one finish is one site.
  useEffect(() => {
    if (!autoSave || initialState || autoSaved.current) return;
    autoSaved.current = true;
    execute({ kind: "save", answers });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on the first render
  }, []);

  switch (state.phase) {
    case "idle":
      return (
        <section className={styles.panel} aria-labelledby="g-heading">
          <h2
            id="g-heading"
            ref={headingRef}
            tabIndex={-1}
            className={styles.heading}
          >
            {UI.readyTitle}
          </h2>
          <p>{UI.readyBody}</p>
          <div className={styles.buttons}>
            <button
              type="button"
              className={styles.primaryButton}
              onClick={() => send({ kind: "create", answers })}
            >
              {UI.start}
            </button>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => onEditAnswers(undefined)}
            >
              {UI.editAnswers}
            </button>
          </div>
        </section>
      );

    case "working":
      return (
        <section
          className={styles.panel}
          aria-labelledby="g-heading"
          aria-busy="true"
        >
          <h2
            id="g-heading"
            ref={headingRef}
            tabIndex={-1}
            className={styles.heading}
          >
            {UI.workingStatus[state.request.kind]}
          </h2>
          <div className={styles.progress} aria-hidden="true" />
          <p className={styles.muted}>{UI.workingHint}</p>
          <p role="status" className={styles.muted}>
            {slow ? UI.workingLong : ""}
          </p>
        </section>
      );

    case "error": {
      const text = FAILURE[state.code];
      const retry = retryRequest(state);
      return (
        <section
          className={styles.error}
          role="alert"
          aria-labelledby="g-heading"
        >
          <h2
            id="g-heading"
            ref={headingRef}
            tabIndex={-1}
            className={styles.heading}
          >
            {text.title}
          </h2>
          <p>{text.body}</p>
          {state.site && FIRST_WRITE.has(state.request.kind) ? (
            <p>{UI.answersSaved}</p>
          ) : null}
          <div className={styles.buttons}>
            {retry ? (
              <button
                type="button"
                className={styles.primaryButton}
                onClick={() => send(retry)}
              >
                {UI.tryAgain}
              </button>
            ) : null}
            {state.site && state.request.kind === "write" ? (
              <>
                <a
                  className={styles.secondaryButton}
                  href={`/sites/${state.site.siteId}/editor`}
                >
                  {UI.openEditor}
                </a>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => onEditAnswers(state.site)}
                >
                  {UI.editAnswers}
                </button>
              </>
            ) : null}
            {state.site && !FIRST_WRITE.has(state.request.kind) ? (
              <button
                type="button"
                className={
                  retry ? styles.secondaryButton : styles.primaryButton
                }
                onClick={() => dispatch({ type: "showSite" })}
              >
                {state.code === "conflict" || state.code === "section_not_found"
                  ? UI.useLatest
                  : UI.backToSite}
              </button>
            ) : null}
            {!state.site ? (
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => onEditAnswers(undefined)}
              >
                {UI.editAnswers}
              </button>
            ) : null}
          </div>
        </section>
      );
    }

    case "done":
      if (state.did === "save") {
        return (
          <section className={styles.panel} aria-labelledby="g-heading">
            <h2
              id="g-heading"
              ref={headingRef}
              tabIndex={-1}
              className={styles.heading}
            >
              {UI.doneTitle.save}
            </h2>
            <p>{UI.savedBody}</p>
            <div className={styles.buttons}>
              <button
                type="button"
                className={styles.primaryButton}
                onClick={() =>
                  send({
                    kind: "write",
                    siteId: state.site.siteId,
                    baseVersion: state.site.version,
                  })
                }
              >
                {UI.start}
              </button>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => onEditAnswers(state.site)}
              >
                {UI.editAnswers}
              </button>
              <a
                className={styles.secondaryButton}
                href={`/sites/${state.site.siteId}/editor`}
              >
                {UI.openEditor}
              </a>
            </div>
          </section>
        );
      }
      return (
        <section className={styles.panel} aria-labelledby="g-heading">
          <h2
            id="g-heading"
            ref={headingRef}
            tabIndex={-1}
            className={styles.heading}
          >
            {UI.doneTitle[state.did ?? "latest"]}
          </h2>
          <p>
            {UI.doneVersion(state.site.version)}{" "}
            <span className={styles.muted}>{UI.doneHistory}</span>
          </p>

          {state.warnings.length > 0 ? (
            <div className={styles.warnings} role="note">
              <p>
                <strong>{UI.warningsTitle}</strong>
              </p>
              <ul>
                {state.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* So the result can be seen: the editor draws the site. */}
          <p>
            <a
              className={styles.primaryButton}
              href={`/sites/${state.site.siteId}/editor`}
            >
              {UI.openEditor}
            </a>
          </p>

          <Sections site={state.site} onRewrite={send} />

          {confirming ? (
            <ConfirmAll
              site={state.site}
              headingRef={confirmRef}
              onConfirm={send}
              onCancel={() => setConfirming(false)}
            />
          ) : (
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => setConfirming(true)}
            >
              {UI.rewriteAll}
            </button>
          )}
        </section>
      );
  }
}

/** The requests that write the first text of a site whose answers are saved. */
const FIRST_WRITE: ReadonlySet<GenerationRequest["kind"]> = new Set([
  "create",
  "write",
]);

function Sections({
  site,
  onRewrite,
}: {
  site: SiteView;
  onRewrite: (request: GenerationRequest) => void;
}) {
  const pages = site.pages.filter((page) => page.sections.length > 0);
  return (
    <div className={styles.panel} style={{ width: "100%" }}>
      <h3 className={styles.pageTitle}>{UI.sectionsTitle}</h3>
      <p className={styles.muted}>{UI.sectionsHint}</p>
      {pages.length === 0 ? (
        <p>{UI.noSections}</p>
      ) : (
        <ul className={styles.pages}>
          {pages.map((page) => (
            <li key={page.id} className={styles.page}>
              <p className={styles.pageTitle}>{page.title}</p>
              <ul className={styles.sections}>
                {page.sections.map((section) => (
                  <li key={section.id} className={styles.sectionRow}>
                    <span className={styles.sectionName}>
                      {sectionLabel(section.type)}
                    </span>
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      aria-label={UI.rewriteLabel(
                        sectionLabel(section.type),
                        page.title,
                      )}
                      onClick={() =>
                        onRewrite(rewriteSection(site, section.id))
                      }
                    >
                      {UI.rewrite}
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ConfirmAll({
  site,
  headingRef,
  onConfirm,
  onCancel,
}: {
  site: SiteView;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onConfirm: (request: GenerationRequest) => void;
  onCancel: () => void;
}) {
  return (
    <div className={styles.confirm} role="group" aria-labelledby="g-confirm">
      <h3
        id="g-confirm"
        ref={headingRef}
        tabIndex={-1}
        className={styles.heading}
      >
        {UI.confirmAllTitle}
      </h3>
      <p>{UI.confirmAllBody}</p>
      {site.rewrite ? <RewriteLists summary={site.rewrite} /> : null}
      <div className={styles.buttons}>
        <button
          type="button"
          className={styles.primaryButton}
          onClick={() => onConfirm(rewriteSite(site))}
        >
          {UI.confirmAll}
        </button>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={onCancel}
        >
          {UI.cancel}
        </button>
      </div>
    </div>
  );
}

function RewriteLists({ summary }: { summary: RewriteSummary }) {
  const { replaced, kept, notKept } = describeRewrite(summary);
  const groups = [
    { title: UI.replacedTitle, items: replaced },
    { title: UI.keptTitle, items: kept },
    { title: UI.notKeptTitle, items: notKept },
  ].filter((group) => group.items.length > 0);
  return (
    <div className={styles.rewriteLists}>
      {groups.map((group) => (
        <section key={group.title} aria-label={group.title}>
          <h4 className={styles.pageTitle}>{group.title}</h4>
          <ul>
            {group.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
