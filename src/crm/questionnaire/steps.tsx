"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  AUDIENCE_GOALS,
  DEFAULT_TEMPLATE,
  findTemplate,
  FONT_MOODS,
  LANGUAGE_OPTIONS,
  PAGE_OPTIONS,
  QUESTIONNAIRE_LIMITS,
  TEMPLATES,
  THEMES,
  TONE_VOICES,
  type QuestionnaireAnswers,
  type QuestionnaireStep,
  type Theme,
} from "@/spec";
import type { FieldErrors, QuestionnaireDraft } from "./draft";
import { colorsFeedback, fontFeedback, type ColorFeedback } from "./feedback";
import {
  CheckboxGroup,
  ChoiceGroup,
  ConfirmBox,
  controlId,
  OptionalMark,
  RadioGroup,
  SelectField,
  TextAreaField,
  TextField,
} from "./fields";
import { LogoUpload } from "./LogoUpload";
import { PhotosField } from "./PhotosField";
import type { PhotoHost } from "./photo";
import type { LogoHost } from "./logo";
import {
  FIELDS,
  GOAL_LABELS,
  LANGUAGE_LABELS,
  MOOD_LABELS,
  PAGE_LABELS,
  REVIEW_LABELS,
  STEP_LABELS,
  TONE_LABELS,
  UI,
} from "./strings";

/** What every step receives: the draft, a way to change one part of it, and its errors. */
export interface StepProps<K extends keyof QuestionnaireDraft> {
  value: QuestionnaireDraft[K];
  onChange: (value: QuestionnaireDraft[K]) => void;
  errors: FieldErrors;
}

// ---------------------------------------------------------------------------
// Business
// ---------------------------------------------------------------------------

export function BusinessStep({
  value,
  onChange,
  errors,
}: StepProps<"business">) {
  const set = (patch: Partial<typeof value>) =>
    onChange({ ...value, ...patch });
  const f = FIELDS.business;
  return (
    <>
      <TextField
        fieldKey="business.name"
        label={f.name.label}
        hint={f.name.hint}
        error={errors["business.name"]}
        value={value.name}
        onChange={(name) => set({ name })}
        autoComplete="organization"
      />
      <TextAreaField
        fieldKey="business.description"
        label={f.description.label}
        hint={`${f.description.hint} Up to ${QUESTIONNAIRE_LIMITS.description} characters.`}
        error={errors["business.description"]}
        value={value.description}
        onChange={(description) => set({ description })}
        rows={5}
      />
      <TextField
        fieldKey="business.tagline"
        label={f.tagline.label}
        hint={f.tagline.hint}
        error={errors["business.tagline"]}
        optional
        value={value.tagline}
        onChange={(tagline) => set({ tagline })}
      />
      <TextAreaField
        fieldKey="business.address"
        label={f.address.label}
        hint={f.address.hint}
        error={errors["business.address"]}
        optional
        value={value.address}
        onChange={(address) => set({ address })}
      />
      <TextField
        fieldKey="business.location"
        label={f.location.label}
        hint={f.location.hint}
        error={errors["business.location"]}
        optional
        value={value.location}
        onChange={(location) => set({ location })}
        autoComplete="address-level2"
      />
      <TextAreaField
        fieldKey="business.hours"
        label={f.hours.label}
        hint={f.hours.hint}
        error={errors["business.hours"]}
        optional
        value={value.hours}
        onChange={(hours) => set({ hours })}
      />
      <TextField
        fieldKey="business.facebook"
        label={f.facebook.label}
        hint={f.facebook.hint}
        error={errors["business.facebook"]}
        optional
        value={value.facebook}
        onChange={(facebook) => set({ facebook })}
      />
      <TextField
        fieldKey="business.instagram"
        label={f.instagram.label}
        hint={f.instagram.hint}
        error={errors["business.instagram"]}
        optional
        value={value.instagram}
        onChange={(instagram) => set({ instagram })}
      />
      <TextField
        fieldKey="business.otherSocialLabel"
        label={f.otherSocialLabel.label}
        hint={f.otherSocialLabel.hint}
        error={errors["business.otherSocialLabel"]}
        optional
        value={value.otherSocialLabel}
        onChange={(otherSocialLabel) => set({ otherSocialLabel })}
      />
      <TextField
        fieldKey="business.otherSocialLink"
        label={f.otherSocialLink.label}
        hint={f.otherSocialLink.hint}
        error={errors["business.otherSocialLink"]}
        optional
        value={value.otherSocialLink}
        onChange={(otherSocialLink) => set({ otherSocialLink })}
      />
      <TextField
        fieldKey="business.currentWebsite"
        label={f.currentWebsite.label}
        hint={f.currentWebsite.hint}
        error={errors["business.currentWebsite"]}
        optional
        value={value.currentWebsite}
        onChange={(currentWebsite) => set({ currentWebsite })}
      />
      <SelectField
        fieldKey="business.language"
        label={f.language.label}
        hint={f.language.hint}
        error={errors["business.language"]}
        value={value.language}
        onChange={(language) => set({ language })}
        options={LANGUAGE_OPTIONS.map((code) => ({
          value: code,
          label: LANGUAGE_LABELS[code] ?? code,
        }))}
      />
      {/* One of the two is needed (P3.23), so neither is marked optional. */}
      <ChoiceGroup
        fieldKey="business.contact"
        legend={f.contact.legend}
        hint={f.contact.hint}
      >
        <div className="grid gap-6">
          <TextField
            fieldKey="business.email"
            label={f.email.label}
            hint={f.email.hint}
            error={errors["business.email"]}
            type="email"
            inputMode="email"
            autoComplete="email"
            value={value.email}
            onChange={(email) => set({ email })}
          />
          <TextField
            fieldKey="business.phone"
            label={f.phone.label}
            hint={f.phone.hint}
            error={errors["business.phone"]}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={value.phone}
            onChange={(phone) => set({ phone })}
          />
        </div>
      </ChoiceGroup>
    </>
  );
}

