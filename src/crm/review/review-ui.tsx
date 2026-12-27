import type * as React from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * What the review screens share (UI4.6): the classes of a card list and of the
 * small texts, the tone colours and the thread card. Tokens only. Success,
 * warning and error use the `--crm-color-*` status tokens (UI5.1 kept them: they have no shadcn tone yet).
 */

/** A grid of cards: as many columns as fit, never wider than the screen (320px). */
export const CARD_LIST =
  "m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),22rem))] items-start gap-3 p-0";

/** Day, version, who and where: the small grey lines of a card. */
export const META =
  "m-0 text-sm text-muted-foreground [overflow-wrap:anywhere]";

/** What a person wrote: line breaks kept, long words broken. */
export const BODY = "m-0 whitespace-pre-wrap [overflow-wrap:anywhere]";

/** A hint or a line of advice under a heading. */
export const HINT = "m-0 text-sm text-muted-foreground";

/** The quoted words of a comment. */
export const QUOTE =
  "m-0 border-s-[3px] border-primary px-3 [overflow-wrap:anywhere]";

/** A heading of a part of a panel (under the panel's own h2). */
export const SUBTITLE = "m-0 mt-2 font-heading text-base font-semibold";

/** A panel: its heading, its hint and its content, one under the other. */
export const PANEL = "mt-4 grid gap-3";

export const TONE = {
  success:
    "border-[var(--crm-color-success)] bg-[var(--crm-color-success-bg)] text-[var(--crm-color-success)]",
  warning:
    "border-[var(--crm-color-warning)] bg-[var(--crm-color-warning-bg)] text-[var(--crm-color-warning)]",
  error:
    "border-[var(--crm-color-error)] bg-[var(--crm-color-error-bg)] text-[var(--crm-color-error)]",
} as const;

/**
 * One card in a list: a list item (it keeps `aria-current` and `data-resolved`)
 * holding a Card. The open one has a primary ring; a resolved one is muted.
 */
export function ReviewCard({
  className,
  children,
  ...props
}: React.ComponentProps<"li">) {
  return (
    <li {...props} className={cn("group/thread min-w-0", className)}>
      <Card
        size="sm"
        className="gap-2 px-4 [overflow-wrap:anywhere] group-aria-[current=true]/thread:ring-2 group-aria-[current=true]/thread:ring-primary group-data-[resolved]/thread:bg-muted"
      >
        {children}
      </Card>
    </li>
  );
}

/** The line that opens or closes a `<details>`: a full-height target with a visible focus ring. */
export const SUMMARY =
  "flex min-h-9 cursor-pointer items-center rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

/**
 * The comment box and the two buttons beside highlighted words (X.25 Part B).
 * A phone shows a sheet fixed to the bottom; from tablet up (`md`, 48rem) it
 * sits beside what was picked (`--box-left` and `--box-top` are set from where
 * the click or the words were).
 */
export const FLOATING =
  "fixed inset-x-0 bottom-0 z-20 grid grid-cols-[minmax(0,1fr)] max-h-[70vh] gap-3 overflow-y-auto border-t-2 border-primary bg-card p-3 text-card-foreground md:absolute md:inset-x-auto md:top-[var(--box-top,0.75rem)] md:bottom-auto md:left-[var(--box-left,0.75rem)] md:max-h-none md:w-[min(20rem,100%)] md:overflow-visible md:rounded-lg md:border-2";
