"use client";

import { useActionState, useId, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldContent,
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
import { clearProviderAction, saveProviderAction } from "./actions";
import type { ProviderScreen } from "./admin";
import { IDLE, type AdminFormState } from "./form-state";
import { adminStrings } from "./strings";

type Action = (
  previous: AdminFormState,
  data: FormData,
) => Promise<AdminFormState>;

const t = adminStrings.provider;

const KINDS = [
  { value: "claude", label: t.kinds.claude },
  { value: "openai_compatible", label: t.kinds.openai_compatible },
];

/**
 * The organisation's AI service (P5.6): which service, its address and model,
 * and its key. The key is never shown: a saved key appears only as "ending in
 * …" (when it is long enough) and typing a new one replaces it. Changing the
 * service or its address needs the key typed again; the server refuses
 * otherwise. The Select posts `kind` through its own hidden input and the
 * Checkbox posts `removeKey` through its own, so the action reads the same
 * form as before (UI4.3).
 */
export function ProviderForm({
  screen,
  notice,
  saveAction = saveProviderAction,
  clearAction = clearProviderAction,
}: {
  screen: ProviderScreen;
  /** `PROVIDER_NOTICE`: what happens to the answers sent to the service. */
  notice: string;
  saveAction?: Action;
  clearAction?: () => Promise<AdminFormState>;
}) {
  const current = screen.current;
  const [state, save, saving] = useActionState(saveAction, IDLE);
  const [cleared, clear, clearing] = useActionState(clearAction, IDLE);
  const [kind, setKind] = useState<string>(current?.config.kind ?? "claude");
  // Controlled, so a refused save does not put the stored values back over
  // what was typed (React resets uncontrolled fields after every action).
  // The key is left uncontrolled on purpose: it is cleared after every try.
  const [baseUrl, setBaseUrl] = useState(
    current?.config.kind === "openai_compatible" ? current.config.baseUrl : "",
  );
  const [model, setModel] = useState(current?.config.model ?? "");
  const id = useId();
  return (
    <div className="flex flex-col gap-6">
      <Alert role="note">{notice}</Alert>
      <p className="m-0">
        {current === null ? t.usesServerKey : t.usesOwnService}
      </p>
      <form action={save} noValidate>
        <FieldGroup className="gap-5">
          <Field>
            <FieldLabel htmlFor={`${id}-kind`}>{t.service}</FieldLabel>
            <Select
              name="kind"
              items={KINDS}
              value={kind}
              onValueChange={(value) => setKind(String(value ?? "claude"))}
            >
              <SelectTrigger id={`${id}-kind`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {KINDS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {kind === "openai_compatible" ? (
            <Field>
              <FieldLabel htmlFor={`${id}-url`}>{t.address}</FieldLabel>
              <Input
                id={`${id}-url`}
                name="baseUrl"
                type="url"
                autoComplete="off"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                aria-describedby={`${id}-url-hint`}
              />
              <FieldDescription id={`${id}-url-hint`}>
                {t.addressHint}
                {screen.localAllowed ? t.localAllowed : t.localNotAllowed}
              </FieldDescription>
            </Field>
          ) : null}
          <Field>
            <FieldLabel htmlFor={`${id}-model`}>
              {kind === "claude" ? t.modelOptional : t.model}
            </FieldLabel>
            <Input
              id={`${id}-model`}
              name="model"
              type="text"
              autoComplete="off"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-key`}>{t.key}</FieldLabel>
            <Input
              id={`${id}-key`}
              name="apiKey"
              type="password"
              autoComplete="off"
              aria-describedby={`${id}-key-hint`}
            />
            <FieldDescription id={`${id}-key-hint`}>
              {current?.hasKey ? t.keySaved(current.keyHint) : t.noKey}{" "}
              {t.keyNever}
            </FieldDescription>
          </Field>
          {current?.hasKey ? (
            <Field orientation="horizontal">
              <Checkbox id={`${id}-remove`} name="removeKey" />
              <FieldContent>
                <FieldLabel htmlFor={`${id}-remove`}>{t.removeKey}</FieldLabel>
              </FieldContent>
            </Field>
          ) : null}
          {state.status === "error" ? (
            <Alert variant="destructive">
              <p className="m-0">{state.message}</p>
              {state.issues.length ? (
                <ul className="m-0 mt-1 list-disc ps-5">
                  {state.issues.map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              ) : null}
            </Alert>
          ) : null}
          <Button
            type="submit"
            size="lg"
            disabled={saving}
            className="self-start"
          >
            {saving ? adminStrings.saving : t.save}
          </Button>
        </FieldGroup>
      </form>
      {current ? (
        <form action={clear}>
          <Button
            type="submit"
            variant="outline"
            size="lg"
            disabled={clearing}
            className="h-auto min-h-10 py-2 text-left whitespace-normal"
          >
            {clearing ? t.removing : t.useServerKey}
          </Button>
        </form>
      ) : null}
      {state.status === "saved" ? (
        <Alert role="status">{state.message}</Alert>
      ) : null}
      {cleared.status === "saved" ? (
        <Alert role="status">{cleared.message}</Alert>
      ) : null}
      {cleared.status === "error" ? (
        <Alert variant="destructive">{cleared.message}</Alert>
      ) : null}
    </div>
  );
}
