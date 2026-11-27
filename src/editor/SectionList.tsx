import { UI } from "./strings";
import type { SectionEntry } from "./outline";
import styles from "./editor.module.css";

export interface SectionListProps {
  sections: readonly SectionEntry[];
  selectedSectionId: string | null;
  onSelect: (sectionId: string) => void;
}

/**
 * The sections of the selected page, in the order the page shows them (an
 * ordered list, because the order is the point). A button each: choosing one
 * outlines it in the preview. A hidden section, and one whose type has no
 * design yet, say so in words.
 */
export function SectionList({
  sections,
  selectedSectionId,
  onSelect,
}: SectionListProps) {
  if (sections.length === 0) {
    return <p className={styles.empty}>{UI.noSections}</p>;
  }
  return (
    <ol className={styles.list} role="list">
      {sections.map((section) => {
        const current = section.id === selectedSectionId;
        return (
          <li key={section.id}>
            <button
              type="button"
              className={styles.item}
              aria-current={current ? "true" : undefined}
              onClick={() => onSelect(section.id)}
            >
              <span className={styles.itemTitle}>{section.label}</span>
              {section.hint ? (
                <span className={styles.itemMeta}>{section.hint}</span>
              ) : null}
              {!section.visible ? (
                <span className={styles.badge}>{UI.hidden}</span>
              ) : null}
              {!section.drawn ? (
                <span className={styles.badge}>{UI.notDrawn}</span>
              ) : null}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
