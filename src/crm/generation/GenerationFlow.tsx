"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import type { RewriteSummary } from "@/ai/carry-over";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SectionTitle } from "@/crm/PageFrame";
import { WaitBar } from "@/crm/WaitBar";
import type { QuestionnaireAnswers } from "@/spec";
import {
  flowReducer,
  INITIAL_STATE,
  retryRequest,
  rewriteSection,
  updateFooter,
  updatePhotosRequest,
  updateReviewsRequest,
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

  /** The panel's heading: focus moves here after each change. */
  const title = (text: string, ref = headingRef) => (
    <SectionTitle
      id="g-heading"
      ref={ref}
      tabIndex={-1}
      className="outline-none"
    >
      {text}
    </SectionTitle>
  );

  switch (state.phase) {
    case "idle":
      return (
        <section className={PANEL} aria-labelledby="g-heading">
          {title(UI.readyTitle)}
          <p className="m-0">{UI.readyBody}</p>
          <div className={BUTTONS}>
            <Button
              type="button"
              onClick={() => send({ kind: "create", answers })}
            >
              {UI.start}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => onEditAnswers(undefined)}
            >
              {UI.editAnswers}
            </Button>
          </div>
        </section>
      );

    case "working":
      return (
        <section className={PANEL} aria-labelledby="g-heading" aria-busy="true">
          {title(UI.workingStatus[state.request.kind])}
          <WaitBar />
          <p className="m-0 text-muted-foreground">{UI.workingHint}</p>
          {/* One live region, always there; the Alert inside it is only a look. */}
          <div role="status" className="w-full empty:hidden">
            {slow ? <Alert role="none">{UI.workingLong}</Alert> : null}
          </div>
        </section>
      );

    case "error": {
      const text = FAILURE[state.code];
      const retry = retryRequest(state);
      return (
        <Alert
          variant="destructive"
          aria-labelledby="g-heading"
          className="items-start gap-3"
        >
          {title(text.title)}
          <p className="m-0">{text.body}</p>
          {state.site && FIRST_WRITE.has(state.request.kind) ? (
            <p className="m-0">{UI.answersSaved}</p>
          ) : null}
          <div className={BUTTONS}>
            {retry ? (
              <Button type="button" onClick={() => send(retry)}>
                {UI.tryAgain}
              </Button>
            ) : null}
            {state.site && state.request.kind === "write" ? (
              <>
                <Button
                  variant="outline"
                  render={<a href={`/sites/${state.site.siteId}/editor`} />}
                >
                  {UI.openEditor}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onEditAnswers(state.site)}
                >
                  {UI.editAnswers}
                </Button>
              </>
            ) : null}
            {state.site && !FIRST_WRITE.has(state.request.kind) ? (
              <Button
                type="button"
                variant={retry ? "outline" : "default"}
                onClick={() => dispatch({ type: "showSite" })}
              >
                {state.code === "conflict" || state.code === "section_not_found"
                  ? UI.useLatest
                  : UI.backToSite}
              </Button>
            ) : null}
            {!state.site ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => onEditAnswers(undefined)}
              >
                {UI.editAnswers}
              </Button>
            ) : null}
          </div>
        </Alert>
      );
    }

    case "done":
      if (state.did === "save") {
        return (
          <section className={PANEL} aria-labelledby="g-heading">
            {title(UI.doneTitle.save)}
            <p className="m-0">{UI.savedBody}</p>
            <div className={BUTTONS}>
              <Button
                type="button"
                onClick={() =>
                  send({
                    kind: "write",
                    siteId: state.site.siteId,
                    baseVersion: state.site.version,
                  })
                }
              >
                {UI.start}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => onEditAnswers(state.site)}
              >
                {UI.editAnswers}
              </Button>
              <Button
                variant="outline"
                render={<a href={`/sites/${state.site.siteId}/editor`} />}
              >
                {UI.openEditor}
              </Button>
            </div>
          </section>
        );
      }
      return (
        <section className={PANEL} aria-labelledby="g-heading">
          {title(UI.doneTitle[state.did ?? "latest"])}
          <p className="m-0">
            {UI.doneVersion(state.site.version)}{" "}
            <span className="text-muted-foreground">{UI.doneHistory}</span>
          </p>

          {state.warnings.length > 0 ? (
            <Alert role="note">
              <p className="m-0 font-semibold">{UI.warningsTitle}</p>
              <ul className="m-0 list-disc pl-5">
                {state.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </Alert>
          ) : null}

          {/* So the result can be seen: the editor draws the site. */}
          <Button render={<a href={`/sites/${state.site.siteId}/editor`} />}>
            {UI.openEditor}
          </Button>

          <Sections site={state.site} onRewrite={send} />

          {confirming ? (
            <ConfirmAll
              site={state.site}
              headingRef={confirmRef}
              onConfirm={send}
              onCancel={() => setConfirming(false)}
            />
          ) : (
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirming(true)}
            >
              {UI.rewriteAll}
            </Button>
          )}
        </section>
      );
  }
}

