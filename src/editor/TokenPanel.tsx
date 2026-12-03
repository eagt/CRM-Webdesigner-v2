"use client";

import { useId, useState, type ReactNode } from "react";
import {
  BASE_SIZE_MAX,
  BASE_SIZE_MIN,
  BUTTON_STYLES,
  contrastRatio,
  CURATED_FONTS,
  FONT_PAIRINGS,
  findTemplate,
  isCuratedFamily,
  MOTION_STEPS,
  RADIUS_STEPS,
  SHADOW_STEPS,
  TYPE_SCALE_RATIO_NAMES,
  TYPE_SCALE_RATIOS,
  type FontRole,
  type SiteSpec,
} from "@/spec";
import {
  applyContrastFixes,
  applyPalette,
  setBaseSize,
  setButtonStyle,
  setColor,
  setFluid,
  setFont,
  setFontPairing,
  setMotion,
  setRadius,
  setShadows,
  setTypeRatio,
  addDarkTheme,
  removeDarkTheme,
  type PaletteTheme,
  type TokenColorKey,
  type TokenEditResult,
} from "./token-transforms";
import {
  colourWarnings,
  largeFixedHeading,
  warningsFor,
} from "./token-warnings";
import { UI } from "./strings";
import { FoldPanel } from "./FoldPanel";
import styles from "./editor.module.css";

export interface TokenPanelProps {
  spec: SiteSpec;
  /** A token edit the schema accepted: the new draft. */
  onSpec: (spec: SiteSpec) => void;
  /** Says something in the live region. */
  announce: (message: string) => void;
}

const COLOUR_KEYS: readonly TokenColorKey[] = [
  "primary",
  "secondary",
  "background",
  "text",
  "success",
  "warning",
  "error",
  "info",
];

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Run a token edit, announce it; `theme` is the palette whose warnings are counted. */
type Run = (
  result: TokenEditResult,
  what: string,
  to: string,
  theme?: PaletteTheme,
) => boolean;

interface ColourSetProps {
  spec: SiteSpec;
  run: Run;
  announce: (message: string) => void;
  onSpec: (spec: SiteSpec) => void;
}

/**
 * The colour fields of one palette (P4.5; the dark one P3.20a): each colour
 * with its contrast warnings and suggested shade, the count, the fixes and the
 * palette made from the primary. The dark palette's fields are named
 * "… (dark theme)" and its warnings are measured on its own background.
 */
function ColourSet({
  spec,
  theme,
  run,
  announce,
  onSpec,
}: ColourSetProps & { theme: PaletteTheme }) {
  const { tokens } = spec.design;
  const colors = theme === "dark" ? tokens.darkColors : tokens.colors;
  if (!colors) return null;
  const dark = theme === "dark";
  const warnings = colourWarnings(tokens, theme);
  const failing = new Set(warnings.map((warning) => warning.path)).size;
  const D = UI.tokens.dark;
  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>
        {dark ? D.legend : UI.tokens.colours}
      </legend>
      {dark ? <p className={styles.help}>{D.help}</p> : null}
      {COLOUR_KEYS.map((key) => {
        const plain = UI.tokens.colourNames[key];
        const name = dark ? D.name(plain) : plain;
        const value =
          key === "primary" ||
          key === "secondary" ||
          key === "background" ||
          key === "text"
            ? colors[key]
            : colors.states[key];
        const own = warningsFor(warnings, key);
        const suggestion = own[0]?.suggestion;
        return (
          <ColourField
            key={key}
            name={name}
            value={value}
            warnings={own.map((warning) => warning.message)}
            onChange={(hex) =>
              run(setColor(spec, key, hex, theme), name, hex, theme)
            }
          >
            {suggestion ? (
              <button
                type="button"
                className={styles.add}
                onClick={() =>
                  run(
                    setColor(spec, key, suggestion.hex, theme),
                    name,
                    suggestion.hex,
                    theme,
                  )
                }
              >
                {UI.tokens.useSuggestion(name, suggestion.hex)}
              </button>
            ) : null}
          </ColourField>
        );
      })}
      <p className={styles.help}>{UI.tokens.warningCount(failing)}</p>
      {failing > 0 ? (
        <>
          <button
            type="button"
            className={styles.add}
            onClick={() => {
              const result = applyContrastFixes(spec, theme);
              if (!result.ok) {
                announce(UI.tokens.nothingToFix);
                return;
              }
              onSpec(result.spec);
              announce(UI.tokens.fixed(result.adjustments.length));
            }}
          >
            {dark ? D.fixAll : UI.tokens.fixAll}
          </button>
          <p className={styles.help}>{UI.tokens.fixAllHelp}</p>
        </>
      ) : null}
      {dark ? (
        <>
          <button
            type="button"
            className={styles.add}
            onClick={() => {
              const result = addDarkTheme(spec);
              if (!result.ok) {
                announce(UI.tokens.notChanged(D.legend));
                return;
              }
              onSpec(result.spec);
              announce(D.remade);
            }}
          >
            {D.remake}
          </button>
          <p className={styles.help}>{D.remakeHelp}</p>
          <button
            type="button"
            className={styles.add}
            onClick={() => {
              const result = removeDarkTheme(spec);
              if (!result.ok) return;
              onSpec(result.spec);
              announce(D.removed);
            }}
          >
            {D.remove}
          </button>
          <p className={styles.help}>{D.removeHelp}</p>
        </>
      ) : (
        <>
          <button
            type="button"
            className={styles.add}
            onClick={() => {
              const result = applyPalette(spec, tokens.colors.primary);
              if (!result.ok) {
                announce(
                  result.reason === "unchanged"
                    ? UI.tokens.notChanged(UI.tokens.colours)
                    : UI.tokens.notAllowed(UI.tokens.colours),
                );
                return;
              }
              onSpec(result.spec);
              announce(UI.tokens.paletteMade(result.adjustments.length));
            }}
          >
            {UI.tokens.palette}
          </button>
          <p className={styles.help}>{UI.tokens.paletteHelp}</p>
        </>
      )}
    </fieldset>
  );
}

