"use client";

import { useMemo, useRef, useState } from "react";
import type { ClientSubmitOutcome } from "@/crm/client-questionnaire";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SectionTitle } from "@/crm/PageFrame";
import type { QuestionnaireAnswers } from "@/spec";
import { answersToDraft } from "./draft";
import {
  logoHostFor,
  type PrepareUpload,
  type VerifyUpload,
} from "./logo-browser";
import { photoHostFor } from "./photo-browser";
import { Questionnaire } from "./Questionnaire";
import { CLIENT_PROBLEM, clientStrings as t } from "./strings";

/** Re-exported: the words live in `strings.ts` so a server page can read them. */
export { CLIENT_PROBLEM };

type Send = (request: {
  companyId: string;
  answers: QuestionnaireAnswers;
}) => Promise<ClientSubmitOutcome>;

/**
 * The questionnaire for a client (P5.9): the same questions, and when the last
 * one is answered the answers are SENT to the team, not turned into a site by
 * the AI. Nothing here calls an AI; the team writes the site later. A failed
 * send keeps the answers and offers to try again.
 */
export function ClientQuestionnaire({
  companyId,
  send,
  prepareUpload,
  verifyUpload,
  preparePhoto,
  verifyPhoto,
}: {
  companyId: string;
  send: Send;
  /** The server step that prepares a logo upload (P3.14); absent: no upload. */
  prepareUpload?: PrepareUpload;
  /** The server step that reads the stored logo back (X.32). */
  verifyUpload?: VerifyUpload;
  /**
   * The same two steps for a client's photos (P3.25b). Absent: the logo's
   * steps are used (the team's own upload).
   */
  preparePhoto?: PrepareUpload;
  verifyPhoto?: VerifyUpload;
}) {
  const logoHost = useMemo(
    () => logoHostFor(prepareUpload, verifyUpload),
    [prepareUpload, verifyUpload],
  );
  const photoHost = useMemo(
    () =>
      photoHostFor(preparePhoto ?? prepareUpload, verifyPhoto ?? verifyUpload),
    [preparePhoto, verifyPhoto, prepareUpload, verifyUpload],
  );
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
    const outcome = await send({ companyId, answers: value }).catch(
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
      <Card>
        <CardContent>
          <section
            aria-labelledby="client-done"
            className="flex flex-col gap-3"
          >
            <SectionTitle
              id="client-done"
              ref={heading}
              tabIndex={-1}
              className="outline-none"
            >
              {t.thanks.title}
            </SectionTitle>
            <p className="m-0">{t.thanks.body}</p>
          </section>
        </CardContent>
      </Card>
    );
  }
  if (state.kind === "done") {
    // Opened again after it was done.
    return (
      <Card>
        <CardContent>
          <section
            aria-labelledby="client-done"
            className="flex flex-col gap-3"
          >
            <SectionTitle id="client-done">{t.thanks.title}</SectionTitle>
            <p className="m-0">{CLIENT_PROBLEM.already_done}</p>
          </section>
        </CardContent>
      </Card>
    );
  }
  if (answers) {
    return (
      <Card>
        <CardContent>
          <section
            aria-labelledby="client-send"
            className="flex flex-col items-start gap-4"
          >
            <SectionTitle
              id="client-send"
              ref={heading}
              tabIndex={-1}
              className="outline-none"
            >
              {state.kind === "sending" ? t.send.sending : t.send.title}
            </SectionTitle>
            {state.kind === "problem" ? (
              <Alert variant="destructive">{CLIENT_PROBLEM[state.code]}</Alert>
            ) : null}
            <p className="m-0">{t.send.body}</p>
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                size="lg"
                disabled={state.kind === "sending"}
                onClick={() => void submit(answers)}
              >
                {state.kind === "problem" ? t.send.again : t.send.submit}
              </Button>
              <Button
                type="button"
                size="lg"
                variant="outline"
                disabled={state.kind === "sending"}
                onClick={() => {
                  setState({ kind: "idle" });
                  setEdited(answers);
                  setAnswers(null);
                }}
              >
                {t.send.back}
              </Button>
            </div>
          </section>
        </CardContent>
      </Card>
    );
  }
  return (
    <Questionnaire
      key={edited ? "edit" : "new"}
      {...(edited ? { initialDraft: answersToDraft(edited) } : {})}
      onComplete={setAnswers}
      logoHost={logoHost}
      photoHost={photoHost}
    />
  );
}
