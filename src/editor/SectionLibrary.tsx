"use client";

import { LIBRARY_TYPES, type LibraryType } from "./section-starter";
import { SECTION_TYPE_LABEL, UI } from "./strings";
import styles from "./editor.module.css";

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
    <div className={styles.panel}>
      <h3 className={styles.subheading}>{UI.libraryHeading}</h3>
      <p className={styles.help}>{UI.libraryHelp}</p>
      <div className={styles.library}>
        {LIBRARY_TYPES.map((type) => {
          const allowed = canAdd(type);
          return (
            <div key={type} className={styles.libraryItem}>
              <button
                type="button"
                className={styles.add}
                aria-disabled={allowed ? undefined : "true"}
                aria-describedby={allowed ? undefined : `why-${type}`}
                onClick={() => {
                  if (allowed) onAdd(type);
                }}
              >
                {UI.addName(SECTION_TYPE_LABEL[type])}
              </button>
              {allowed ? null : (
                <span id={`why-${type}`} className={styles.itemMeta}>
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