/**
 * The dark theme (P3.20a): its colours when the site has one; otherwise a
 * button that adds one. A site whose main colours are already dark (the
 * questionnaire's "Dark") is dark only, and says so.
 */
function DarkTheme(props: ColourSetProps) {
  const { spec, announce, onSpec } = props;
  const { tokens } = spec.design;
  const D = UI.tokens.dark;
  if (tokens.darkColors) return <ColourSet {...props} theme="dark" />;
  const background = tokens.colors.background;
  const darkOnly =
    contrastRatio(background, "#ffffff") > contrastRatio(background, "#000000");
  if (darkOnly) return <p className={styles.help}>{D.darkOnly}</p>;
  return (
    <div className={styles.group}>
      <button
        type="button"
        className={styles.add}
        onClick={() => {
          const result = addDarkTheme(spec);
          if (!result.ok) return;
          onSpec(result.spec);
          announce(D.added);
        }}
      >
        {D.add}
      </button>
      <p className={styles.help}>{D.addHelp}</p>
    </div>
  );
}

/**
 * The design token editor (P4.5). Nothing here takes a free-form value: the
 * type ratio, body size, radius, shadow, button style and motion are chosen
 * from their scales, fonts from the curated list, and colours are hex that
 * go through the contrast checker (P2.3). Each choice is a transform
 * (`token-transforms.ts`), so the draft and the live preview follow at once;
 * focus stays on the control that was used and the result is announced.
 */
