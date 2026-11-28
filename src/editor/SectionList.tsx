"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { UI } from "./strings";
import type { SectionEntry } from "./outline";
import styles from "./editor.module.css";

export interface SectionListProps {
  sections: readonly SectionEntry[];
  selectedSectionId: string | null;
  onSelect: (sectionId: string) => void;
  /** Whether the section can move one place up (`-1`) or down (`1`). */
  canMove: (sectionId: string, step: -1 | 1) => boolean;
  onMove: (sectionId: string, step: -1 | 1) => void;
  /** A section was dropped on another one (drag and drop). */
  onDrop: (draggedId: string, targetId: string) => void;
  /**
   * May this person reorder (P5.7)? When not, the Move buttons are disabled
   * and rows cannot be dragged; choosing a section still works.
   */
  canReorder?: boolean;
}

/** What a person is told a section is: its type, and its heading when it has one. */
const nameOf = (section: SectionEntry) =>
  section.hint ? `${section.label}, ${section.hint}` : section.label;

/**
 * The sections of the selected page, in the order the page shows them (an
 * ordered list, because the order is the point). A button each: choosing one
 * outlines it in the preview. A hidden section, and one whose type has no
 * design yet, say so in words.
 *
 * Reorder (P4.2): every row has Move up and Move down buttons (the way that
 * always works, by keyboard, voice or touch), and a row can also be dragged
 * onto another (pointer only, an addition). A move button at the end of its
 * range is `aria-disabled`, not `disabled`, so it keeps focus; after a move,
 * focus is put back on the button that was used, on the row's new place, so
 * pressing it again keeps moving the same section.
 */
export function SectionList({
  sections,
  selectedSectionId,
  onSelect,
  canMove,
  onMove,
  onDrop,
  canReorder = true,
}: SectionListProps) {
  const root = useRef<HTMLOListElement>(null);
  const refocus = useRef<{ id: string; step: -1 | 1 } | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  // After the list changed, put focus back where the person was.
  useLayoutEffect(() => {
    const wanted = refocus.current;
    if (!wanted) return;
    refocus.current = null;
    const control = root.current?.querySelector<HTMLElement>(
      `[data-move="${wanted.id}:${wanted.step}"]`,
    );
    control?.focus();
  });

  if (sections.length === 0) {
    return <p className={styles.empty}>{UI.noSections}</p>;
  }

  const move = (id: string, step: -1 | 1) => {
    if (!canReorder || !canMove(id, step)) return;
    refocus.current = { id, step };
    onMove(id, step);
  };

  return (
    <>
      <p className={styles.help}>{UI.reorderHelp}</p>
      <ol ref={root} className={styles.list} role="list">
        {sections.map((section) => {
          const current = section.id === selectedSectionId;
          const name = nameOf(section);
          const classes = [
            styles.row,
            dragged === section.id ? styles.dragging : "",
            over === section.id && dragged !== section.id
              ? styles.dropTarget
              : "",
          ].join(" ");
          return (
            <li
              key={section.id}
              className={classes}
              draggable={canReorder}
              onDragStart={(event) => {
                setDragged(section.id);
                event.dataTransfer.effectAllowed = "move";
                // Firefox starts no drag without data.
                event.dataTransfer.setData("text/plain", section.id);
              }}
              onDragOver={(event) => {
                if (!canReorder || dragged === null) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                if (over !== section.id) setOver(section.id);
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (canReorder && dragged !== null && dragged !== section.id) {
                  onDrop(dragged, section.id);
                }
                setDragged(null);
                setOver(null);
              }}
              onDragEnd={() => {
                setDragged(null);
                setOver(null);
              }}
            >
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
              <span className={styles.moves}>
                {([-1, 1] as const).map((step) => {
                  const enabled = canMove(section.id, step);
                  return (
                    <button
                      key={step}
                      type="button"
                      className={styles.move}
                      data-move={`${section.id}:${step}`}
                      disabled={!canReorder}
                      aria-disabled={enabled ? undefined : "true"}
                      aria-label={
                        step === -1
                          ? UI.moveUpName(name)
                          : UI.moveDownName(name)
                      }
                      onClick={() => move(section.id, step)}
                    >
                      {step === -1 ? UI.moveUp : UI.moveDown}
                    </button>
                  );
                })}
              </span>
            </li>
          );
        })}
      </ol>
    </>
  );
}
