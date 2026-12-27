"use client";

import { Button } from "@/components/ui/button";
import { HELP, UNAVAILABLE } from "./editor-ui";
import { LIBRARY_TYPES, type LibraryType } from "./section-starter";
import { SECTION_TYPE_LABEL, UI } from "./strings";

export interface SectionLibraryProps {
  /** Whether the page may take this type now (a page has one footer). */
  canAdd: (type: LibraryType) => boolean;
  onAdd: (type: LibraryType) => void;
}

/**
 * The section library: one button for every type that has a design. A type
 * the page cannot take (a second footer) is `aria-disabled` and says why, so
 * the button keeps focus and a screen reader can still find it.
 */
export function SectionLibrary({ canAdd, onAdd }: SectionLibraryProps) {
  return (
    <div className="grid gap-2">
      <h3 className="m-0 mt-2 font-heading text-base font-semibold">
        {UI.libraryHeading}
      </h3>
      <p className={HELP}>{UI.libraryHelp}</p>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
        {LIBRARY_TYPES.map((type) => {
          const allowed = canAdd(type);
          return (
            <div key={type} className="grid gap-1">
              <Button
                type="button"
                variant="outline"
                className={`h-auto min-h-9 justify-start whitespace-normal rounded-xl py-1 text-start ${UNAVAILABLE}`}
                aria-disabled={allowed ? undefined : "true"}
                aria-describedby={allowed ? undefined : `why-${type}`}
                onClick={() => {
                  if (allowed) onAdd(type);
                }}
              >
                {UI.addName(SECTION_TYPE_LABEL[type])}
              </Button>
              {allowed ? null : (
                <span id={`why-${type}`} className={HELP}>
                  {UI.addFooterTaken}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
