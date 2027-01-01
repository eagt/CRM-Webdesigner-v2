"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { SectionTitle } from "@/crm/PageFrame";
import {
  QUESTIONNAIRE_STEPS,
  type QuestionnaireAnswers,
  type QuestionnaireStep,
} from "@/spec";
import {
  draftToAnswers,
  emptyDraft,
  validateStep,
  type FieldErrors,
  type QuestionnaireDraft,
} from "./draft";
import { controlId } from "./fields";
import type { LogoHost } from "./logo";
import type { PhotoHost } from "./photo";
import {
  AudienceStep,
  BrandStep,
  BusinessStep,
  PagesStep,
  ProofStep,
  ReviewStep,
  ServicesStep,
  ToneStep,
} from "./steps";
import { fieldLabel, STEP_INTRO, STEP_LABELS, UI } from "./strings";

type Position = QuestionnaireStep | "review";
const POSITIONS: readonly Position[] = [...QUESTIONNAIRE_STEPS, "review"];

export interface QuestionnaireProps {
  /** Called once with the complete, validated answers when the person finishes. */
  onComplete: (answers: QuestionnaireAnswers) => void;
  /** Start from existing answers (a draft), instead of an empty form. */
  initialDraft?: QuestionnaireDraft;
  /** The review step's button text (P4.11 says "Save answers" when editing a stored site). */
  submitLabel?: string;
  /**
   * How a logo is uploaded (P3.14). Without it the Brand Style step says
   * uploading is not available and to ask the team.
   */
  logoHost?: LogoHost | null;
  /**
   * How a photo is uploaded on the Proof and Photos step (P3.25b). Without it
   * the step says uploading is not available and to ask the team.
   */
  photoHost?: PhotoHost | null;
}

/**
 * The questionnaire (P3.1): seven steps (P3.25a added Proof and Photos) and a review. Each step is checked with
 * its schema from `@/spec` when the person moves forward; going back never
 * blocks. A step already reached can be opened again from the progress list,
 * also one ahead of the current step (checked on the way). After a failed check an error summary takes focus and links to the
 * fields; after a move the step heading takes focus, so a screen reader hears
 * where it is. Nothing is stored here: the answers leave through `onComplete`
 * (saving is P3.2).
 */
