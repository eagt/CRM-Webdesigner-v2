"use client";

import { useEffect, useId, useRef } from "react";
import type { DesignTokens, TextRun } from "@/spec";
import { TEXT_RUN_SIZES } from "@/spec";
import { ColourPart, FontPart, SizePart } from "./SectionStylePanel";
import type { TextTarget } from "./inline-edit";
import { runsAt, type TextRunPatch } from "./text-style";
import { UI } from "./strings";
import styles from "./editor.module.css";

const T = UI.textStyle;

export interface TextStylePanelProps {
  target: TextTarget;
  /** The runs of the chosen text. */
  runs: readonly TextRun[];
  /** Length of the chosen text, to tell "the whole text" from some words. */
  textLength: number;
  siteColors: DesignTokens["colors"];
  onPatch: (patch: TextRunPatch) => void;
}

/**
 * The box that changes the look of the chosen text, or of the words selected
 * in it (P3.17): colour, font, size and bold, from the same lists as the rest
 * of the editor. It shows what the whole chosen stretch already has.
 */
export function TextStylePanel({
  target,
  runs,
  textLength,
  siteColors,
  onPatch,
}: TextStylePanelProps) {
  const boldId = useId();
  const box = useRef<HTMLFieldSetElement>(null);
  // Where the panels column scrolls by itself, bring this box to its top for
  // each new text, so the colour changed is the words', not the section's
  // below it. Only that column scrolls, never the page: moving the page would
  // move the preview under the person's cursor (a double click on a word would
  // land its second click in the panel).
  useEffect(() => {
    const element = box.current;
    const column = element && scrollingAncestor(element);
    if (!element || !column) return;
    column.scrollTop +=
      element.getBoundingClientRect().top - column.getBoundingClientRect().top;
  }, [target.sectionId, target.path]);
  const has = runsAt(runs, target.start, target.end);
  const whole = target.start === 0 && target.end >= textLength;
  const any = Object.keys(has).length > 0;
  return (
    <fieldset ref={box} className={styles.group}>
      <legend className={styles.legend}>{T.legend}</legend>
      <p className={styles.help}>{T.chosen(target.text, whole)}</p>

      <ColourPart
        name={T.colour}
        value={has.color ?? ""}
        siteValue={siteColors.text}
        onChange={(color) => onPatch({ color })}
      />
      <ColourPart
        name={T.highlight}
        value={has.highlight ?? ""}
        siteValue="#fde047"
        placeholder={T.noHighlight}
        onChange={(highlight) => onPatch({ highlight })}
      />
      <FontPart
        label={T.font}
        value={has.font?.family ?? ""}
        onChange={(family) =>
          onPatch({ font: family ? { family, source: "google" } : undefined })
        }
      />
      <SizePart
        label={T.size}
        steps={TEXT_RUN_SIZES}
        value={has.size ?? ""}
        onChange={(size) =>
          onPatch({ size: (size || undefined) as TextRun["size"] })
        }
      />
      <div className={styles.field}>
        <label htmlFor={boldId} className={styles.check}>
          <input
            id={boldId}
            type="checkbox"
            checked={has.bold === true}
            onChange={(event) =>
              onPatch({ bold: event.target.checked ? true : undefined })
            }
          />
          {T.bold}
        </label>
      </div>
      {any ? (
        <>
          <button
            type="button"
            className={styles.add}
            onClick={() =>
              onPatch({
                color: undefined,
                font: undefined,
                size: undefined,
                bold: undefined,
                highlight: undefined,
              })
            }
          >
            {T.clear}
          </button>
          <p className={styles.help}>{T.clearHelp}</p>
        </>
      ) : null}
    </fieldset>
  );
}

/** The nearest element above `element` that scrolls by itself, not the page. */
function scrollingAncestor(element: HTMLElement): HTMLElement | null {
  const view = element.ownerDocument.defaultView;
  for (
    let parent = element.parentElement;
    parent && parent !== element.ownerDocument.body;
    parent = parent.parentElement
  ) {
    const overflow = view?.getComputedStyle(parent).overflowY;
    if (overflow === "auto" || overflow === "scroll") return parent;
  }
  return null;
}
