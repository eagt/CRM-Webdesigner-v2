"use client";

import { useActionState, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { changeRoleAction } from "./actions";
import { IDLE, type AdminFormState } from "./form-state";
import { ROLE_OPTIONS } from "./roles";
import { adminStrings } from "./strings";

type Action = (
  previous: AdminFormState,
  data: FormData,
) => Promise<AdminFormState>;

const t = adminStrings;

/** The Select wants a list it may own, not the readonly tuple. */
const ROLES = ROLE_OPTIONS.map((option) => ({ ...option }));

/**
 * Change one person's role (P5.6). The server refuses the last administrator.
 * The Select posts `role` through its own hidden input, so the action reads
 * the same form as before (UI4.3). It is controlled, so a refused save leaves
 * the role that was tried on show next to the reason.
 */
export function RoleForm({
  userId,
  role,
  action = changeRoleAction,
}: {
  userId: string;
  role: string;
  action?: Action;
}) {
  const [state, run, pending] = useActionState(action, IDLE);
  const [chosen, setChosen] = useState(role);
  return (
    <form action={run} noValidate>
      <input type="hidden" name="userId" value={userId} />
      <FieldGroup className="gap-5">
        <Field>
          <FieldLabel htmlFor="role-select">{t.role.label}</FieldLabel>
          <Select
            name="role"
            items={ROLES}
            value={chosen}
            onValueChange={(value) => setChosen(String(value ?? role))}
          >
            <SelectTrigger id="role-select" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ROLES.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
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
          {pending ? t.saving : t.role.submit}
        </Button>
      </FieldGroup>
    </form>
  );
}
