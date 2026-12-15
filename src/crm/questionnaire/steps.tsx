"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";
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
  controlId,
  RadioGroup,
  SelectField,
  TextAreaField,
  TextField,
} from "./fields";
import { LogoUpload } from "./LogoUpload";
import type { LogoHost } from "./logo";
import styles from "./questionnaire.module.css";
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
      <TextField
        fieldKey="business.email"
        label={f.email.label}
        hint={f.email.hint}
        error={errors["business.email"]}
        optional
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
        optional
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        value={value.phone}
        onChange={(phone) => set({ phone })}
      />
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
        <p className={styles.error} id={`${controlId("services")}-error`}>
          {listError}
        </p>
      ) : null}
      <ol className={styles.serviceList}>
        {value.map((service, index) => (
          <li key={service.key} className={styles.serviceItem}>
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
              <button
                type="button"
                className={styles.dangerButton}
                onClick={() => remove(index)}
              >
                {f.remove(index + 1)}
              </button>
            ) : null}
          </li>
        ))}
      </ol>
      <p role="status" className={styles.status}>
        {status}
      </p>
      <button
        type="button"
        id={controlId("services")}
        className={styles.secondaryButton}
        onClick={add}
        disabled={atLimit}
        aria-describedby={
          atLimit ? `${controlId("services")}-limit` : undefined
        }
      >
        {f.add}
      </button>
      {atLimit ? (
        <p id={`${controlId("services")}-limit`} className={styles.hint}>
          {f.limit(QUESTIONNAIRE_LIMITS.services)}
        </p>
      ) : null}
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
    <div className={styles.field}>
      <label htmlFor={controlId(key)} className={styles.label}>
        {f.label}
        <span className={styles.optional}> ({UI.optional})</span>
      </label>
      <p id={`${controlId(key)}-hint`} className={styles.hint}>
        {f.hint}
      </p>
      {error ? (
        <p id={`${controlId(key)}-error`} className={styles.error}>
          {error}
        </p>
      ) : null}
      <div className={styles.colorRow}>
        <input
          id={controlId(key)}
          className={styles.control}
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
        <input
          type="color"
          className={styles.colorPicker}
          aria-label={f.pick}
          value={pickerValue}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
      <div id={feedbackId} role="status" className={styles.feedback}>
        {feedback.kind === "ok" || feedback.kind === "adjusted" ? (
          <p
            className={
              feedback.kind === "adjusted" ? styles.warning : styles.success
            }
            data-feedback={feedback.kind}
          >
            {feedback.message}
          </p>
        ) : null}
      </div>
      {feedback.kind === "adjusted" ? (
        // The two colours are the person's own data, shown as they are.
        <p className={styles.swatches} aria-hidden="true">
          <span
            className={styles.swatch}
            style={{ backgroundColor: value.trim() }}
          />
          <span
            className={styles.swatch}
            style={{ backgroundColor: feedback.suggestion }}
          />
        </p>
      ) : null}
      {feedback.kind !== "empty" ? (
        <button
          type="button"
          className={styles.linkButton}
          onClick={() => onChange("")}
        >
          {f.clear}
        </button>
      ) : null}
    </div>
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

      <TextField
        fieldKey="brand.logoUrl"
        label={f.logoUrl.label}
        hint={f.logoUrl.hint}
        error={errors["brand.logoUrl"]}
        optional
        type="url"
        inputMode="url"
        value={value.logoUrl}
        onChange={(logoUrl) => set({ logoUrl })}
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
      <div role="status" className={styles.feedback}>
        {font ? (
          <p
            className={
              font.kind === "unlisted" ? styles.warning : styles.success
            }
            data-feedback={font.kind}
          >
            {font.message}
          </p>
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
    <div className={styles.reviewRow}>
      <dt>{label}</dt>
      <dd>{value ?? <span className={styles.muted}>{UI.notProvided}</span>}</dd>
    </div>
  );
}

export function ReviewStep({ answers, onEdit }: ReviewProps) {
  const { business, services, audience, tone, pages, brand } = answers;
  const section = (step: QuestionnaireStep, rows: ReactNode) => (
    <section
      className={styles.reviewSection}
      aria-labelledby={`review-${step}`}
    >
      <div className={styles.reviewHeading}>
        <h3 id={`review-${step}`}>{STEP_LABELS[step]}</h3>
        <button
          type="button"
          className={styles.linkButton}
          onClick={() => onEdit(step)}
        >
          {UI.edit}{" "}
          <span className={styles.visuallyHidden}>{STEP_LABELS[step]}</span>
        </button>
      </div>
      <dl className={styles.reviewRows}>{rows}</dl>
    </section>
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
          <Row label={L.location} value={business.location} />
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
        "brand",
        <>
          <Row
            label={L.logoUrl}
            value={brand.logo ? "Uploaded" : brand.logoUrl}
          />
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
