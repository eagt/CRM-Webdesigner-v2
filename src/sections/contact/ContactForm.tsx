"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type SyntheticEvent,
} from "react";
import type { Form, FormField } from "@/spec";
import { uiText } from "../shared/strings";

type Status = "idle" | "sending" | "success" | "error";
type FieldErrors = Readonly<Record<string, string>>;

interface ContactFormProps {
  form: Form;
  /** Prefix for element ids, so two forms on one page never clash. */
  idPrefix: string;
  /** Id of the section heading that names the form. */
  labelledBy: string;
}

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/**
 * A form that posts to the third-party endpoint stored in the spec
 * (`form.endpoint`, never our domain), so it works on an exported site.
 *
 * - **Without JavaScript** it is a plain HTML form (`action`, `method=post`):
 *   the browser validates and sends it, and the service shows its own thanks.
 * - **With JavaScript** the same form is sent with `fetch` (JSON answer asked
 *   for), so the visitor stays on the page. Validation messages replace the
 *   browser's pop-ups: each invalid field gets `aria-invalid`, its message is
 *   linked with `aria-describedby`, and focus moves to the first one. The
 *   result is announced in a `role="status"` region (success, and the focus
 *   moves there) or a `role="alert"` (the send failed; the entries are kept).
 *
 * Provider extras (P9.11): `form.hiddenFields` are written as hidden inputs
 * and `form.honeypot` as an empty trap input that people cannot see or reach
 * (`aria-hidden`, `tabIndex -1`, hidden by `.contact__trap`). Both go with
 * the answers, in the plain post and in the `fetch`.
 */
export function ContactForm({ form, idPrefix, labelledBy }: ContactFormProps) {
  const [status, setStatus] = useState<Status>("idle");
  const [errors, setErrors] = useState<FieldErrors>({});
  const statusRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (status === "success") statusRef.current?.focus();
  }, [status]);

  const fieldId = (field: FormField) => `${idPrefix}-${field.id}`;

  /** Replace the browser's validation pop-up with our own message. */
  function onInvalid(event: SyntheticEvent<Control>) {
    event.preventDefault();
    const control = event.currentTarget;
    const field = form.fields.find((f) => f.id === control.name);
    if (!field) return;
    const message = control.validity.valueMissing
      ? uiText.fieldRequired(field.label)
      : field.type === "email"
        ? uiText.invalidEmail
        : control.validationMessage;
    setErrors((previous) => ({ ...previous, [field.id]: message }));
    // The browser reports every invalid field; focus the first one only.
    if (control === formRef.current?.querySelector(":invalid")) control.focus();
  }

  /** A field that is being corrected is no longer in error. */
  function onInput(event: FormEvent<HTMLFormElement>) {
    const name = (event.target as Control).name;
    setErrors((previous) => {
      if (!(name in previous)) return previous;
      const { [name]: _removed, ...rest } = previous;
      void _removed;
      return rest;
    });
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors({});
    setStatus("sending");
    try {
      const response = await fetch(form.endpoint, {
        method: "POST",
        body: new FormData(event.currentTarget),
        headers: { Accept: "application/json" },
      });
      setStatus(response.ok ? "success" : "error");
    } catch {
      setStatus("error");
    }
  }

  return (
    <div className="contact__form-wrap">
      <div
        ref={statusRef}
        role="status"
        tabIndex={-1}
        className="contact__status"
      >
        {status === "success" ? (
          <p className="contact__success">{form.successMessage}</p>
        ) : null}
      </div>
      {status === "success" ? null : (
        <form
          ref={formRef}
          className="contact__form"
          action={form.endpoint}
          method="post"
          aria-labelledby={labelledBy}
          onInput={onInput}
          onSubmit={onSubmit}
        >
          {form.fields.some((f) => f.required) ? (
            <p className="section-text section-text--muted">
              {uiText.requiredNote}
            </p>
          ) : null}
          {Object.entries(form.hiddenFields ?? {}).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          {form.honeypot ? (
            <div className="contact__trap" aria-hidden="true">
              <input
                type="text"
                name={form.honeypot}
                tabIndex={-1}
                autoComplete="off"
                defaultValue=""
              />
            </div>
          ) : null}
          {form.fields.map((field) => (
            <Field
              key={field.id}
              field={field}
              id={fieldId(field)}
              error={errors[field.id]}
              onInvalid={onInvalid}
            />
          ))}
          {status === "error" ? (
            <p role="alert" className="contact__alert">
              {uiText.sendError}
            </p>
          ) : null}
          <div className="section-actions">
            <button
              type="submit"
              className="section-button section-button--primary"
              disabled={status === "sending"}
            >
              {status === "sending" ? uiText.sending : uiText.send}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function Field({
  field,
  id,
  error,
  onInvalid,
}: {
  field: FormField;
  id: string;
  error: string | undefined;
  onInvalid: (event: SyntheticEvent<Control>) => void;
}) {
  const errorId = `${id}-error`;
  const shared = {
    id,
    name: field.id,
    required: field.required,
    onInvalid,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? errorId : undefined,
  } as const;
  const label = (
    <>
      {field.label}
      {field.required ? (
        <span className="contact__star" aria-hidden="true">
          {" *"}
        </span>
      ) : null}
    </>
  );

  let control;
  switch (field.type) {
    case "textarea":
      control = <textarea {...shared} className="contact__control" rows={5} />;
      break;
    case "select":
      control = (
        <select {...shared} className="contact__control" defaultValue="">
          <option value="">{uiText.choose}</option>
          {field.options?.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      );
      break;
    case "checkbox":
      control = (
        <input
          {...shared}
          type="checkbox"
          className="contact__control contact__control--checkbox"
        />
      );
      break;
    default:
      control = (
        <input
          {...shared}
          type={field.type}
          className="contact__control"
          autoComplete={
            field.type === "email"
              ? "email"
              : field.type === "tel"
                ? "tel"
                : undefined
          }
        />
      );
  }

  return (
    <div
      className={`contact__field${field.type === "checkbox" ? " contact__field--checkbox" : ""}`}
    >
      {field.type === "checkbox" ? (
        <>
          {control}
          <label htmlFor={id} className="contact__label">
            {label}
          </label>
        </>
      ) : (
        <>
          <label htmlFor={id} className="contact__label">
            {label}
          </label>
          {control}
        </>
      )}
      {error ? (
        <p id={errorId} className="contact__error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
