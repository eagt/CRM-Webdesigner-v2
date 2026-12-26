"use client";

import { useActionState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { FormTextField } from "@/components/forms/FormTextField";
import { useFocusFirstError } from "@/components/forms/use-focus-first-error";
import { submitContactAction } from "./actions";
import { INITIAL_CONTACT, type ContactState } from "./contact-state";
import { contactStrings as t } from "./strings";

/** The pattern: `useActionState` + server action + Field components. `noValidate` leaves validation to Zod on the server. */
export function ContactForm({
  action = submitContactAction,
}: {
  action?: (previous: ContactState, data: FormData) => Promise<ContactState>;
}) {
  const [state, run, pending] = useActionState(action, INITIAL_CONTACT);
  const form = useRef<HTMLFormElement>(null);
  useFocusFirstError(form, state.errors);
  return (
    <form ref={form} action={run} noValidate>
      <FieldGroup>
        {state.status === "saved" ? <p role="status">{t.saved}</p> : null}
        <FormTextField
          name="name"
          label={t.name}
          autoComplete="name"
          error={state.errors.name}
          defaultValue={state.values.name}
        />
        <FormTextField
          name="email"
          label={t.email}
          type="email"
          autoComplete="email"
          description={t.emailHint}
          error={state.errors.email}
          defaultValue={state.values.email}
        />
        <FormTextField
          name="message"
          label={t.message}
          multiline
          error={state.errors.message}
          defaultValue={state.values.message}
        />
        <Button type="submit" disabled={pending}>
          {pending ? t.sending : t.send}
        </Button>
      </FieldGroup>
    </form>
  );
}

export function FormPatternPreview() {
  return (
    <main id="main" className="flex max-w-xl flex-col gap-6 p-4">
      <h1>{t.heading}</h1>
      <ContactForm />
    </main>
  );
}
