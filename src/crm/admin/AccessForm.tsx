"use client";

import { useActionState, useId } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { savePersonAccessAction } from "./actions";
import { CopyLink } from "./CopyLink";
import type { CompanyAccessView } from "./admin";
import { IDLE, type AdminFormState } from "./form-state";
import { adminStrings } from "./strings";

type Action = (
  previous: AdminFormState,
  data: FormData,
) => Promise<AdminFormState>;

const t = adminStrings;

/** A tick box with its label beside it, and an optional hint tied to it. */
function Tick({
  id,
  name,
  value,
  checked,
  label,
  hint,
}: {
  id: string;
  name: string;
  value?: string;
  checked: boolean;
  label: string;
  hint?: string;
}) {
  const hintId = `${id}-hint`;
  return (
    <Field orientation="horizontal">
      <Checkbox
        id={id}
        name={name}
        value={value}
        defaultChecked={checked}
        aria-describedby={hint ? hintId : undefined}
      />
      <FieldContent>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        {hint ? <FieldDescription id={hintId}>{hint}</FieldDescription> : null}
      </FieldContent>
    </Field>
  );
}

/**
 * One person's access to one company (P5.6): on or off the company, the
 * rights of a team member, and which sections of each site a team member is
 * limited to. A client only chooses whether they are on the company. The
 * server applies the same rules whatever this form sends. Each ticked box
 * posts its own `name` and `value` through the Checkbox's hidden input, so the
 * action reads the same form as before (UI4.3).
 */
export function AccessForm({
  userId,
  role,
  company,
  action = savePersonAccessAction,
}: {
  userId: string;
  role: "team" | "client";
  company: CompanyAccessView;
  action?: Action;
}) {
  const [state, run, pending] = useActionState(action, IDLE);
  const id = useId();
  return (
    <form action={run} noValidate>
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="companyId" value={company.companyId} />
      <Card>
        <CardContent>
          <FieldGroup className="gap-5">
            <FieldSet className="gap-4">
              <FieldLegend className="[overflow-wrap:anywhere]">
                {company.companyName}
              </FieldLegend>
              <Tick
                id={`${id}-assigned`}
                name="assigned"
                checked={company.assigned}
                label={role === "client" ? t.access.sees : t.access.works}
              />

              {role === "team" ? (
                <>
                  <FieldSet className="gap-3">
                    <FieldLegend variant="label" className="mb-0">
                      {t.access.rightsLegend}
                    </FieldLegend>
                    <FieldDescription>{t.access.rightsHint}</FieldDescription>
                    <FieldGroup data-slot="checkbox-group">
                      {Object.entries(t.access.capabilities).map(
                        ([value, text]) => (
                          <Tick
                            key={value}
                            id={`${id}-cap-${value}`}
                            name="capability"
                            value={value}
                            checked={company.capabilities.includes(
                              value as never,
                            )}
                            label={text.label}
                            hint={text.hint}
                          />
                        ),
                      )}
                    </FieldGroup>
                  </FieldSet>

                  {company.sites.map((site) => (
                    <FieldSet key={site.siteId} className="gap-3">
                      <FieldLegend
                        variant="label"
                        className="mb-0 [overflow-wrap:anywhere]"
                      >
                        {t.access.sectionsLegend(site.name)}
                      </FieldLegend>
                      <FieldDescription>
                        {t.access.sectionsHint}
                      </FieldDescription>
                      <FieldGroup data-slot="checkbox-group">
                        {site.sections.map((section) => (
                          <Tick
                            key={section.id}
                            id={`${id}-${site.siteId}-${section.id}`}
                            name={`limit:${site.siteId}`}
                            value={section.id}
                            checked={site.limit?.includes(section.id) ?? false}
                            label={section.label}
                          />
                        ))}
                      </FieldGroup>
                    </FieldSet>
                  ))}
                </>
              ) : (
                <>
                  <FieldDescription>{t.access.clientHint}</FieldDescription>
                  {company.assigned ? (
                    <CopyLink
                      label={t.access.questionnaireLink}
                      path={`/companies/${company.companyId}/questionnaire`}
                    />
                  ) : null}
                </>
              )}
            </FieldSet>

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
              className="h-auto min-h-10 self-start py-2 text-left whitespace-normal [overflow-wrap:anywhere]"
            >
              {pending ? t.saving : t.access.save(company.companyName)}
            </Button>
          </FieldGroup>
        </CardContent>
      </Card>
    </form>
  );
}