// ---------------------------------------------------------------------------
// Services
// ---------------------------------------------------------------------------

export function ServicesStep({
  value,
  onChange,
  errors,
}: StepProps<"services">) {
  const f = FIELDS.services;
  const [status, setStatus] = useState("");
  // The control to focus after the list changed; `n` makes a repeat count.
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => {
    if (focus) document.getElementById(focus.id)?.focus();
  }, [focus]);
  const focusOn = (id: string) =>
    setFocus((current) => ({ id, n: (current?.n ?? 0) + 1 }));

  const atLimit = value.length >= QUESTIONNAIRE_LIMITS.services;
  const listError = errors["services"];

  function add() {
    const key = value.reduce((max, s) => Math.max(max, s.key), 0) + 1;
    onChange([...value, { key, name: "", description: "" }]);
    setStatus("");
    focusOn(controlId(`services.${value.length}.name`));
  }

  function remove(index: number) {
    onChange(value.filter((_, i) => i !== index));
    setStatus(f.removed(index + 1));
    // The add button is always there once a row is removed.
    focusOn(controlId("services"));
  }

  return (
    <>
      {listError ? (
        <FieldError id={`${controlId("services")}-error`} role={undefined}>
          {listError}
        </FieldError>
      ) : null}
      <ol className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-4 p-0">
        {value.map((service, index) => (
          <li key={service.key}>
            <Card size="sm">
              <CardContent className="flex flex-col gap-4">
                <TextField
                  fieldKey={`services.${index}.name`}
                  label={f.name(index + 1)}
                  maxCharacters={QUESTIONNAIRE_LIMITS.serviceName}
                  error={errors[`services.${index}.name`]}
                  value={service.name}
                  onChange={(name) =>
                    onChange(
                      value.map((s, i) => (i === index ? { ...s, name } : s)),
                    )
                  }
                />
                <TextAreaField
                  fieldKey={`services.${index}.description`}
                  label={f.description(index + 1)}
                  maxCharacters={QUESTIONNAIRE_LIMITS.serviceDescription}
                  hint={f.descriptionHint}
                  error={errors[`services.${index}.description`]}
                  optional
                  rows={3}
                  value={service.description}
                  onChange={(description) =>
                    onChange(
                      value.map((s, i) =>
                        i === index ? { ...s, description } : s,
                      ),
                    )
                  }
                />
                {value.length > 1 ? (
                  <Button
                    type="button"
                    variant="destructive"
                    className="self-end"
                    onClick={() => remove(index)}
                  >
                    {f.remove(index + 1)}
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          </li>
        ))}
      </ol>
      {/* Said to screen readers only: the row has gone and focus moves to the add button. */}
      <p role="status" className="sr-only">
        {status}
      </p>
      <Button
        type="button"
        id={controlId("services")}
        variant="outline"
        className="self-start"
        onClick={add}
        disabled={atLimit}
        aria-describedby={
          atLimit ? `${controlId("services")}-limit` : undefined
        }
      >
        {f.add}
      </Button>
      {atLimit ? (
        <FieldDescription id={`${controlId("services")}-limit`}>
          {f.limit(QUESTIONNAIRE_LIMITS.services)}
        </FieldDescription>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// Proof (P3.25a)
// ---------------------------------------------------------------------------

export function ProofStep({
  value,
  onChange,
  errors,
  photoHost = null,
}: StepProps<"proof"> & { photoHost?: PhotoHost | null }) {
  const f = FIELDS.proof;
  const r = f.reviews;
  const [status, setStatus] = useState("");
  // The control to focus after the list changed; `n` makes a repeat count.
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => {
    if (focus) document.getElementById(focus.id)?.focus();
  }, [focus]);
  const focusOn = (id: string) =>
    setFocus((current) => ({ id, n: (current?.n ?? 0) + 1 }));

  const { reviews } = value;
  const atLimit = reviews.length >= QUESTIONNAIRE_LIMITS.reviews;
  const set = (patch: Partial<typeof value>) =>
    onChange({ ...value, ...patch });
  const change = (index: number, patch: Partial<(typeof reviews)[number]>) =>
    set({
      reviews: reviews.map((item, i) =>
        i === index ? { ...item, ...patch } : item,
      ),
    });

  function add() {
    const key = reviews.reduce((max, item) => Math.max(max, item.key), 0) + 1;
    set({ reviews: [...reviews, { key, quote: "", name: "", role: "" }] });
    setStatus("");
    focusOn(controlId(`proof.reviews.${reviews.length}.quote`));
  }

  function remove(index: number) {
    set({ reviews: reviews.filter((_, i) => i !== index) });
    setStatus(r.removed(index + 1));
    // The add button is always there once a row is removed.
    focusOn(controlId("proof.reviews"));
  }

  return (
    <>
      <TextAreaField
        fieldKey="proof.difference"
        label={f.difference.label}
        hint={f.difference.hint}
        error={errors["proof.difference"]}
        optional
        maxCharacters={QUESTIONNAIRE_LIMITS.difference}
        rows={3}
        value={value.difference}
        onChange={(difference) => set({ difference })}
      />
      <TextAreaField
        fieldKey="proof.qualifications"
        label={f.qualifications.label}
        hint={f.qualifications.hint}
        error={errors["proof.qualifications"]}
        optional
        maxCharacters={QUESTIONNAIRE_LIMITS.qualifications}
        rows={2}
        value={value.qualifications}
        onChange={(qualifications) => set({ qualifications })}
      />
      <TextField
        fieldKey="proof.yearsTrading"
        label={f.yearsTrading.label}
        hint={f.yearsTrading.hint}
        error={errors["proof.yearsTrading"]}
        optional
        inputMode="numeric"
        autoComplete="off"
        value={value.yearsTrading}
        onChange={(yearsTrading) => set({ yearsTrading })}
      />
      <ChoiceGroup
        fieldKey="proof.reviews"
        legend={r.legend}
        hint={r.hint}
        error={errors["proof.reviews"]}
      >
        {reviews.length > 0 ? (
          <ol className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-4 p-0">
            {reviews.map((review, index) => (
              <li key={review.key}>
                <Card size="sm">
                  <CardContent className="flex flex-col gap-4">
                    <TextAreaField
                      fieldKey={`proof.reviews.${index}.quote`}
                      label={r.quote(index + 1)}
                      maxCharacters={QUESTIONNAIRE_LIMITS.reviewQuote}
                      error={errors[`proof.reviews.${index}.quote`]}
                      rows={3}
                      value={review.quote}
                      onChange={(quote) => change(index, { quote })}
                    />
                    <TextField
                      fieldKey={`proof.reviews.${index}.name`}
                      label={r.name(index + 1)}
                      maxCharacters={QUESTIONNAIRE_LIMITS.reviewName}
                      error={errors[`proof.reviews.${index}.name`]}
                      autoComplete="off"
                      value={review.name}
                      onChange={(name) => change(index, { name })}
                    />
                    <TextField
                      fieldKey={`proof.reviews.${index}.role`}
                      label={r.role(index + 1)}
                      hint={r.roleHint}
                      maxCharacters={QUESTIONNAIRE_LIMITS.reviewRole}
                      error={errors[`proof.reviews.${index}.role`]}
                      optional
                      autoComplete="off"
                      value={review.role}
                      onChange={(role) => change(index, { role })}
                    />
                    <Button
                      type="button"
                      variant="destructive"
                      className="self-end"
                      onClick={() => remove(index)}
                    >
                      {r.remove(index + 1)}
                    </Button>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ol>
        ) : null}
        {/* Said to screen readers only: the row has gone and focus moves to the add button. */}
        <p role="status" className="sr-only">
          {status}
        </p>
        <Button
          type="button"
          id={controlId("proof.reviews")}
          variant="outline"
          className="self-start"
          onClick={add}
          disabled={atLimit}
          aria-describedby={
            atLimit ? `${controlId("proof.reviews")}-limit` : undefined
          }
        >
          {r.add}
        </Button>
        {atLimit ? (
          <FieldDescription id={`${controlId("proof.reviews")}-limit`}>
            {r.limit(QUESTIONNAIRE_LIMITS.reviews)}
          </FieldDescription>
        ) : null}
        {reviews.length > 0 ? (
          <ConfirmBox
            fieldKey="proof.reviewsAgreed"
            label={f.agreed.label}
            hint={f.agreed.hint}
            error={errors["proof.reviewsAgreed"]}
            checked={value.reviewsAgreed}
            onChange={(reviewsAgreed) => set({ reviewsAgreed })}
          />
        ) : null}
      </ChoiceGroup>
      <PhotosField
        photos={value.photos}
        onChange={(photos) => set({ photos })}
        errors={errors}
        host={photoHost}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Audience
// ---------------------------------------------------------------------------

export function AudienceStep({
  value,
  onChange,
  errors,
}: StepProps<"audience">) {
  const f = FIELDS.audience;
  return (
    <>
      <TextAreaField
        fieldKey="audience.description"
        label={f.description.label}
        hint={f.description.hint}
        error={errors["audience.description"]}
        value={value.description}
        onChange={(description) => onChange({ ...value, description })}
        rows={4}
      />
      <CheckboxGroup
        fieldKey="audience.goals"
        legend={f.goals.legend}
        hint={f.goals.hint}
        error={errors["audience.goals"]}
        values={value.goals}
        onChange={(goals) =>
          // Keep the order the boxes were ticked in: the first is the main one.
          onChange({ ...value, goals: goals as typeof value.goals })
        }
        choices={AUDIENCE_GOALS.map((goal) => ({
          value: goal,
          label: GOAL_LABELS[goal],
          // A link is asked for right under its goal, only while it is ticked (P3.24).
          ...(goal === "book"
            ? {
                below: (
                  <TextField
                    fieldKey="audience.bookingLink"
                    label={f.bookingLink.label}
                    hint={f.bookingLink.hint}
                    error={errors["audience.bookingLink"]}
                    optional
                    type="url"
                    inputMode="url"
                    autoComplete="off"
                    value={value.bookingLink}
                    onChange={(bookingLink) =>
                      onChange({ ...value, bookingLink })
                    }
                  />
                ),
              }
            : goal === "buy"
              ? {
                  below: (
                    <TextField
                      fieldKey="audience.shopLink"
                      label={f.shopLink.label}
                      hint={f.shopLink.hint}
                      error={errors["audience.shopLink"]}
                      optional
                      type="url"
                      inputMode="url"
                      autoComplete="off"
                      value={value.shopLink}
                      onChange={(shopLink) => onChange({ ...value, shopLink })}
                    />
                  ),
                }
              : {}),
        }))}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Tone
// ---------------------------------------------------------------------------

export function ToneStep({ value, onChange, errors }: StepProps<"tone">) {
  const f = FIELDS.tone;
  return (
    <>
      <CheckboxGroup
        fieldKey="tone.voices"
        legend={f.voices.legend}
        hint={f.voices.hint}
        error={errors["tone.voices"]}
        values={value.voices}
        onChange={(voices) =>
          // Keep the order the boxes were ticked in: the first matters most.
          onChange({ ...value, voices: voices as typeof value.voices })
        }
        choices={TONE_VOICES.map((voice) => ({
          value: voice,
          label: TONE_LABELS[voice].label,
          hint: TONE_LABELS[voice].hint,
        }))}
      />
      <TextAreaField
        fieldKey="tone.notes"
        label={f.notes.label}
        hint={f.notes.hint}
        error={errors["tone.notes"]}
        optional
        rows={3}
        value={value.notes}
        onChange={(notes) => onChange({ ...value, notes })}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

export function PagesStep({ value, onChange, errors }: StepProps<"pages">) {
  const f = FIELDS.pages;
  return (
    <CheckboxGroup
      fieldKey="pages.wanted"
      legend={f.legend}
      hint={f.hint}
      error={errors["pages.wanted"]}
      values={value}
      onChange={(wanted) =>
        // Keep the order of the list, whatever order the boxes were ticked in.
        onChange(PAGE_OPTIONS.filter((page) => wanted.includes(page)))
      }
      choices={PAGE_OPTIONS.map((page) => ({
        value: page,
        label: PAGE_LABELS[page],
        disabled: page === "home",
        ...(page === "home" ? { note: f.homeNote } : {}),
      }))}
    />
  );
}

// ---------------------------------------------------------------------------
// Brand style
// ---------------------------------------------------------------------------

type ColorKey =
  "brandColor" | "secondaryColor" | "backgroundColor" | "textColor";

/** One colour: a hex field, a picker, what it will look like, and Clear Colour. */
function ColorField({
  name,
  value,
  error,
  feedback,
  onChange,
}: {
  name: ColorKey;
  value: string;
  error: string | undefined;
  feedback: ColorFeedback;
  onChange: (value: string) => void;
}) {
  const f = FIELDS.brand[name];
  const key = `brand.${name}`;
  const feedbackId = `${controlId(key)}-feedback`;
  const pickerValue = /^#[0-9a-fA-F]{6}$/.test(value.trim())
    ? value.trim().toLowerCase()
    : "#000000";
  return (
    <Field data-invalid={error ? "true" : undefined}>
      <FieldLabel htmlFor={controlId(key)}>
        {f.label}
        <OptionalMark />
      </FieldLabel>
      <FieldDescription id={`${controlId(key)}-hint`}>
        {f.hint}
      </FieldDescription>
      {error ? (
        <FieldError id={`${controlId(key)}-error`} role={undefined}>
          {error}
        </FieldError>
      ) : null}
      <div className="flex gap-2">
        <Input
          id={controlId(key)}
          type="text"
          inputMode="text"
          autoComplete="off"
          spellCheck={false}
          value={value}
          aria-describedby={[
            `${controlId(key)}-hint`,
            error ? `${controlId(key)}-error` : "",
            feedbackId,
          ]
            .filter(Boolean)
            .join(" ")}
          aria-invalid={error ? true : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
        {/* The browser's own colour picker: the shadcn set has none. */}
        <input
          type="color"
          className="size-9 shrink-0 cursor-pointer rounded-4xl border border-border bg-input/30 p-1 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          aria-label={f.pick}
          value={pickerValue}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
      <div id={feedbackId} role="status" className="empty:hidden">
        {feedback.kind === "ok" || feedback.kind === "adjusted" ? (
          <FeedbackNote kind={feedback.kind}>{feedback.message}</FeedbackNote>
        ) : null}
      </div>
      {feedback.kind === "adjusted" ? (
        // The two colours are the person's own data, shown as they are.
        <p className="m-0 flex gap-2" aria-hidden="true">
          <span
            className="h-6 w-11 rounded-lg border border-border"
            style={{ backgroundColor: value.trim() }}
          />
          <span
            className="h-6 w-11 rounded-lg border border-border"
            style={{ backgroundColor: feedback.suggestion }}
          />
        </p>
      ) : null}
      {feedback.kind !== "empty" ? (
        <Button
          type="button"
          variant="link"
          className="justify-start px-0"
          onClick={() => onChange("")}
        >
          {f.clear}
        </Button>
      ) : null}
    </Field>
  );
}

/**
 * What a colour or a font will look like. `data-feedback` names the kind
 * (ok, adjusted, curated, unlisted); a change of colour or font is said by the
 * live region around it, so the note is plain text on a quiet background.
 */
function FeedbackNote({
  kind,
  children,
}: {
  kind: string;
  children: ReactNode;
}) {
  const warn = kind === "adjusted" || kind === "unlisted";
  return (
    <p
      data-feedback={kind}
      className={
        warn
          ? "m-0 rounded-lg border border-border bg-muted px-3 py-2 text-sm font-medium"
          : "m-0 rounded-lg border border-border bg-card px-3 py-2 text-sm"
      }
    >
      {children}
    </p>
  );
}

const COLOR_KEYS: readonly ColorKey[] = [
  "brandColor",
  "secondaryColor",
  "backgroundColor",
  "textColor",
];

export function BrandStep({
  value,
  onChange,
  errors,
  logoHost = null,
}: StepProps<"brand"> & { logoHost?: LogoHost | null }) {
  const f = FIELDS.brand;
  const set = (patch: Partial<typeof value>) =>
    onChange({ ...value, ...patch });
  const colors = colorsFeedback(value, value.theme);
  const font = value.fontMood
    ? fontFeedback({
        fontMood: value.fontMood,
        ...(value.fontName.trim() ? { fontName: value.fontName } : {}),
      })
    : null;

  return (
    <>
      {/* The look comes first: it is the base the colours and fonts below are laid over. */}
      <RadioGroup
        fieldKey="brand.template"
        legend={f.template.legend}
        hint={f.template.hint}
        error={errors["brand.template"]}
        value={value.template}
        onChange={(template) => set({ template })}
        choices={TEMPLATES.map((template) => ({
          value: template.id,
          label: template.name,
          hint: template.description,
        }))}
      />

      <LogoUpload
        value={value.logo}
        onChange={(logo) => set({ logo })}
        host={logoHost}
      />

      {COLOR_KEYS.map((name) => (
        <Fragment key={name}>
          {/* The theme decides what the background is, so it is asked just before it. */}
          {name === "backgroundColor" ? (
            <RadioGroup
              fieldKey="brand.theme"
              legend={f.theme.legend}
              hint={f.theme.hint}
              error={errors["brand.theme"]}
              value={value.theme}
              onChange={(theme) => set({ theme: theme as Theme })}
              choices={THEMES.map((theme) => ({
                value: theme,
                label: f.theme[theme].label,
                hint: f.theme[theme].hint,
              }))}
            />
          ) : null}
          <ColorField
            name={name}
            value={value[name]}
            error={errors[`brand.${name}`]}
            feedback={colors[name]}
            onChange={(next) => set({ [name]: next })}
          />
        </Fragment>
      ))}

      <RadioGroup
        fieldKey="brand.fontMood"
        legend={f.fontMood.legend}
        hint={f.fontMood.hint}
        error={errors["brand.fontMood"]}
        value={value.fontMood}
        onChange={(fontMood) =>
          set({ fontMood: fontMood as typeof value.fontMood })
        }
        choices={FONT_MOODS.map((mood) => ({
          value: mood,
          label: MOOD_LABELS[mood].label,
          hint: MOOD_LABELS[mood].hint,
        }))}
      />

      <TextField
        fieldKey="brand.fontName"
        label={f.fontName.label}
        hint={f.fontName.hint}
        error={errors["brand.fontName"]}
        optional
        value={value.fontName}
        onChange={(fontName) => set({ fontName })}
      />
      <div role="status" className="empty:hidden">
        {font ? (
          <FeedbackNote kind={font.kind}>{font.message}</FeedbackNote>
        ) : null}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Review
// ---------------------------------------------------------------------------

interface ReviewProps {
  answers: QuestionnaireAnswers;
  onEdit: (step: QuestionnaireStep) => void;
}

function Row({ label, value }: { label: string; value: string | undefined }) {
  return (
    <div className="grid min-w-0 gap-1 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-3">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="m-0 [overflow-wrap:anywhere]">
        {value ?? (
          <span className="text-muted-foreground">{UI.notProvided}</span>
        )}
      </dd>
    </div>
  );
}

export function ReviewStep({ answers, onEdit }: ReviewProps) {
  const { business, services, audience, tone, pages, brand, proof } = answers;
  const section = (step: QuestionnaireStep, rows: ReactNode) => (
    <Card size="sm" key={step}>
      <CardContent>
        <section
          className="flex flex-col gap-3"
          aria-labelledby={`review-${step}`}
        >
          <div className="flex items-center justify-between gap-3">
            <h3
              id={`review-${step}`}
              className="m-0 font-heading text-base font-semibold"
            >
              {STEP_LABELS[step]}
            </h3>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onEdit(step)}
            >
              {UI.edit} <span className="sr-only">{STEP_LABELS[step]}</span>
            </Button>
          </div>
          <dl className="m-0 grid gap-3">{rows}</dl>
        </section>
      </CardContent>
    </Card>
  );
  const L = REVIEW_LABELS;
  return (
    <>
      {section(
        "business",
        <>
          <Row label={L.name} value={business.name} />
          <Row label={L.description} value={business.description} />
          <Row label={L.tagline} value={business.tagline} />
          <Row label={L.address} value={business.address} />
          <Row label={L.location} value={business.location} />
          <Row label={L.hours} value={business.hours} />
          <Row label={L.facebook} value={business.facebook} />
          <Row label={L.instagram} value={business.instagram} />
          <Row label={L.otherSocialLabel} value={business.otherSocialLabel} />
          <Row label={L.otherSocialLink} value={business.otherSocialLink} />
          <Row label={L.currentWebsite} value={business.currentWebsite} />
          <Row
            label={L.language}
            value={LANGUAGE_LABELS[business.language] ?? business.language}
          />
          <Row label={L.email} value={business.email} />
          <Row label={L.phone} value={business.phone} />
        </>,
      )}
      {section(
        "services",
        services.items.map((item, index) => (
          <Row
            key={index}
            label={`${L.services} ${index + 1}`}
            value={
              item.description ? `${item.name}: ${item.description}` : item.name
            }
          />
        )),
      )}
      {section(
        "audience",
        <>
          <Row label={L.audience} value={audience.description} />
          <Row
            label={L.goals}
            value={audience.goals.map((goal) => GOAL_LABELS[goal]).join(", ")}
          />
          {audience.goals.includes("book") ? (
            <Row label={L.bookingLink} value={audience.bookingLink} />
          ) : null}
          {audience.goals.includes("buy") ? (
            <Row label={L.shopLink} value={audience.shopLink} />
          ) : null}
        </>,
      )}
      {section(
        "tone",
        <>
          <Row
            label={L.voices}
            value={tone.voices
              .map((voice) => TONE_LABELS[voice].label)
              .join(", ")}
          />
          <Row label={L.notes} value={tone.notes} />
        </>,
      )}
      {section(
        "pages",
        <Row
          label={L.pages}
          value={pages.wanted.map((page) => PAGE_LABELS[page]).join(", ")}
        />,
      )}
      {section(
        "proof",
        <>
          <Row label={L.difference} value={proof?.difference} />
          <Row label={L.qualifications} value={proof?.qualifications} />
          <Row
            label={L.yearsTrading}
            value={
              proof?.yearsTrading === undefined
                ? undefined
                : String(proof.yearsTrading)
            }
          />
          {proof?.reviews?.length ? (
            proof.reviews.map((review, index) => (
              <Row
                key={index}
                label={`${L.review} ${index + 1}`}
                value={`${review.quote} — ${review.name}${review.role ? `, ${review.role}` : ""}`}
              />
            ))
          ) : (
            <Row label={L.reviews} value={undefined} />
          )}
          {/* Only when there are photos: a step with none reads as before. */}
          {proof?.photos?.map((photo, index) => (
            <Row
              key={`photo-${index}`}
              label={`${L.photo} ${index + 1}`}
              value={photo.alt}
            />
          ))}
        </>,
      )}
      {section(
        "brand",
        <>
          <Row label={L.logo} value={brand.logo ? "Uploaded" : undefined} />
          <Row
            label={L.template}
            value={
              (brand.template && findTemplate(brand.template)?.name) ||
              DEFAULT_TEMPLATE.name
            }
          />
          <Row label={L.brandColor} value={brand.brandColor} />
          <Row label={L.secondaryColor} value={brand.secondaryColor} />
          <Row label={L.backgroundColor} value={brand.backgroundColor} />
          <Row label={L.textColor} value={brand.textColor} />
          <Row
            label={L.theme}
            value={FIELDS.brand.theme[brand.theme ?? "light"].label}
          />
          <Row label={L.fontMood} value={MOOD_LABELS[brand.fontMood].label} />
          <Row label={L.fontName} value={brand.fontName} />
        </>,
      )}
    </>
  );
}
