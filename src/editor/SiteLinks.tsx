"use client";

import { useEffect, useRef, type MouseEvent } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ACTION, HELP } from "./editor-ui";
import { UI } from "./strings";

/**
 * Where the editor can lead (P5.1a). It comes from the host, so the editor
 * knows no routes and no sign-in: a host with no session (the fixed example)
 * passes nothing and the editor shows nothing. The account and Sign out are in
 * the host's own header, outside the editor.
 */
export interface SiteLinksHost {
  /** The screen where the site's answers are edited. */
  answersHref: string;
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
  /** Where the shell's grid places it (UI4.7c: placement stays in the shell's CSS). */
  className?: string;
}

/**
 * The link to the answers screen. It sits after the skip link, so that link
 * stays the editor's first Tab stop. Work is never dropped silently: before
 * any move, through this link or through a link or submit button outside the
 * editor (the host's header: its links and Sign out), the draft is written at
 * once (the autosave waits a moment), the person is told that it is kept, and
 * if it cannot be kept the move does not happen and they are told to save a
 * version first.
 */
export function SiteLinks({
  host,
  unsaved,
  keepDraft,
  problem,
  onProblem,
  className,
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

  // Moves that start outside the editor (the host's header). Read through a
  // ref so the listener is added once and always sees the current state.
  const leaving = useRef(beforeLeaving);
  useEffect(() => {
    leaving.current = beforeLeaving;
  });
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const editor = navRef.current?.closest("main");
    if (!editor) return;
    const onClick = (event: globalThis.MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      if (editor.contains(event.target)) return;
      const mover = event.target.closest(
        'a[href]:not([href^="#"]), button[type="submit"], input[type="submit"]',
      );
      if (mover && !leaving.current()) event.preventDefault();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  return (
    <nav
      ref={navRef}
      aria-label={UI.site.nav}
      className={cn("grid gap-2", className)}
    >
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        <li>
          <Button
            variant="outline"
            className={`${ACTION} underline`}
            render={<a href={host.answersHref} onClick={onLink} />}
          >
            {UI.site.answers}
          </Button>
        </li>
      </ul>
      {problem === "draft-not-kept" ? (
        <p role="alert" className={HELP}>
          {UI.site.notKept}
        </p>
      ) : unsaved ? (
        <p className={HELP}>{UI.site.keptOnLeave}</p>
      ) : null}
    </nav>
  );
}
