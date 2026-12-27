"use client";

import { useState, type ReactNode, type Ref } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface FoldPanelProps {
  /** `nav` for the page list; every other panel is a `section`. */
  as?: "section" | "nav";
  headingId: string;
  heading: ReactNode;
  children: ReactNode;
  rootRef?: Ref<HTMLElement>;
  headingRef?: Ref<HTMLHeadingElement>;
  /** -1 when something moves focus to the heading. */
  headingTabIndex?: number;
  /** When this changes, a closed panel opens again (a new section chosen). */
  openKey?: unknown;
  compactHeading?: boolean;
}

/**
 * An editor panel a person can close to its heading with the chevron beside
 * it, to see the other panels, and open again the same way. Closed, the body
 * stays mounted but `hidden`, so half-typed fields keep their text. The
 * chevron has no words of its own: it is named by the heading and says open
 * or closed with `aria-expanded`.
 */
export function FoldPanel({
  as: Tag = "section",
  headingId,
  heading,
  children,
  rootRef,
  headingRef,
  headingTabIndex,
  openKey,
  compactHeading = false,
}: FoldPanelProps) {
  const [open, setOpen] = useState(true);
  const [seenKey, setSeenKey] = useState(openKey);
  if (seenKey !== openKey) {
    setSeenKey(openKey);
    setOpen(true);
  }
  const bodyId = `${headingId}-body`;

  return (
    <Tag
      ref={rootRef as Ref<HTMLElement>}
      aria-labelledby={headingId}
      className="grid min-w-0 content-start gap-2"
    >
      <div
        className={cn(
          "flex items-center gap-2",
          compactHeading ? "justify-start" : "justify-between",
        )}
      >
        <h2
          id={headingId}
          ref={headingRef}
          tabIndex={headingTabIndex}
          className="m-0 font-heading text-lg leading-snug [overflow-wrap:anywhere] focus:outline-none"
        >
          {heading}
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="flex-none"
          aria-labelledby={headingId}
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((was) => !was)}
        >
          <svg
            aria-hidden="true"
            focusable="false"
            viewBox="0 0 16 16"
            width="16"
            height="16"
            className="transition-transform group-aria-[expanded=false]/button:-rotate-90 motion-reduce:transition-none"
          >
            <path
              d="M4 6l4 4 4-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </Button>
      </div>
      <div
        id={bodyId}
        hidden={!open}
        className="grid min-w-0 content-start gap-2 [&[hidden]]:hidden"
      >
        {children}
      </div>
    </Tag>
  );
}