export function TokenPanel({ spec, onSpec, announce }: TokenPanelProps) {
  const { tokens, template } = spec.design;
  const headingId = useId();
  const large = largeFixedHeading(tokens.typeScale);
  const templateName = findTemplate(template)?.name ?? null;

  /** Run an edit; say what happened and whether the colours still read well. */
  const run: Run = (result, what, to, theme = "light") => {
    if (!result.ok) {
      announce(
        result.reason === "unchanged"
          ? UI.tokens.notChanged(what)
          : UI.tokens.notAllowed(what),
      );
      return false;
    }
    onSpec(result.spec);
    const left = colourWarnings(result.spec.design.tokens, theme);
    const count = new Set(left.map((warning) => warning.path)).size;
    const parts = [UI.tokens.changed(what, to)];
    if (template !== "custom") parts.push(UI.tokens.customised);
    if (count > 0) parts.push(UI.tokens.warningCount(count));
    announce(parts.join(" "));
    return true;
  };

  const pairingId =
    FONT_PAIRINGS.find(
      (pairing) =>
        pairing.heading === tokens.fonts.heading.family &&
        pairing.body === tokens.fonts.body.family,
    )?.id ?? "";

  return (
    <FoldPanel headingId={headingId} heading={UI.tokens.heading}>
      <p className={styles.help}>{UI.tokens.help}</p>
      <p className={styles.help}>{UI.tokens.template(templateName)}</p>

      <ColourSet
        spec={spec}
        theme="light"
        run={run}
        announce={announce}
        onSpec={onSpec}
      />
      <DarkTheme spec={spec} run={run} announce={announce} onSpec={onSpec} />

      <fieldset className={styles.group}>
        <legend className={styles.legend}>{UI.tokens.fonts}</legend>
        <p className={styles.help}>{UI.tokens.fontsHelp}</p>
        <SelectField
          label={UI.tokens.pairing}
          value={pairingId}
          options={[
            ...(pairingId === ""
              ? [{ value: "", label: UI.tokens.pairingMixed }]
              : []),
            ...FONT_PAIRINGS.map((pairing) => ({
              value: pairing.id,
              label: UI.tokens.pairingOption(
                pairing.heading,
                pairing.body,
                pairing.mood,
              ),
            })),
          ]}
          onChange={(id) => {
            const pairing = FONT_PAIRINGS.find((p) => p.id === id);
            run(
              setFontPairing(spec, id),
              UI.tokens.pairing,
              pairing
                ? UI.tokens.pairingOption(
                    pairing.heading,
                    pairing.body,
                    pairing.mood,
                  )
                : id,
            );
          }}
        />
        {(["heading", "body"] as const).map((role) => (
          <FontSelect
            key={role}
            role={role}
            family={tokens.fonts[role].family}
            label={
              role === "heading" ? UI.tokens.headingFont : UI.tokens.bodyFont
            }
            onChange={(family) =>
              run(
                setFont(spec, role, family),
                role === "heading" ? UI.tokens.headingFont : UI.tokens.bodyFont,
                family,
              )
            }
          />
        ))}
      </fieldset>

      <fieldset className={styles.group}>
        <legend className={styles.legend}>{UI.tokens.type}</legend>
        <SelectField
          label={UI.tokens.ratio}
          value={String(tokens.typeScale.ratio)}
          options={TYPE_SCALE_RATIOS.map((ratio) => ({
            value: String(ratio),
            label: UI.tokens.ratioOption(TYPE_SCALE_RATIO_NAMES[ratio], ratio),
          }))}
          describedBy={large ? "token-large-fixed" : undefined}
          onChange={(value) =>
            run(setTypeRatio(spec, Number(value)), UI.tokens.ratio, value)
          }
        />
        <SelectField
          label={UI.tokens.baseSize}
          value={String(tokens.typeScale.baseSize)}
          options={Array.from(
            { length: BASE_SIZE_MAX - BASE_SIZE_MIN + 1 },
            (_, i) => BASE_SIZE_MIN + i,
          ).map((px) => ({
            value: String(px),
            label: UI.tokens.baseSizeOption(px),
          }))}
          onChange={(value) =>
            run(
              setBaseSize(spec, Number(value)),
              UI.tokens.baseSize,
              UI.tokens.baseSizeOption(Number(value)),
            )
          }
        />
        <FluidCheck
          checked={tokens.typeScale.fluid}
          describedBy={large ? "token-large-fixed" : undefined}
          onChange={(fluid) =>
            run(setFluid(spec, fluid), UI.tokens.fluid, fluid ? "on" : "off")
          }
        />
        {large ? (
          <>
            <p id="token-large-fixed" className={styles.tokenWarning}>
              {UI.tokens.largeFixed(large.px)}
            </p>
            <button
              type="button"
              className={styles.add}
              onClick={() => run(setFluid(spec, true), UI.tokens.fluid, "on")}
            >
              {UI.tokens.makeFluid}
            </button>
          </>
        ) : null}
      </fieldset>

      <fieldset className={styles.group}>
        <legend className={styles.legend}>{UI.tokens.shape}</legend>
        <SelectField
          label={UI.tokens.radius}
          value={tokens.radius}
          options={RADIUS_STEPS.map((step) => ({
            value: step,
            label: UI.tokens.steps.radius[step],
          }))}
          onChange={(value) =>
            run(
              setRadius(spec, value),
              UI.tokens.radius,
              UI.tokens.steps.radius[
                value as keyof typeof UI.tokens.steps.radius
              ],
            )
          }
        />
        <SelectField
          label={UI.tokens.shadows}
          value={tokens.shadows}
          options={SHADOW_STEPS.map((step) => ({
            value: step,
            label: UI.tokens.steps.shadows[step],
          }))}
          onChange={(value) =>
            run(
              setShadows(spec, value),
              UI.tokens.shadows,
              UI.tokens.steps.shadows[
                value as keyof typeof UI.tokens.steps.shadows
              ],
            )
          }
        />
        <SelectField
          label={UI.tokens.buttonStyle}
          value={tokens.buttonStyle}
          options={BUTTON_STYLES.map((step) => ({
            value: step,
            label: UI.tokens.steps.buttonStyle[step],
          }))}
          onChange={(value) =>
            run(
              setButtonStyle(spec, value),
              UI.tokens.buttonStyle,
              UI.tokens.steps.buttonStyle[
                value as keyof typeof UI.tokens.steps.buttonStyle
              ],
            )
          }
        />
        <SelectField
          label={UI.tokens.motion}
          value={tokens.motion}
          options={MOTION_STEPS.map((step) => ({
            value: step,
            label: UI.tokens.steps.motion[step],
          }))}
          onChange={(value) =>
            run(
              setMotion(spec, value),
              UI.tokens.motion,
              UI.tokens.steps.motion[
                value as keyof typeof UI.tokens.steps.motion
              ],
            )
          }
        />
      </fieldset>
    </FoldPanel>
  );
}

