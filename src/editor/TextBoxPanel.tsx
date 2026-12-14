"use client";

import { useId } from "react";
import { TEXT_BOX_MIN_WIDTH, TEXT_BOX_SPACES, type TextBox } from "@/spec";
import type { TextBoxPatch } from "./text-box";
import { UI } from "./strings";
import styles from "./editor.module.css";

const T = UI.textBox;

export interface TextBoxPanelProps {
  /** The box of the chosen text, if it has one. */
  box: TextBox | undefined;
  onPatch: (patch: TextBoxPatch) => void;
}

/**
 * The box of the chosen text (X.17): its width and the space above and below.
 * The same values a drag on the preview changes, as controls that need no
 * dragging (WCAG 2.2, 2.5.7).
 */
export function TextBoxPanel({ box, onPatch }: TextBoxPanelProps) {
  const widthId = useId();
  const width = box?.width ?? 100;
  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>{T.legend}</legend>
      <p className={styles.help}>{T.help}</p>
      <div className={styles.field}>
        <label htmlFor={widthId} className={styles.label}>
          {T.width}
        </label>
        <input
          id={widthId}
          type="range"
          min={TEXT_BOX_MIN_WIDTH}
          max={100}
          step={5}
          value={width}
          aria-valuetext={`${width}%`}
          onChange={(event) => onPatch({ width: Number(event.target.value) })}
        />
        <output htmlFor={widthId}>{`${width}%`}</output>
        <p className={styles.help}>{T.widthHelp}</p>
      </div>
      <SpaceSelect
        label={T.above}
        value={box?.above}
        onChange={(above) => onPatch({ above })}
      />
      <SpaceSelect
        label={T.below}
        value={box?.below}
        onChange={(below) => onPatch({ below })}
      />
      {box ? (
        <>
          <button
            type="button"
            className={styles.add}
            onClick={() =>
              onPatch({ width: undefined, above: undefined, below: undefined })
            }
          >
            {T.reset}
          </button>
          <p className={styles.help}>{T.resetHelp}</p>
        </>
      ) : null}
    </fieldset>
  );
}

function SpaceSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | undefined;
  onChange: (space: number | undefined) => void;
}) {
  const id = useId();
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <select
        id={id}
        className={styles.select}
        value={value === undefined ? "" : String(value)}
        onChange={(event) =>
          onChange(event.target.value ? Number(event.target.value) : undefined)
        }
      >
        <option value="">{T.none}</option>
        {TEXT_BOX_SPACES.map((px) => (
          <option key={px} value={px}>
            {`${px} px`}
          </option>
        ))}
      </select>
    </div>
  );
}
