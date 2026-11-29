"use client";

import type { MouseEvent } from "react";
import styles from "./editor.module.css";
import { UI } from "./strings";

/**
 * Where the editor can lead (P5.1a). All of it comes from the host, so the
 * editor knows no routes and no sign-in: a host with no session (the fixed
 * example) passes nothing and the editor shows nothing.
 */
export interface SiteLinksHost {
  /** The screen where the site's answers are edited. */
  answersHref: string;
  /** The person's account page. */
  accountHref: string;
  /** Ends the session (a server action of the host). */
  signOut: () => void | Promise<void>;
}

/** What the person is told after a refused move. */
export type LeaveProblem = "draft-not-kept" | null;

interface Props {
  host: SiteLinksHost;
  /** There are changes that are not a saved version. */
  unsaved: boolean;
  /** Writes the draft now, not after the autosave pause. `true` when it is kept. */
  keepDraft: () => boolean;
  problem: LeaveProblem;
  onProblem: (problem: LeaveProblem) => void;
}

/**
 * Links to the answers screen and the account, and Sign out. It sits after the
 * skip link, so that link stays the first Tab stop. Work is never dropped
 * silently: before any move the draft is written at once (the autosave waits
 * a moment), the person is told that it is kept, and if it cannot be kept the
 * move does not happen and they are told to save a version first.
 */
export function SiteLinks({
  host,
  unsaved,
  keepDraft,
  problem,
  onProblem,
}: Props) {
  /** Runs before every move; `false` means stay here. */
  const beforeLeaving = () => {
    if (!unsaved) return true;
    const ok = keepDraft();
    onProblem(ok ? null : "draft-not-kept");
    return ok;
  };
  const onLink = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!beforeLeaving()) event.preventDefault();
  };
  return (
    <nav aria-label={UI.site.nav} className={styles.siteLinks}>
      <ul className={styles.siteLinkList}>
        <li>
          <a
            className={styles.siteLink}
            href={host.answersHref}
            onClick={onLink}
          >
            {UI.site.answers}
          </a>
        </li>
        <li>
          <a
            className={styles.siteLink}
            href={host.accountHref}
            onClick={onLink}
          >
            {UI.site.account}
          </a>
        </li>
        <li>
          <form
            action={async () => {
              if (beforeLeaving()) await host.signOut();
            }}
          >
            <button type="submit" className={styles.siteLink}>
              {UI.site.signOut}
            </button>
          </form>
        </li>
      </ul>
      {problem === "draft-not-kept" ? (
        <p role="alert" className={styles.siteLinkNote}>
          {UI.site.notKept}
        </p>
      ) : unsaved ? (
        <p className={styles.siteLinkNote}>{UI.site.keptOnLeave}</p>
      ) : null}
    </nav>
  );
}
