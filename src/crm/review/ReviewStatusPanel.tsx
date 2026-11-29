"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import authStyles from "../auth/auth.module.css";
import type { ReviewOutcome, ReviewStatus } from "./review-state";
import { MAX_REVIEW_NOTE } from "./review-state-limits";
import { REVIEW, ROLE_LABEL } from "./strings";
import styles from "./review.module.css";

const T = REVIEW.states;

export interface ReviewStateActions {
  request: (request: unknown) => Promise<ReviewOutcome>;
  decide: (request: unknown) => Promise<ReviewOutcome>;
}

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

/** Where the review of the latest version stands, what the person may do about it, and the steps so far (P6.4). */
export function ReviewStatusPanel({
  projectId,
  siteId,
  status,
  shownVersion,
  canRequest,
  viewerId,
  actions,
}: {
  projectId: string;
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
  const [changes, setChanges] = useState("");
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const { state, latestVersion: latest } = status;

  function run(job: () => Promise<ReviewOutcome>) {
    start(async () => {
      const out = await job();
      if (out.ok) {
        setError(null);
        setAskNote("");
        setChanges("");
        router.refresh();
      } else {
        setError(T.failure[out.code]);
      }
    });
  }
  const base = { projectId, siteId, version: latest };

  return (
    <section aria-labelledby={`${id}-h`} className={styles.panel}>
      <h2 id={`${id}-h`} className={styles.heading}>
        {T.heading}
      </h2>
      <p className={styles.stateLine} data-state={state}>
        <strong>
          {state === "none"
            ? T.none(latest)
            : state === "requested"
              ? T.requested(latest)
              : state === "approved"
                ? T.approved(latest)
                : T.changes(latest)}
        </strong>
      </p>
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
      {state === "none" && !canRequest ? (
        <p className={authStyles.hint}>{T.wait}</p>
      ) : null}

      {state === "requested" ? (
        <div className={styles.decide}>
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
          <form
            className={authStyles.form}
            onSubmit={(event) => {
              event.preventDefault();
              run(() =>
                actions.decide({
                  ...base,
                  decision: "changes_requested",
                  note: changes,
                }),
              );
            }}
          >
            <div className={authStyles.field}>
              <label htmlFor={`${id}-changes`} className={authStyles.label}>
                {T.changesLabel}
              </label>
              <textarea
                id={`${id}-changes`}
                className={authStyles.control}
                rows={3}
                maxLength={MAX_REVIEW_NOTE}
                required
                aria-describedby={`${id}-hint`}
                value={changes}
                onChange={(e) => setChanges(e.target.value)}
              />
              <p id={`${id}-hint`} className={authStyles.hint}>
                {T.changesHint}
              </p>
            </div>
            <button
              type="submit"
              className={authStyles.secondaryButton}
              disabled={pending || changes.trim() === ""}
            >
              {T.changes_button}
            </button>
          </form>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className={authStyles.error}>
          {error}
        </p>
      ) : null}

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
                <p className={styles.meta}>
                  <strong>{T.kind[step.kind]}</strong>
                  {" · "}
                  {step.actorId === viewerId ? `${role} (${REVIEW.you})` : role}
                  {" · "}
                  {T.onVersion(step.version)}
                  {" · "}
                  <time dateTime={step.createdAt}>
                    {dateFormat.format(new Date(step.createdAt))} UTC
                  </time>
                </p>
                {step.note ? <p className={styles.body}>{step.note}</p> : null}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
