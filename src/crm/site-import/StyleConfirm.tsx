"use client";

import {
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type Ref,
} from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SectionTitle } from "@/crm/PageFrame";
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

/** The fonts of each role, as the Select lists them: "Family (category)". */
const FONT_ITEMS: Record<FontRole, { value: string; label: string }[]> = {
  heading: FONTS_FOR.heading.map((f) => ({
    value: f.family,
    label: UI.fonts.option(f.family, f.category),
  })),
  body: FONTS_FOR.body.map((f) => ({
    value: f.family,
    label: UI.fonts.option(f.family, f.category),
  })),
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
    legend: `${id}-legend`,
    colourHint: `${id}-colour-hint`,
    other: `${id}-other`,
    otherHint: `${id}-other-hint`,
    otherError: `${id}-other-error`,
    palette: `${id}-palette`,
    font: (role: FontRole) => `${id}-${role}`,
    fontNote: (role: FontRole) => `${id}-${role}-note`,
  };

  /** One colour to choose: the dot, the colour as it is, and its words. */
  const choice_ = (
    value: string,
    key: string,
    swatch: string | null,
    children: ReactNode,
  ) => {
    const radioId = `${id}-colour-${key}`;
    return (
      <Field
        key={key}
        orientation="horizontal"
        className="min-h-11 items-center rounded-xl border border-border p-3 has-[[aria-checked=true]]:border-primary"
      >
        <RadioGroupItem id={radioId} value={value} />
        <FieldLabel
          htmlFor={radioId}
          className="min-w-0 flex-1 cursor-pointer items-center gap-3"
        >
          {swatch ? (
            // The source's own colour, shown as it is.
            <span
              className="size-6 flex-none rounded-md border-2 border-border"
              style={{ backgroundColor: swatch }}
              aria-hidden="true"
            />
          ) : null}
          <span className="flex min-w-0 flex-wrap gap-x-2">{children}</span>
        </FieldLabel>
      </Field>
    );
  };

  return (
    <section
      className="flex min-w-0 flex-col gap-3"
      aria-labelledby={ids.title}
    >
      <SectionTitle
        id={ids.title}
        ref={headingRef}
        tabIndex={-1}
        className="outline-none"
      >
        {UI.title}
      </SectionTitle>
      <p className="m-0 text-muted-foreground">{UI.intro}</p>

      <form
        className="flex min-w-0 flex-col gap-6"
        onSubmit={submit}
        noValidate
      >
        <FieldSet className="gap-3" aria-describedby={ids.colourHint}>
          <FieldLegend id={ids.legend} variant="label" className="mb-0">
            {UI.colours.legend}
          </FieldLegend>
          <FieldDescription id={ids.colourHint}>
            {UI.colours.hint}
          </FieldDescription>
          {suggestion.candidates.length === 0 ? (
            <p className="m-0 border-l-4 border-border bg-muted px-3 py-2">
              {UI.colours.none}
            </p>
          ) : null}
          <RadioGroup
            aria-labelledby={ids.legend}
            value={colour}
            onValueChange={(next) => setColour(String(next))}
          >
            {suggestion.candidates.map((candidate) =>
              choice_(
                candidate.hex,
                candidate.hex.slice(1),
                candidate.hex,
                <>
                  <span className="font-mono [overflow-wrap:anywhere]">
                    {candidate.hex}
                  </span>{" "}
                  <span className="text-sm text-muted-foreground">
                    {candidate.themeColor
                      ? UI.colours.theme
                      : UI.colours.used(candidate.count)}
                  </span>
                </>,
              ),
            )}
            {choice_(
              TEMPLATE,
              TEMPLATE,
              template.tokens.colors.primary,
              UI.colours.template,
            )}
            {choice_(OTHER, OTHER, null, UI.colours.other)}
          </RadioGroup>
          {colour === OTHER ? (
            <Field data-invalid={otherError ? "true" : undefined}>
              <FieldLabel htmlFor={ids.other}>
                {UI.colours.otherField}
              </FieldLabel>
              <FieldDescription id={ids.otherHint}>
                {UI.colours.otherHint}
              </FieldDescription>
              <div className="flex gap-2">
                <Input
                  ref={otherRef}
                  id={ids.other}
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
                  className="size-9 flex-none cursor-pointer rounded-lg border border-border bg-transparent p-1 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                  aria-label={UI.colours.pick}
                  value={otherValid ? other.trim().toLowerCase() : "#000000"}
                  onChange={(event) => {
                    setOther(event.target.value);
                    setOtherTouched(true);
                  }}
                />
              </div>
              {otherError ? (
                <FieldError id={ids.otherError} role={undefined}>
                  {UI.colours.invalid}
                </FieldError>
              ) : null}
            </Field>
          ) : null}
        </FieldSet>

        <Card
          role="region"
          aria-labelledby={ids.palette}
          size="sm"
          className="gap-3 px-4"
        >
          <h3 id={ids.palette} className="m-0 text-base font-semibold">
            {UI.palette.heading}
          </h3>
          {used ? (
            <>
              <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-3">
                {(["primary", "secondary", "background", "text"] as const).map(
                  (key) => {
                    const hex = used.tokens.colors[key];
                    return (
                      <div
                        key={key}
                        className="grid min-w-0 content-start gap-1"
                      >
                        <dt className="font-semibold">
                          {UI.palette.names[key]}
                        </dt>
                        <dd className="m-0 grid content-start gap-1">
                          {/* A colour of the palette, shown as it is. */}
                          <span
                            className="h-9 w-full rounded-md border-2 border-border"
                            style={{ backgroundColor: hex }}
                            aria-hidden="true"
                          />
                          <span className="font-mono [overflow-wrap:anywhere]">
                            {hex}
                          </span>
                          {key === "background" ? null : (
                            <span className="text-sm text-muted-foreground">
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
              <div role="status" className="grid gap-2">
                {used.adjusted ? (
                  <p className="m-0 rounded-md border-l-4 border-[var(--crm-color-warning)] bg-[var(--crm-color-warning-bg)] px-3 py-2 text-[var(--crm-color-warning)]">
                    {UI.palette.adjusted(used.adjusted.from, used.adjusted.to)}
                  </p>
                ) : null}
                {used.contrast.passes ? (
                  <p className="m-0 rounded-md border-l-4 border-[var(--crm-color-success)] bg-[var(--crm-color-success-bg)] px-3 py-2 text-[var(--crm-color-success)]">
                    {UI.palette.passes}
                  </p>
                ) : null}
              </div>
            </>
          ) : (
            <p role="status" className="m-0 text-muted-foreground">
              {UI.palette.waiting}
            </p>
          )}
        </Card>

        <FieldSet className="gap-4">
          <FieldLegend variant="label" className="mb-0">
            {UI.fonts.legend}
          </FieldLegend>
          {(["heading", "body"] as const).map((role) => (
            <Field key={role}>
              <FieldLabel htmlFor={ids.font(role)}>
                {role === "heading" ? UI.fonts.heading : UI.fonts.body}
              </FieldLabel>
              <FieldDescription id={ids.fontNote(role)}>
                {fontNote(suggestion.fonts[role], role)}
              </FieldDescription>
              <Select
                items={FONT_ITEMS[role]}
                value={role === "heading" ? headingFont : bodyFont}
                onValueChange={(next) =>
                  (role === "heading" ? setHeadingFont : setBodyFont)(
                    String(next ?? ""),
                  )
                }
              >
                <SelectTrigger
                  id={ids.font(role)}
                  className="w-full"
                  aria-describedby={ids.fontNote(role)}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FONT_ITEMS[role].map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ))}
        </FieldSet>

        <div className="flex flex-wrap gap-3">
          <Button type="submit">{UI.accept}</Button>
          <Button type="button" variant="outline" onClick={reset}>
            {UI.reset}
          </Button>
        </div>
      </form>
    </section>
  );
}
