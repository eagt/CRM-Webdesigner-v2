"use client";

import {
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type Ref,
} from "react";
import {
  contrastRatio,
  CURATED_FONTS,
  scrapedStyleChoiceSchema,
  scrapedStyleTokens,
  suggestScrapedStyle,
  type FontMatch,
  type FontRole,
  type ScrapedStyleChoice,
  type ScrapedStyleInput,
  type SiteTemplate,
} from "@/spec";
import styles from "./style-confirm.module.css";
import { UI } from "./strings";

/**
 * The confirm step of the URL path (P7.5): the colours and fonts read from the
 * source, as `suggestScrapedStyle` suggests them, for the person to review,
 * change and accept before the site is generated. The palette shown is the one
 * that will be stored (`scrapedStyleTokens`: generated from the brand colour
 * and contrast-checked), so what the person sees is what they get.
 *
 * A pure component: the scraped colours and fonts come in as props and the
 * choice goes out through `onAccept`. It calls no server; the import route
 * (P7.10) passes what the scraper found and runs the generation with the choice
 * (`mapScrapedSite({ style })`), which checks it again.
 */

const OTHER = "other";
const TEMPLATE = "template";
const HEX = /^#[0-9a-fA-F]{6}$/;

const FONTS_FOR: Record<FontRole, typeof CURATED_FONTS> = {
  heading: CURATED_FONTS.filter((f) => f.roles.includes("heading")),
  body: CURATED_FONTS.filter((f) => f.roles.includes("body")),
};

function fontNote(match: FontMatch, role: FontRole): string {
  switch (match.kind) {
    case "source":
      return UI.fonts.source(match.source);
    case "nearest":
      return match.why === "unlisted"
        ? UI.fonts.unlisted(match.source, match.family, match.category)
        : UI.fonts.role(match.source, match.family, role);
    case "template":
      return UI.fonts.template(match.family);
  }
}

export interface StyleConfirmProps {
  /** The colours and fonts the scraper counted (`SiteExtract`'s `colours` and `fonts`). */
  site: ScrapedStyleInput;
  /** The template the site is generated with: its palette and fonts are the fallback. */
  template: SiteTemplate;
  /** Called with a choice that passes `scrapedStyleChoiceSchema`. */
  onAccept: (choice: ScrapedStyleChoice) => void;
  /** P7.10: the import screen moves focus to this step's heading. */
  headingRef?: Ref<HTMLHeadingElement>;
}