export function Questionnaire({
  onComplete,
  initialDraft,
  submitLabel,
  logoHost = null,
  photoHost = null,
}: QuestionnaireProps) {
  const [draft, setDraft] = useState<QuestionnaireDraft>(
    () => initialDraft ?? emptyDraft(),
  );
  const [index, setIndex] = useState(0);
  // The furthest step reached by moving forward (each step passed its check).
  // Every step up to it can be opened again from the progress list. Saved
  // answers are complete, so a form that starts from them has reached every
  // step; a jump still checks the steps it passes.
  const [furthest, setFurthest] = useState(
    initialDraft ? POSITIONS.length - 1 : 0,
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const position = POSITIONS[index] ?? "business";

  const headingRef = useRef<HTMLHeadingElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const [summaryToken, setSummaryToken] = useState(0);

  useEffect(() => {
    if (moved.current) headingRef.current?.focus();
  }, [index]);
  useEffect(() => {
    if (summaryToken > 0) summaryRef.current?.focus();
  }, [summaryToken]);

  // One history entry per step reached going forward (also through a jump), so
  // the browser's Back button walks back through the steps one at a time. The answers live in
  // `draft`, which is not touched by a move, so they are kept.
  useEffect(() => {
    window.history.replaceState({ ...window.history.state, qStep: 0 }, "");
    function onPop(event: PopStateEvent) {
      const step = (event.state as { qStep?: unknown } | null)?.qStep;
      if (typeof step !== "number") return;
      moved.current = true;
      setErrors({});
      setIndex(Math.min(Math.max(step, 0), POSITIONS.length - 1));
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function go(next: number) {
    if (next === index) return;
    if (next > index) {
      // One entry per step passed, also when a jump skips some, so the
      // history stays as deep as the step number.
      for (let step = index + 1; step <= next; step += 1) {
        window.history.pushState({ ...window.history.state, qStep: step }, "");
      }
    } else {
      // Backwards: also step back through the history entries, so the
      // browser's Back and Forward stay in line with the screen. The popstate
      // that follows sets the same step again, which changes nothing.
      window.history.go(next - index);
    }
    moved.current = true;
    setErrors({});
    setIndex(next);
    setFurthest((value) => Math.max(value, next));
  }

  /**
   * A step in the progress list. Going back never blocks. Going forward
   * checks the current step and every step in between, and stops on the first
   * one that is not valid, showing its errors. The answers are in `draft`,
   * which a move does not touch, so they are kept.
   */
  function jump(target: number) {
    if (target <= index) return go(target);
    for (let i = index; i < target; i += 1) {
      const step = POSITIONS[i];
      if (!step || step === "review") continue;
      const result = validateStep(step, draft);
      if (result.ok) continue;
      go(i);
      return fail(result.errors);
    }
    go(target);
  }

  function fail(found: FieldErrors) {
    setErrors(found);
    setSummaryToken((token) => token + 1);
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (position !== "review") {
      const result = validateStep(position, draft);
      if (!result.ok) return fail(result.errors);
      return go(index + 1);
    }
    // Every step passed to get here, so the answers are complete.
    const result = draftToAnswers(draft);
    if (result.ok) onComplete(result.answers);
  }

  const reviewed = position === "review" ? draftToAnswers(draft) : null;
  const errorList = Object.entries(errors);
  const total = POSITIONS.length;

  function stepBody(): ReactNode {
    switch (position) {
      case "business":
        return (
          <BusinessStep
            value={draft.business}
            onChange={(business) => setDraft({ ...draft, business })}
            errors={errors}
          />
        );
      case "services":
        return (
          <ServicesStep
            value={draft.services}
            onChange={(services) => setDraft({ ...draft, services })}
            errors={errors}
          />
        );
      case "audience":
        return (
          <AudienceStep
            value={draft.audience}
            onChange={(audience) => setDraft({ ...draft, audience })}
            errors={errors}
          />
        );
      case "tone":
        return (
          <ToneStep
            value={draft.tone}
            onChange={(tone) => setDraft({ ...draft, tone })}
            errors={errors}
          />
        );
      case "pages":
        return (
          <PagesStep
            value={draft.pages}
            onChange={(pages) => setDraft({ ...draft, pages })}
            errors={errors}
          />
        );
      case "proof":
        return (
          <ProofStep
            value={draft.proof}
            onChange={(proof) => setDraft({ ...draft, proof })}
            errors={errors}
            photoHost={photoHost}
          />
        );
      case "brand":
        return (
          <BrandStep
            value={draft.brand}
            onChange={(brand) => setDraft({ ...draft, brand })}
            errors={errors}
            logoHost={logoHost}
          />
        );
      case "review":
        // The review is only reached through steps that passed.
        if (!reviewed?.ok) return null;
        return (
          <ReviewStep
            answers={reviewed.answers}
            onEdit={(step) => go(QUESTIONNAIRE_STEPS.indexOf(step))}
          />
        );
    }
  }

  return (
    <div className="grid gap-6">
      <nav aria-label={UI.progressLabel}>
        <ol className="m-0 flex list-none flex-wrap gap-2 p-0 lg:gap-4">
          {POSITIONS.map((item, i) => {
            const circle =
              "grid size-8 shrink-0 place-items-center rounded-full border-2 border-border bg-card text-sm font-bold group-data-[state=current]/step:border-primary group-data-[state=current]/step:bg-primary group-data-[state=current]/step:text-primary-foreground group-data-[state=done]/step:border-primary group-data-[state=done]/step:text-primary";
            // Numbers only on small screens; the labels show from 1024px.
            const label =
              "sr-only lg:not-sr-only group-data-[state=current]/step:not-sr-only";
            return (
              <li
                key={item}
                data-slot="progress-item"
                className="group/step flex items-center gap-2 text-sm text-muted-foreground data-[state=current]:font-bold data-[state=current]:text-foreground"
                data-state={
                  i === index ? "current" : i <= furthest ? "done" : "todo"
                }
                aria-current={i === index ? "step" : undefined}
              >
                {i !== index && i <= furthest ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-auto min-h-9 gap-2 rounded-xl px-1 py-0.5 whitespace-normal text-inherit"
                    onClick={() => jump(i)}
                  >
                    <span className={circle} aria-hidden="true">
                      {i + 1}
                    </span>
                    <span className={label}>
                      {STEP_LABELS[item]}{" "}
                      <span className="sr-only">({UI.stepDone})</span>
                    </span>
                  </Button>
                ) : (
                  <>
                    <span className={circle} aria-hidden="true">
                      {i + 1}
                    </span>
                    <span className={label}>{STEP_LABELS[item]}</span>
                  </>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      <form
        className="grid gap-4"
        noValidate
        onSubmit={onSubmit}
        aria-labelledby="q-step-heading"
      >
        <p className="m-0 text-sm text-muted-foreground">
          {UI.stepOf(index + 1, total)}
        </p>
        <SectionTitle
          id="q-step-heading"
          ref={headingRef}
          tabIndex={-1}
          className="text-xl outline-none"
        >
          {STEP_LABELS[position]}
        </SectionTitle>
        <p className="m-0 text-muted-foreground">{STEP_INTRO[position]}</p>

        {errorList.length > 0 ? (
          <Alert
            ref={summaryRef}
            tabIndex={-1}
            variant="destructive"
            className="outline-none focus:ring-[3px] focus:ring-ring/50"
          >
            <p className="m-0 font-medium">
              {UI.errorSummaryTitle(errorList.length)}
            </p>
            <ul className="m-0 flex list-disc flex-col gap-2 pl-5">
              {errorList.map(([key, message]) => (
                <li key={key}>
                  <a
                    href={`#${controlId(key)}`}
                    className="block py-1 underline underline-offset-4"
                    onClick={(event) => {
                      event.preventDefault();
                      document.getElementById(controlId(key))?.focus();
                    }}
                  >
                    <span className="block font-medium">{fieldLabel(key)}</span>
                    <span>{message}</span>
                  </a>
                </li>
              ))}
            </ul>
          </Alert>
        ) : null}

        <div className="grid gap-6">{stepBody()}</div>

        <div className="flex flex-wrap justify-between gap-3 border-t border-border pt-4">
          {index > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={() => go(index - 1)}
            >
              {UI.back}
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" size="lg">
            {position === "review"
              ? (submitLabel ?? UI.finish)
              : index === POSITIONS.length - 2
                ? UI.review
                : UI.next}
          </Button>
        </div>
      </form>
    </div>
  );
}
