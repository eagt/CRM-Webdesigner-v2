"use client";

import { useMemo, useRef, useState } from "react";
import type { ClientSubmitOutcome } from "@/crm/client-questionnaire";
import type { QuestionnaireAnswers } from "@/spec";
import { answersToDraft } from "./draft";
import { logoHostFor, type PrepareUpload } from "./logo-browser";
import { Questionnaire } from "./Questionnaire";
import styles from "./questionnaire.module.css";

/** What a client is told when sending did not work, in plain words. */
export const CLIENT_PROBLEM = {
  invalid: "Some answers are not valid. Go back and check them.",
  not_allowed:
    "You are not allowed to send answers for this project. Ask the person who invited you.",
  not_found: "This project could not be found. Ask the person who invited you.",
  already_done: "Your answers for this project were already sent. Thank you.",
  failed: "Your answers could not be sent. Nothing was lost: try again.",
} as const;

type Send = (request: {
  projectId: string;
  answers: QuestionnaireAnswers;
}) => Promise<ClientSubmitOutcome>;

/**
 * The questionnaire for a client (P5.9): the same questions, and when the last
 * one is answered the answers are SENT to the team, not turned into a site by
 * the AI. Nothing here calls an AI; the team writes the site later. A failed
 * send keeps the answers and offers to try again.
 */
export function ClientQuestionnaire({
  projectId,
  send,
  prepareUpload,
}: {
  projectId: string;
  send: Send;
  /** The server step that prepares a logo upload (P3.14); absent: no upload. */
  prepareUpload?: PrepareUpload;
}) {
  const logoHost = useMemo(() => logoHostFor(prepareUpload), [prepareUpload]);
  const [answers, setAnswers] = useState<QuestionnaireAnswers | null>(null);
  // The answers being changed after "Go back": the form starts from them.
  const [edited, setEdited] = useState<QuestionnaireAnswers | null>(null);
  const [state, setState] = useState<
    | { kind: "idle" }
    | { kind: "sending" }
    | { kind: "done" }
    | { kind: "problem"; code: keyof typeof CLIENT_PROBLEM }
  >({ kind: "idle" });
  const heading = useRef<HTMLHeadingElement>(null);

  const submit = async (value: QuestionnaireAnswers) => {
    setState({ kind: "sending" });
    const outcome = await send({ projectId, answers: value }).catch(
      (): ClientSubmitOutcome => ({ ok: false, code: "failed" }),
    );
    setState(
      outcome.ok || outcome.code === "already_done"
        ? { kind: "done" }
        : { kind: "problem", code: outcome.code },
    );
    requestAnimationFrame(() => heading.current?.focus());
  };

  if (answers && state.kind === "done") {
    return (
      <section aria-labelledby="client-done">
        <h2 id="client-done" ref={heading} tabIndex={-1}>
          Thank you
        </h2>
        <p>
          Your answers were sent to the team. They will take it from here, and
          you do not need to do anything else. You can close this page.
        </p>
      </section>
    );
  }
  if (state.kind === "done") {
    // Opened again after it was done.
    return (
      <section aria-labelledby="client-done">
        <h2 id="client-done">Thank you</h2>
        <p>{CLIENT_PROBLEM.already_done}</p>
      </section>
    );
  }
  if (answers) {
    return (
      <section aria-labelledby="client-send" className={styles.panel}>
        <h2 id="client-send" ref={heading} tabIndex={-1}>
          {state.kind === "sending"
            ? "Sending your answers…"
            : "Send your answers"}
        </h2>
        {state.kind === "problem" ? (
          <p role="alert" className={styles.error}>
            {CLIENT_PROBLEM[state.code]}
          </p>
        ) : null}
        <p>
          That was the last question. Sending gives your answers to the team.
        </p>
        <button
          type="button"
          className={styles.primaryButton}
          disabled={state.kind === "sending"}
          onClick={() => void submit(answers)}
        >
          {state.kind === "problem" ? "Send Again" : "Send My Answers"}
        </button>
        <button
          type="button"
          className={styles.secondaryButton}
          disabled={state.kind === "sending"}
          onClick={() => {
            setState({ kind: "idle" });
            setEdited(answers);
            setAnswers(null);
          }}
        >
          Go Back and Change an Answer
        </button>
      </section>
    );
  }
  return (
    <Questionnaire
      key={edited ? "edit" : "new"}
      {...(edited ? { initialDraft: answersToDraft(edited) } : {})}
      onComplete={setAnswers}
      logoHost={logoHost}
    />
  );
}
