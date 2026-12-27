"use client";

import { useId } from "react";
import type { CommentThread } from "@/crm/review/comments";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { UI } from "./strings";

/**
 * The open comments of the review, in the editor (agency only): a heading and
 * a row of numbered buttons. Choosing a number is the host's to act on: it
 * selects the section, marks the words and opens the comment box on the page
 * under them (`CommentCard`). The box is not in this strip.
 */
export function CommentsStrip({
  threads,
  numbers,
  activeId,
  onPick,
  className,
}: {
  /** Where the strip sits in the editor's grid (the shell's own layout class). */
  className?: string;
  /** The open comments still to show. */
  threads: readonly CommentThread[];
  numbers: ReadonlyMap<string, number>;
  activeId: string | null;
  onPick: (thread: CommentThread) => void;
}) {
  const ids = useId();
  if (threads.length === 0) return null;
  return (
    <Card
      size="sm"
      className={cn("gap-3 px-3", className)}
      aria-labelledby={`${ids}-h`}
      role="region"
    >
      <div className="flex flex-wrap items-baseline gap-3">
        <h2 id={`${ids}-h`} className="m-0 font-heading text-lg leading-snug">
          {UI.comments.heading}
        </h2>
        <span className="text-sm text-muted-foreground">
          {UI.comments.open(threads.length)}
        </span>
      </div>
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0" role="list">
        {threads.map((thread) => (
          <li key={thread.id}>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:inset-ring-2 aria-pressed:inset-ring-ring"
              aria-pressed={thread.id === activeId}
              onClick={() => onPick(thread)}
            >
              {numbers.get(thread.id)}
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
