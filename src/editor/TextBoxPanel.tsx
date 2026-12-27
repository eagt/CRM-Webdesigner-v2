"use client";

import { useId } from "react";
import { TEXT_BOX_MIN_WIDTH, TEXT_BOX_SPACES, type TextBox } from "@/spec";
import type { TextBoxPatch } from "./text-box";
import { UI } from "./strings";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { SelectField } from "./EditorControls";
import { ACTION, FIELD, GROUP, HELP, LABEL, LEGEND } from "./editor-ui";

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
    <FieldSet className={GROUP}>
      <FieldLegend className={LEGEND}>{T.legend}</FieldLegend>
      <p className={HELP}>{T.help}</p>
      <Field className={FIELD}>
        <FieldLabel htmlFor={widthId} className={LABEL}>
          {T.width}
        </FieldLabel>
        <input
          id={widthId}
          type="range"
          className="h-9 w-full cursor-pointer accent-primary"
          min={TEXT_BOX_MIN_WIDTH}
          max={100}
          step={5}
          value={width}
          aria-valuetext={`${width}%`}
          onChange={(event) => onPatch({ width: Number(event.target.value) })}
        />
        <output htmlFor={widthId}>{`${width}%`}</output>
        <p className={HELP}>{T.widthHelp}</p>
      </Field>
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
          <Button
            type="button"
            variant="outline"
            className={ACTION}
            onClick={() =>
              onPatch({ width: undefined, above: undefined, below: undefined })
            }
          >
            {T.reset}
          </Button>
          <p className={HELP}>{T.resetHelp}</p>
        </>
      ) : null}
    </FieldSet>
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
  return (
    <SelectField
      label={label}
      value={value === undefined ? "" : String(value)}
      options={[
        { value: "", label: T.none },
        ...TEXT_BOX_SPACES.map((px) => ({
          value: String(px),
          label: `${px} px`,
        })),
      ]}
      onChange={(next) => onChange(next ? Number(next) : undefined)}
    />
  );
}
