"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { SectionTitle } from "../PageFrame";
import type { ReviewOutcome, ReviewStatus } from "./review-state";
import { MAX_REVIEW_NOTE } from "./review-state-limits";
import { NOTES_BOX_ID, REVIEW, ROLE_LABEL } from "./strings";
import { CardHead } from "./CardHead";
import { FormMessage, useFormMessage } from "./FormMessage";
import {
  BODY,
  CARD_LIST,
  HINT,
  PANEL,
  ReviewCard,
  SUBTITLE,
  TONE,
} from "./review-ui";

const T = REVIEW.states;

/** The pill: awaiting review is a warning, changes asked for an error, approved a success. */
const PILL_TONE = {
  requested: TONE.warning,
  changes_requested: TONE.error,
  approved: TONE.success,
  none: "",
} as const;

export interface ReviewStateActions {
  request: (request: unknown) => Promise<ReviewOutcome>;
  decide: (request: unknown) => Promise<ReviewOutcome>;
}

/** How often an open page asks the server whether the review moved (the other side may have decided). */
const LIVE_REFRESH_MS = 5000;

/** Where the review of the latest version stands, what the person may do about it, and the steps so far (P6.4). */
export function ReviewStatusPanel({
  companyId,
  siteId,
  status,
  shownVersion,
  canRequest,
  viewerId,
  actions,
}: {
  companyId: string;
  siteId: string;
  status: ReviewStatus;
  shownVersion: number;
  canRequest: boolean;
  viewerId: string;
  actions: ReviewStateActions;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [askNote, setAskNote] = useState("");
  const { message, show, close } = useFormMessage();
  const id = useId();
  const { state, latestVersion: latest } = status;

  // A decision is told once, as a message that closes by itself, whenever the
  // state changes (the pill keeps saying where the review stands). The team is
  // not told about the changes it was just sent: the client asked for them.
  useEffect(() => {
    if (state === "approved") show("status", T.approved(latest));
    else if (state === "changes_requested" && !canRequest)
      show("status", T.changes(latest));
  }, [state, latest, canRequest, show]);

  // The other side decides on its own screen. Ask the server again every few
  // seconds while this tab is showing, so the new state appears without a reload.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, LIVE_REFRESH_MS);
    return () => clearInterval(timer);
  }, [router]);

  function run(job: () => Promise<ReviewOutcome>) {
    start(async () => {
      const out = await job();
      if (out.ok) {
        close();
        setAskNote("");
        router.refresh();
      } else {
        show("error", T.failure[out.code]);
      }
    });
  }
  const base = { companyId, siteId, version: latest };

  return (
    <section aria-labelledby={`${id}-h`} className={PANEL}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <SectionTitle id={`${id}-h`}>{T.heading}</SectionTitle>
        {state === "none" ? null : (
          <Badge
            variant="outline"
            data-state={state}
            className={cn(
              "h-6 gap-2 px-3 text-sm font-bold before:size-2 before:rounded-full before:bg-current before:content-['']",
              PILL_TONE[state],
            )}
          >
            {state === "requested"
              ? T.pill(latest)
              : state === "approved"
                ? T.pillApproved(latest)
                : T.pillChanges(latest)}
          </Badge>
        )}
      </div>
      {state === "none" && canRequest ? (
        <Alert role="note" data-state={state} data-tone="neutral">
          <strong>{T.none(latest)}</strong>
        </Alert>
      ) : null}
      {shownVersion !== latest ? (
        <Alert role="note">{T.notLatest(shownVersion, latest)}</Alert>
      ) : null}

      {(state === "none" || state === "changes_requested") && canRequest ? (
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            run(() =>
              actions.request({ ...base, note: askNote.trim() || null }),
            );
          }}
        >
          <Field>
            <FieldLabel htmlFor={`${id}-ask`}>{T.askLabel}</FieldLabel>
            <Textarea
              id={`${id}-ask`}
              rows={2}
              maxLength={MAX_REVIEW_NOTE}
              value={askNote}
              onChange={(e) => setAskNote(e.target.value)}
            />
          </Field>
          <div>
            <Button type="submit" disabled={pending}>
              {pending ? T.sending : T.ask}
            </Button>
          </div>
        </form>
      ) : null}
      {state === "requested" && !canRequest ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={pending}
            onClick={() =>
              run(() => actions.decide({ ...base, decision: "approved" }))
            }
          >
            {T.approve}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() =>
              run(() =>
                actions.decide({
                  ...base,
                  decision: "changes_requested",
                  note: T.changesNote,
                }),
              )
            }
          >
            {T.sendChanges}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              const box = document.getElementById(NOTES_BOX_ID);
              box?.scrollIntoView?.({ block: "center" });
              box?.focus();
            }}
          >
            {T.extraComments}
          </Button>
        </div>
      ) : null}

      <FormMessage message={message} onClose={close} />

      <h3 className={SUBTITLE}>{T.history}</h3>
      {status.steps.length === 0 ? (
        <p className={HINT}>{T.noSteps}</p>
      ) : (
        <ol className={CARD_LIST}>
          {status.steps.map((step) => {
            const role = step.actorRole
              ? ROLE_LABEL[step.actorRole]
              : "Someone";
            return (
              <ReviewCard key={step.id}>
                <CardHead
                  createdAt={step.createdAt}
                  version={step.version}
                  label={T.kind[step.kind]}
                  who={
                    step.actorId === viewerId ? `${role} (${REVIEW.you})` : role
                  }
                />
                {step.note ? <p className={BODY}>{step.note}</p> : null}
              </ReviewCard>
            );
          })}
        </ol>
      )}
    </section>
  );
}
