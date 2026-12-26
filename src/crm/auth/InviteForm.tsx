"use client";

import { useActionState, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { inviteAction, type InviteState } from "./actions";
import { authStrings, INVITE_PROBLEM } from "./strings";

const INITIAL: InviteState = { outcome: null };

/** Kept in `strings.ts` so the server page can read it too (UI4.1). */
export { INVITE_PROBLEM };

const t = authStrings.invite;

const ROLES = [
  { value: "team", label: t.roles.team },
  { value: "client", label: t.roles.client },
  { value: "admin", label: t.roles.admin },
];

/**
 * Invite a person (P5.1). No email is sent: the result is a one-use link the
 * administrator passes on. The link is built here from the page's own origin,
 * so the server never has to trust a host header. The Selects post `role` and
 * `companyId` through their own hidden inputs, so the server action reads the
 * same form as before (UI4.1).
 */
export function InviteForm({
  action = inviteAction,
  companies = [],
}: {
  action?: (previous: InviteState, data: FormData) => Promise<InviteState>;
  /** The organisation's live companies: a client can be put on one and sent to its questionnaire (P5.9). */
  companies?: { id: string; name: string }[];
}) {
  const [role, setRole] = useState<string>("team");
  const [state, run, pending] = useActionState(action, INITIAL);
  const [copied, setCopied] = useState(false);
  const outcome = state.outcome;
  const link =
    outcome?.ok && typeof window !== "undefined"
      ? `${window.location.origin}${outcome.path}`
      : outcome?.ok
        ? outcome.path
        : "";
  const companyItems = [
    { value: "", label: t.noCompany },
    ...companies.map((company) => ({ value: company.id, label: company.name })),
  ];
  return (
    <div className="flex flex-col gap-6">
      <form action={run} noValidate onSubmit={() => setCopied(false)}>
        <FieldGroup className="gap-5">
          {outcome && !outcome.ok ? (
            <Alert variant="destructive">{INVITE_PROBLEM[outcome.code]}</Alert>
          ) : null}
          <Field>
            <FieldLabel htmlFor="invite-email">{t.email}</FieldLabel>
            <Input
              id="invite-email"
              name="email"
              type="email"
              autoComplete="off"
              required
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="invite-role">{t.role}</FieldLabel>
            <Select
              name="role"
              items={ROLES}
              value={role}
              onValueChange={(value) => setRole(String(value ?? "team"))}
            >
              <SelectTrigger id="invite-role" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROLES.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {role === "client" && companies.length > 0 ? (
            <Field>
              <FieldLabel htmlFor="invite-company">{t.company}</FieldLabel>
              <Select name="companyId" items={companyItems} defaultValue="">
                <SelectTrigger
                  id="invite-company"
                  className="w-full"
                  aria-describedby="invite-company-hint"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {companyItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription id="invite-company-hint">
                {t.companyHint}
              </FieldDescription>
            </Field>
          ) : null}
          <Button type="submit" size="lg" disabled={pending}>
            {pending ? t.pending : t.submit}
          </Button>
        </FieldGroup>
      </form>
      {outcome?.ok ? (
        <Alert role="status" className="gap-3">
          <p>
            <strong>{t.ready(outcome.email)}</strong>{" "}
            {outcome.reissued ? `${t.reissued} ` : ""}
            {t.passOn}
          </p>
          <Field>
            <FieldLabel htmlFor="invite-link">{t.link}</FieldLabel>
            <Input
              id="invite-link"
              readOnly
              value={link}
              className="font-mono text-sm"
              onFocus={(event) => event.currentTarget.select()}
            />
          </Field>
          <Button
            type="button"
            variant="outline"
            className="justify-self-start"
            onClick={() => {
              void navigator.clipboard
                .writeText(link)
                .then(() => setCopied(true))
                .catch(() => setCopied(false));
            }}
          >
            {copied ? t.copied : t.copy}
          </Button>
        </Alert>
      ) : null}
    </div>
  );
}