export function StyleConfirm({
  site,
  template,
  onAccept,
  headingRef,
}: StyleConfirmProps) {
  const id = useId();
  const suggestion = useMemo(
    () => suggestScrapedStyle(site, template),
    [site, template],
  );
  const suggestedColour = suggestion.choice.brandColor ?? TEMPLATE;

  const [colour, setColour] = useState<string>(suggestedColour);
  const [other, setOther] = useState("");
  const [otherTouched, setOtherTouched] = useState(false);
  const [headingFont, setHeadingFont] = useState(suggestion.choice.headingFont);
  const [bodyFont, setBodyFont] = useState(suggestion.choice.bodyFont);
  const otherRef = useRef<HTMLInputElement>(null);

  const otherValid = HEX.test(other.trim());
  const otherError = colour === OTHER && otherTouched && !otherValid;
  const brandColor =
    colour === TEMPLATE
      ? null
      : colour === OTHER
        ? otherValid
          ? other.trim().toLowerCase()
          : undefined // not chosen yet
        : colour;
  const choice: ScrapedStyleChoice | null =
    brandColor === undefined ? null : { brandColor, headingFont, bodyFont };
  // Cheap (a palette is a few hundred colour conversions), so not memoised.
  const used = choice ? scrapedStyleTokens(choice, template) : null;

  function reset() {
    setColour(suggestedColour);
    setOther("");
    setOtherTouched(false);
    setHeadingFont(suggestion.choice.headingFont);
    setBodyFont(suggestion.choice.bodyFont);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = scrapedStyleChoiceSchema.safeParse(choice);
    if (!parsed.success) {
      setOtherTouched(true);
      otherRef.current?.focus();
      return;
    }
    onAccept(parsed.data);
  }

  const ids = {
    title: `${id}-title`,
    colourHint: `${id}-colour-hint`,
    other: `${id}-other`,
    otherHint: `${id}-other-hint`,
    otherError: `${id}-other-error`,
    palette: `${id}-palette`,
    font: (role: FontRole) => `${id}-${role}`,
    fontNote: (role: FontRole) => `${id}-${role}-note`,
  };

  return (
    <section className={styles.panel} aria-labelledby={ids.title}>
      <h2
        id={ids.title}
        ref={headingRef}
        tabIndex={-1}
        className={styles.heading}
      >
        {UI.title}
      </h2>
      <p className={styles.muted}>{UI.intro}</p>

      <form className={styles.form} onSubmit={submit} noValidate>
        <fieldset className={styles.group} aria-describedby={ids.colourHint}>
          <legend className={styles.legend}>{UI.colours.legend}</legend>
          <p id={ids.colourHint} className={styles.hint}>
            {UI.colours.hint}
          </p>
          {suggestion.candidates.length === 0 ? (
            <p className={styles.note}>{UI.colours.none}</p>
          ) : null}
          <div className={styles.choices}>
            {suggestion.candidates.map((candidate) => (
              <label key={candidate.hex} className={styles.choice}>
                <input
                  type="radio"
                  name={`${id}-colour`}
                  value={candidate.hex}
                  checked={colour === candidate.hex}
                  onChange={() => setColour(candidate.hex)}
                />
                {/* The source's own colour, shown as it is. */}
                <span
                  className={styles.swatch}
                  style={{ backgroundColor: candidate.hex }}
                  aria-hidden="true"
                />
                <span className={styles.choiceText}>
                  <span className={styles.code}>{candidate.hex}</span>{" "}
                  <span className={styles.choiceHint}>
                    {candidate.themeColor
                      ? UI.colours.theme
                      : UI.colours.used(candidate.count)}
                  </span>
                </span>
              </label>
            ))}
            <label className={styles.choice}>
              <input
                type="radio"
                name={`${id}-colour`}
                value={TEMPLATE}
                checked={colour === TEMPLATE}
                onChange={() => setColour(TEMPLATE)}
              />
              <span
                className={styles.swatch}
                style={{ backgroundColor: template.tokens.colors.primary }}
                aria-hidden="true"
              />
              <span className={styles.choiceText}>{UI.colours.template}</span>
            </label>
            <label className={styles.choice}>
              <input
                type="radio"
                name={`${id}-colour`}
                value={OTHER}
                checked={colour === OTHER}
                onChange={() => setColour(OTHER)}
              />
              <span className={styles.choiceText}>{UI.colours.other}</span>
            </label>
          </div>
          {colour === OTHER ? (
            <div className={styles.field}>
              <label htmlFor={ids.other} className={styles.label}>
                {UI.colours.otherField}
              </label>
              <p id={ids.otherHint} className={styles.hint}>
                {UI.colours.otherHint}
              </p>
              {otherError ? (
                <p id={ids.otherError} className={styles.error}>
                  {UI.colours.invalid}
                </p>
              ) : null}
              <div className={styles.colorRow}>
                <input
                  ref={otherRef}
                  id={ids.other}
                  className={styles.control}
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={other}
                  aria-describedby={
                    otherError
                      ? `${ids.otherHint} ${ids.otherError}`
                      : ids.otherHint
                  }
                  aria-invalid={otherError ? true : undefined}
                  onChange={(event) => {
                    setOther(event.target.value);
                    setOtherTouched(true);
                  }}
                />
                <input
                  type="color"
                  className={styles.colorPicker}
                  aria-label={UI.colours.pick}
                  value={otherValid ? other.trim().toLowerCase() : "#000000"}
                  onChange={(event) => {
                    setOther(event.target.value);
                    setOtherTouched(true);
                  }}
                />
              </div>
            </div>
          ) : null}
        </fieldset>

        <section className={styles.palette} aria-labelledby={ids.palette}>
          <h3 id={ids.palette} className={styles.subheading}>
            {UI.palette.heading}
          </h3>
          {used ? (
            <>
              <dl className={styles.swatches}>
                {(["primary", "secondary", "background", "text"] as const).map(
                  (key) => {
                    const hex = used.tokens.colors[key];
                    return (
                      <div key={key} className={styles.paletteItem}>
                        <dt className={styles.paletteName}>
                          {UI.palette.names[key]}
                        </dt>
                        <dd className={styles.paletteValue}>
                          {/* A colour of the palette, shown as it is. */}
                          <span
                            className={styles.swatchLarge}
                            style={{ backgroundColor: hex }}
                            aria-hidden="true"
                          />
                          <span className={styles.code}>{hex}</span>
                          {key === "background" ? null : (
                            <span className={styles.choiceHint}>
                              {UI.palette.ratio(
                                contrastRatio(
                                  hex,
                                  used.tokens.colors.background,
                                ),
                              )}
                            </span>
                          )}
                        </dd>
                      </div>
                    );
                  },
                )}
              </dl>
              <div role="status" className={styles.notes}>
                {used.adjusted ? (
                  <p className={styles.warning}>
                    {UI.palette.adjusted(used.adjusted.from, used.adjusted.to)}
                  </p>
                ) : null}
                {used.contrast.passes ? (
                  <p className={styles.success}>{UI.palette.passes}</p>
                ) : null}
              </div>
            </>
          ) : (
            <p role="status" className={styles.muted}>
              {UI.palette.waiting}
            </p>
          )}
        </section>

        <fieldset className={styles.group}>
          <legend className={styles.legend}>{UI.fonts.legend}</legend>
          {(["heading", "body"] as const).map((role) => (
            <div key={role} className={styles.field}>
              <label htmlFor={ids.font(role)} className={styles.label}>
                {role === "heading" ? UI.fonts.heading : UI.fonts.body}
              </label>
              <p id={ids.fontNote(role)} className={styles.hint}>
                {fontNote(suggestion.fonts[role], role)}
              </p>
              <select
                id={ids.font(role)}
                className={styles.control}
                aria-describedby={ids.fontNote(role)}
                value={role === "heading" ? headingFont : bodyFont}
                onChange={(event) =>
                  (role === "heading" ? setHeadingFont : setBodyFont)(
                    event.target.value,
                  )
                }
              >
                {FONTS_FOR[role].map((f) => (
                  <option key={f.family} value={f.family}>
                    {UI.fonts.option(f.family, f.category)}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </fieldset>

        <div className={styles.buttons}>
          <button type="submit" className={styles.primaryButton}>
            {UI.accept}
          </button>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={reset}
          >
            {UI.reset}
          </button>
        </div>
      </form>
    </section>
  );
}