interface Option {
  value: string;
  label: string;
}

function SelectField({
  label,
  value,
  options,
  onChange,
  describedBy,
}: {
  label: string;
  value: string;
  options: readonly Option[];
  onChange: (value: string) => void;
  describedBy?: string;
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
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** A font select: the curated families that suit the role, and the current one if it is not listed. */
function FontSelect({
  role,
  family,
  label,
  onChange,
}: {
  role: FontRole;
  family: string;
  label: string;
  onChange: (family: string) => void;
}) {
  const listed = CURATED_FONTS.filter((font) => font.roles.includes(role));
  const options: Option[] = listed.map((font) => ({
    value: font.family,
    label: font.family,
  }));
  if (!isCuratedFamily(family) || !listed.some((f) => f.family === family)) {
    options.unshift({ value: family, label: UI.tokens.notListed(family) });
  }
  return (
    <SelectField
      label={label}
      value={family}
      options={options}
      onChange={onChange}
    />
  );
}

function FluidCheck({
  checked,
  describedBy,
  onChange,
}: {
  checked: boolean;
  describedBy?: string;
  onChange: (fluid: boolean) => void;
}) {
  const id = useId();
  return (
    <div className={styles.check}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.checked)}
      />
      <label htmlFor={id}>{UI.tokens.fluid}</label>
    </div>
  );
}

/**
 * One colour: a swatch picker and a hex field. The hex field keeps what the
 * person types until it is a valid colour, then commits it; a half-typed
 * value shows a problem tied to the field and the draft keeps the last good
 * colour. Contrast warnings and the suggested fix sit under the field.
 */
function ColourField({
  name,
  value,
  warnings,
  onChange,
  children,
}: {
  name: string;
  value: string;
  warnings: readonly string[];
  onChange: (hex: string) => boolean;
  children?: ReactNode;
}) {
  const id = useId();
  const messagesId = `${id}-messages`;
  // The text being typed, and the committed value it was typed against: when
  // the draft changes under the field (a suggestion, a palette), start again from it.
  const [typed, setTyped] = useState({ text: value, seen: value });
  let text = typed.text;
  if (typed.seen !== value) {
    text = value;
    setTyped({ text: value, seen: value });
  }
  const invalid = !HEX.test(text);
  const hasMessages = invalid || warnings.length > 0;

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {name}
      </label>
      <div className={styles.tokenColorRow}>
        <input
          type="color"
          className={styles.tokenSwatch}
          aria-label={UI.tokens.pick(name)}
          value={HEX.test(value) ? value : "#000000"}
          onChange={(event) => onChange(event.target.value)}
        />
        <input
          id={id}
          type="text"
          className={styles.input}
          value={text}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={invalid || undefined}
          aria-describedby={hasMessages ? messagesId : undefined}
          onChange={(event) => {
            const next = event.target.value.trim();
            setTyped({ text: next, seen: typed.seen });
            if (HEX.test(next)) onChange(next);
          }}
        />
      </div>
      {hasMessages ? (
        <div id={messagesId}>
          {invalid ? (
            <p className={styles.errorText}>{UI.tokens.badHex}</p>
          ) : null}
          {warnings.map((message) => (
            <p key={message} className={styles.tokenWarning}>
              {message}
            </p>
          ))}
        </div>
      ) : null}
      {children}
    </div>
  );
}