/** The classes of a panel and of a row of buttons (tokens only). */
const PANEL = "flex min-w-0 flex-col items-start gap-3";
const BUTTONS = "flex flex-wrap gap-3";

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
    <div className="flex w-full min-w-0 flex-col gap-3">
      <h3 className="m-0 text-base font-semibold">{UI.sectionsTitle}</h3>
      <p className="m-0 text-muted-foreground">{UI.sectionsHint}</p>
      {pages.length === 0 ? (
        <p className="m-0">{UI.noSections}</p>
      ) : (
        <ul className="m-0 grid grid-cols-[minmax(0,1fr)] gap-3 p-0 list-none">
          {pages.map((page) => (
            <li key={page.id}>
              <Card size="sm">
                <CardContent className="grid gap-2">
                  <p className="m-0 font-semibold [overflow-wrap:anywhere]">
                    {page.title}
                  </p>
                  <ul className="m-0 grid gap-2 p-0 list-none">
                    {page.sections.map((section) => (
                      <li
                        key={section.id}
                        className="flex flex-wrap items-center justify-between gap-2"
                      >
                        <span className="capitalize">
                          {sectionLabel(section.type)}
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          aria-label={UI.rewriteLabel(
                            sectionLabel(section.type),
                            page.title,
                          )}
                          onClick={() =>
                            onRewrite(rewriteSection(site, section.id))
                          }
                        >
                          {UI.rewrite}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {site.rewrite ? (
        <div className="grid gap-2">
          <h3 className="m-0 text-base font-semibold">{UI.footerTitle}</h3>
          <p className="m-0 text-muted-foreground">{UI.footerHint}</p>
          <div>
            <Button
              type="button"
              variant="outline"
              onClick={() => onRewrite(updateFooter(site))}
            >
              {UI.footerButton}
            </Button>
          </div>
        </div>
      ) : null}
      {site.rewrite ? (
        <div className="grid gap-2">
          <h3 className="m-0 text-base font-semibold">{UI.reviewsTitle}</h3>
          <p className="m-0 text-muted-foreground">{UI.reviewsHint}</p>
          <div>
            <Button
              type="button"
              variant="outline"
              onClick={() => onRewrite(updateReviewsRequest(site))}
            >
              {UI.reviewsButton}
            </Button>
          </div>
        </div>
      ) : null}
      {site.rewrite ? (
        <div className="grid gap-2">
          <h3 className="m-0 text-base font-semibold">{UI.photosTitle}</h3>
          <p className="m-0 text-muted-foreground">{UI.photosHint}</p>
          <div>
            <Button
              type="button"
              variant="outline"
              onClick={() => onRewrite(updatePhotosRequest(site))}
            >
              {UI.photosButton}
            </Button>
          </div>
        </div>
      ) : null}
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
    <Card
      role="group"
      aria-labelledby="g-confirm"
      size="sm"
      className="w-full ring-primary"
    >
      <CardContent className="grid justify-items-start gap-3">
        <h3
          id="g-confirm"
          ref={headingRef}
          tabIndex={-1}
          className="m-0 text-base font-semibold outline-none"
        >
          {UI.confirmAllTitle}
        </h3>
        <p className="m-0">{UI.confirmAllBody}</p>
        {site.rewrite ? <RewriteLists summary={site.rewrite} /> : null}
        <div className={BUTTONS}>
          <Button type="button" onClick={() => onConfirm(rewriteSite(site))}>
            {UI.confirmAll}
          </Button>
          <Button type="button" variant="outline" onClick={onCancel}>
            {UI.cancel}
          </Button>
        </div>
      </CardContent>
    </Card>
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
    <div className="grid gap-3 justify-self-stretch">
      {groups.map((group) => (
        <section key={group.title} aria-label={group.title}>
          <h4 className="m-0 text-base font-semibold">{group.title}</h4>
          <ul className="mt-1 mb-0 list-disc pl-5">
            {group.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
