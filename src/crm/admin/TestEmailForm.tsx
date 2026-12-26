"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FieldDescription, FieldGroup } from "@/components/ui/field";
import { sendTestEmailAction } from "./actions";
import { IDLE, type AdminFormState } from "./form-state";
import { adminStrings } from "./strings";

type Action = (
  previous: AdminFormState,
  data: FormData,
) => Promise<AdminFormState>;

const t = adminStrings.testEmail;

/** The "send test email" button (P6.5b): sends to the administrator's own address. */
export function TestEmailForm({
  action = sendTestEmailAction,
}: {
  action?: Action;
}) {
  const [state, run, pending] = useActionState(action, IDLE);
  return (
    <form action={run} noValidate>
      <FieldGroup className="gap-4">
        <FieldDescription>{t.hint}</FieldDescription>
        {state.status === "error" ? (
          <Alert variant="destructive">{state.message}</Alert>
        ) : null}
        {state.status === "saved" ? (
          <Alert role="status">{state.message}</Alert>
        ) : null}
        <Button
          type="submit"
          size="lg"
          disabled={pending}
          className="self-start"
        >
          {pending ? t.pending : t.submit}
        </Button>
      </FieldGroup>
    </form>
  );
}
