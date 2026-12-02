"use client";

import { useId, useState } from "react";
import {
  adjustShade,
  contrastWarnings,
  CURATED_FONTS,
  SECTION_BODY_SIZES,
  SECTION_HEADING_SIZES,
  type DesignTokens,
  type FontRole,
  type SectionStyle,
} from "@/spec";
import type { SectionStylePatch } from "./transforms";
import { UI } from "./strings";
import styles from "./editor.module.css";

const T = UI.sectionStyle;
const HEX = /^#[0-9a-fA-F]{6}$/;

/** What each part is called and which part of the style it is. */
const COLOURS = [
  { key: "backgroundColor", name: T.background, site: "background" },
  { key: "textColor", name: T.text, site: "text" },
  { key: "buttonColor", name: T.button, site: "primary" },
] as const;

export interface SectionStylePanelProps {
  /** What the section is called ("Top banner"). */
  sectionLabel: string;
  /** The section's own style, if it has one. */
  style: SectionStyle | undefined;
  /** The site's colours: what a part left alone is, and what a change is judged against. */
  siteColors: DesignTokens["colors"];
  /** Change the style: the parts set are changed, a part set to `undefined` goes back to the site's. */
  onStyle: (patch: SectionStylePatch) => void;
}

/**
 * The box in a section's panel that changes that section's own look (P3.16):
 * colours (background, text, buttons), fonts and sizes for the headings and
 * the text. Every part starts as "the site's" and every choice is a colour, a
 * listed font or a step of the type scale, as in the Design panel. A change is
 * sent as soon as it is valid; Reset to Site Style takes every part back.
 * The colours are checked against the section's own background: text and
 * buttons that are hard to read are named, and Fix Colours moves them to the
 * nearest shade that reads well.
 */
