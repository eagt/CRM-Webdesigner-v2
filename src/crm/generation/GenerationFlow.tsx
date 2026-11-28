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
  /** Back to the questionnaire. Offered only while nothing is saved. */
  onEditAnswers: () => void;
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
  initialState,
}: GenerationFlowProps) {
  const [state, dispatch] = useReducer(
    flowReducer,
    initialState ?? INITIAL_STATE,
  );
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

  function send(request: GenerationRequest) {
    if (state.phase === "working") return;
    setConfirming(false);
    dispatch({ type: "start", request });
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
              onClick={onEditAnswers}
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
          {state.site && state.request.kind === "create" ? (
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
            {state.site && state.request.kind !== "create" ? (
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
                onClick={onEditAnswers}
              >
                {UI.editAnswers}
              </button>
            ) : null}
          </div>
        </section>
      );
    }

    case "done":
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
