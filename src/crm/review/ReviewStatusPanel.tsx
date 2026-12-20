"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import authStyles from "../auth/auth.module.css";
import type { ReviewOutcome, ReviewStatus } from "./review-state";
import { MAX_REVIEW_NOTE } from "./review-state-limits";
import { NOTES_BOX_ID, REVIEW, ROLE_LABEL } from "./strings";
import { CardHead } from "./CardHead";
import { FormMessage, useFormMessage } from "./FormMessage";
import styles from "./review.module.css";

const T = REVIEW.states;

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
    <section aria-labelledby={`${id}-h`} className={styles.panel}>
      <div className={styles.headWithPill}>
        <h2 id={`${id}-h`} className={styles.heading}>
          {T.heading}
        </h2>
        {state === "none" ? null : (
          <span className={styles.pill} data-state={state}>
            {state === "requested"
              ? T.pill(latest)
              : state === "approved"
                ? T.pillApproved(latest)
                : T.pillChanges(latest)}
          </span>
        )}
      </div>
      {state === "none" && canRequest ? (
        <p className={styles.stateLine} data-state={state} data-tone="neutral">
          <strong>{T.none(latest)}</strong>
        </p>
      ) : null}
      {shownVersion !== latest ? (
        <p className={authStyles.hint}>{T.notLatest(shownVersion, latest)}</p>
      ) : null}

      {(state === "none" || state === "changes_requested") && canRequest ? (
        <form
          className={authStyles.form}
          onSubmit={(event) => {
            event.preventDefault();
            run(() =>
              actions.request({ ...base, note: askNote.trim() || null }),
            );
          }}
        >
          <div className={authStyles.field}>
            <label htmlFor={`${id}-ask`} className={authStyles.label}>
              {T.askLabel}
            </label>
            <textarea
              id={`${id}-ask`}
              className={authStyles.control}
              rows={2}
              maxLength={MAX_REVIEW_NOTE}
              value={askNote}
              onChange={(e) => setAskNote(e.target.value)}
            />
          </div>
          <button
            type="submit"
            className={authStyles.primaryButton}
            disabled={pending}
          >
            {pending ? T.sending : T.ask}
          </button>
        </form>
      ) : null}
      {state === "requested" && !canRequest ? (
        <div className={styles.decideRow}>
          <button
            type="button"
            className={authStyles.primaryButton}
            disabled={pending}
            onClick={() =>
              run(() => actions.decide({ ...base, decision: "approved" }))
            }
          >
            {T.approve}
          </button>
          <button
            type="button"
            className={authStyles.secondaryButton}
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
          </button>
          <button
            type="button"
            className={authStyles.secondaryButton}
            onClick={() => {
              const box = document.getElementById(NOTES_BOX_ID);
              box?.scrollIntoView?.({ block: "center" });
              box?.focus();
            }}
          >
            {T.extraComments}
          </button>
        </div>
      ) : null}

      <FormMessage message={message} onClose={close} />

      <h3 className={styles.subheading}>{T.history}</h3>
      {status.steps.length === 0 ? (
        <p className={authStyles.hint}>{T.noSteps}</p>
      ) : (
        <ol className={styles.threads}>
          {status.steps.map((step) => {
            const role = step.actorRole
              ? ROLE_LABEL[step.actorRole]
              : "Someone";
            return (
              <li key={step.id} className={styles.thread}>
                <CardHead
                  createdAt={step.createdAt}
                  version={step.version}
                  label={T.kind[step.kind]}
                  who={
                    step.actorId === viewerId ? `${role} (${REVIEW.you})` : role
                  }
                />
                {step.note ? <p className={styles.body}>{step.note}</p> : null}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