export function SectionStylePanel({
  sectionLabel,
  style,
  siteColors,
  onStyle,
}: SectionStylePanelProps) {
  const own = style ?? {};
  const hasStyle = Object.keys(own).length > 0;

  // The colours as the section shows them: its own over the site's.
  const effective = {
    ...siteColors,
    ...(own.backgroundColor ? { background: own.backgroundColor } : {}),
    ...(own.textColor ? { text: own.textColor } : {}),
    ...(own.buttonColor ? { primary: own.buttonColor } : {}),
  };
  const hard = contrastWarnings(effective).filter(
    (warning) =>
      warning.path.endsWith(".text") || warning.path.endsWith(".primary"),
  );
  const textHard = hard.some((w) => w.path.endsWith(".text"));
  const buttonHard = hard.some((w) => w.path.endsWith(".primary"));

  const fix = () => {
    const patch: SectionStylePatch = {};
    for (const warning of hard) {
      const suggestion = adjustShade(
        warning.foreground,
        warning.background,
        warning.required,
      );
      if (warning.path.endsWith(".text")) patch.textColor = suggestion.hex;
      else patch.buttonColor = suggestion.hex;
    }
    onStyle(patch);
  };

  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>{T.legend}</legend>
      <p className={styles.help}>{T.help(sectionLabel)}</p>

      {COLOURS.map(({ key, name, site }) => (
        <ColourPart
          key={key}
          name={name}
          value={own[key] ?? ""}
          siteValue={siteColors[site]}
          onChange={(value) => onStyle({ [key]: value })}
        />
      ))}

      <FontPart
        label={T.headingFont}
        role="heading"
        value={own.headingFont?.family ?? ""}
        onChange={(family) =>
          onStyle({
            headingFont: family ? { family, source: "google" } : undefined,
          })
        }
      />
      <FontPart
        label={T.bodyFont}
        role="body"
        value={own.bodyFont?.family ?? ""}
        onChange={(family) =>
          onStyle({
            bodyFont: family ? { family, source: "google" } : undefined,
          })
        }
      />
      <SizePart
        label={T.headingSize}
        steps={SECTION_HEADING_SIZES}
        value={own.headingSize ?? ""}
        onChange={(headingSize) =>
          onStyle({
            headingSize: (headingSize || undefined) as
              SectionStyle["headingSize"] | undefined,
          })
        }
      />
      <SizePart
        label={T.bodySize}
        steps={SECTION_BODY_SIZES}
        value={own.bodySize ?? ""}
        onChange={(bodySize) =>
          onStyle({
            bodySize: (bodySize || undefined) as
              SectionStyle["bodySize"] | undefined,
          })
        }
      />

      {/* A live region, but not role="status": the editor's own announcements are the page's one status. */}
      <div aria-live="polite" className={styles.help}>
        {textHard ? <p>{T.textHard}</p> : null}
        {buttonHard ? <p>{T.buttonHard}</p> : null}
      </div>
      {hard.length > 0 ? (
        <>
          <button type="button" className={styles.add} onClick={fix}>
            {T.fix}
          </button>
          <p className={styles.help}>{T.fixHelp}</p>
        </>
      ) : null}

      {hasStyle ? (
        <>
          <button
            type="button"
            className={styles.add}
            onClick={() =>
              onStyle({
                backgroundColor: undefined,
                textColor: undefined,
                buttonColor: undefined,
                headingFont: undefined,
                bodyFont: undefined,
                headingSize: undefined,
                bodySize: undefined,
              })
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

/** One colour: a hex field (empty is the site's), a picker, and Use Site Colour. */
export function ColourPart({
  name,
  value,
  siteValue,
  placeholder,
  clearLabel,
  onChange,
}: {
  name: string;
  value: string;
  siteValue: string;
  /** Shown in the empty field; the site colour by default. */
  placeholder?: string;
  /** The words of the button that empties the field; "Use Site Colour" by default. */
  clearLabel?: string;
  onChange: (hex: string | undefined) => void;
}) {
  const id = useId();
  const pickerId = `${id}-picker`;
  const messageId = `${id}-message`;
  // What is being typed, and the committed value it was typed against: when
  // the section changes under the field (a fix, a reset), start from it.
  const [typed, setTyped] = useState({ text: value, seen: value });
  let text = typed.text;
  if (typed.seen !== value) {
    text = value;
    setTyped({ text: value, seen: value });
  }
  const invalid = text !== "" && !HEX.test(text);
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {name}
      </label>
      <div className={styles.tokenColorRow}>
        {/* A real label (hidden), so every field of the panel has one. */}
        <label htmlFor={pickerId} className={styles.visuallyHidden}>
          {T.pick(name)}
        </label>
        <input
          id={pickerId}
          type="color"
          className={styles.tokenSwatch}
          value={HEX.test(value) ? value : siteValue}
          onChange={(event) => onChange(event.target.value.toLowerCase())}
        />
        <input
          id={id}
          type="text"
          className={styles.input}
          value={text}
          placeholder={placeholder ?? `${siteValue} ${T.siteColour}`}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={invalid ? true : undefined}
          aria-describedby={invalid ? messageId : undefined}
          onChange={(event) => {
            const next = event.target.value.trim();
            setTyped({ text: next, seen: value });
            if (HEX.test(next)) onChange(next.toLowerCase());
            else if (next === "") onChange(undefined);
          }}
        />
      </div>
      {invalid ? (
        <p id={messageId} role="alert" className={styles.problems}>
          {T.badHex}
        </p>
      ) : null}
      {value ? (
        <button
          type="button"
          className={styles.add}
          onClick={() => onChange(undefined)}
        >
          {clearLabel ?? T.useSite}
        </button>
      ) : null}
    </div>
  );
}

/** A font choice: the site's own, or a listed family that suits the role. */
export function FontPart({
  label,
  role,
  value,
  onChange,
}: {
  label: string;
  /** Only the fonts that suit this role; every listed font when left out. */
  role?: FontRole;
  value: string;
  onChange: (family: string) => void;
}) {
  const id = useId();
  const listed = CURATED_FONTS.filter(
    (font) => role === undefined || font.roles.includes(role),
  );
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
        <option value="">{T.siteFont}</option>
        {listed.map((font) => (
          <option key={font.family} value={font.family}>
            {font.family}
          </option>
        ))}
      </select>
    </div>
  );
}

/** A size choice: the site's own, or a step of the type scale. */
export function SizePart({
  label,
  steps,
  value,
  onChange,
}: {
  label: string;
  steps: readonly string[];
  value: string;
  onChange: (step: string) => void;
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
        <option value="">{T.siteSize}</option>
        {steps.map((step) => (
          <option key={step} value={step}>
            {step}
          </option>
        ))}
      </select>
    </div>
  );
}
