"use client";

import { useId, type ReactNode, type Ref } from "react";
import {
  adjustShade,
  contrastWarnings,
  HEADER_HEIGHTS,
  HEADER_TEXT_SIZES,
  type HeaderStyle,
  type SiteSpec,
} from "@/spec";
import { FoldPanel } from "./FoldPanel";
import { ColourPart, FontPart, SizePart } from "./SectionStylePanel";
import { UI } from "./strings";
import type { HeaderStylePatch } from "./transforms";
import styles from "./editor.module.css";

const T = UI.headerStyle;

export interface HeaderStylePanelProps {
  spec: SiteSpec;
  onStyle: (patch: HeaderStylePatch) => void;
  /** Changes when the header is chosen in the preview: a closed panel opens. */
  openKey?: unknown;
  rootRef?: Ref<HTMLElement>;
  /** Extra controls of the navbar, shown first (the sticky box). */
  extra?: ReactNode;
}

/**
 * The navbar's own look (X.14): colours, font, text size, height and width.
 * Every part starts as the site's and is a choice, as in a section's style.
 * Text that is hard to read on the header's background is named, with a fix.
 */
export function HeaderStylePanel({
  spec,
  onStyle,
  openKey,
  rootRef,
  extra,
}: HeaderStylePanelProps) {
  const headingId = useId();
  const own: HeaderStyle | Record<string, never> = spec.design.navbar ?? {};
  const siteColors = spec.design.tokens.colors;
  const hard = contrastWarnings({
    ...siteColors,
    background: own.backgroundColor ?? siteColors.background,
    text: own.textColor ?? siteColors.text,
  }).filter((warning) => warning.path.endsWith(".text"));

  const fix = () => {
    const [warning] = hard;
    if (!warning) return;
    const { hex } = adjustShade(
      warning.foreground,
      warning.background,
      warning.required,
    );
    onStyle({ textColor: hex });
  };

  return (
    <FoldPanel
      headingId={headingId}
      heading={T.heading}
      openKey={openKey}
      rootRef={rootRef}
    >
      <p className={styles.help}>{T.help}</p>
      {extra}

      <ColourPart
        name={T.background}
        value={own.backgroundColor ?? ""}
        siteValue={siteColors.background}
        onChange={(backgroundColor) => onStyle({ backgroundColor })}
      />
      <ColourPart
        name={T.text}
        value={own.textColor ?? ""}
        siteValue={siteColors.text}
        onChange={(textColor) => onStyle({ textColor })}
      />
      <FontPart
        label={T.font}
        value={own.font?.family ?? ""}
        onChange={(family) =>
          onStyle({
            font: family ? { family, source: "google" } : undefined,
          })
        }
      />
      <SizePart
        label={T.textSize}
        steps={HEADER_TEXT_SIZES}
        value={own.textSize ?? ""}
        onChange={(step) =>
          onStyle({
            textSize: (step || undefined) as HeaderStyle["textSize"],
          })
        }
      />
      <Choice
        label={T.height}
        none={T.heightNormal}
        options={HEADER_HEIGHTS.map((value) => [value, T.heights[value]])}
        value={own.height ?? ""}
        onChange={(value) =>
          onStyle({ height: (value || undefined) as HeaderStyle["height"] })
        }
      />
      <Choice
        label={T.width}
        none={T.widthFull}
        options={[["content", T.widthContent]]}
        value={own.width ?? ""}
        onChange={(value) => onStyle({ width: value ? "content" : undefined })}
      />

      <div aria-live="polite" className={styles.help}>
        {hard.length > 0 ? <p>{T.textHard}</p> : null}
      </div>
      {hard.length > 0 ? (
        <button type="button" className={styles.add} onClick={fix}>
          {T.fix}
        </button>
      ) : null}

      {spec.design.navbar ? (
        <button
          type="button"
          className={styles.add}
          onClick={() =>
            onStyle({
              backgroundColor: undefined,
              textColor: undefined,
              font: undefined,
              textSize: undefined,
              height: undefined,
              width: undefined,
            })
          }
        >
          {T.reset}
        </button>
      ) : null}
    </FoldPanel>
  );
}

function Choice({
  label,
  none,
  options,
  value,
  onChange,
}: {
  label: string;
  /** The words of the choice that leaves the part out. */
  none: string;
  options: readonly (readonly [string, string])[];
  value: string;
  onChange: (value: string) => void;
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
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{none}</option>
        {options.map(([option, words]) => (
          <option key={option} value={option}>
            {words}
          </option>
        ))}
      </select>
    </div>
  );
}
