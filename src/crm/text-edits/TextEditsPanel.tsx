"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SectionTitle } from "../PageFrame";
import type { EditableText } from "./editable";
import { TEXT_EDITS } from "./strings";
import type { SubmitOutcome } from "./text-edits";

/** A text a client may change, and the words of their change that wait, if any. */
export interface PanelText extends EditableText {
  pending: string | null;
}

export interface TextEditsActions {
  submit: (request: unknown) => Promise<SubmitOutcome>;
}

/**
 * The client's screen for changing words (P11.5): the texts of the site's
 * newest version, grouped by page, each in a box with its own Send Edit
 * button. What may be changed is the server's list (`listEditableTexts`);
 * every send is checked again by the server and the database, and changes
 * nothing on the site until a team member approves it.
 */
export function TextEditsPanel({
  companyId,
  siteId,
  texts,
  actions,
}: {
  companyId: string;
  siteId: string;
  texts: PanelText[];
  actions: TextEditsActions;
}) {
  if (texts.length === 0) {
    return <p className="m-0 text-muted-foreground">{TEXT_EDITS.noTexts}</p>;
  }
  const pages: { id: string; title: string; texts: PanelText[] }[] = [];
  for (const text of texts) {
    const page = pages.find((p) => p.id === text.pageId);
    if (page) page.texts.push(text);
    else pages.push({ id: text.pageId, title: text.pageTitle, texts: [text] });
  }
  return (
    <div className="flex flex-col gap-6">
      {pages.map((page) => (
        <section key={page.id} className="flex flex-col gap-4">
          <SectionTitle>{page.title}</SectionTitle>
          {page.texts.map((text) => (
            <TextRow
              key={`${text.sectionId}:${text.path}`}
              companyId={companyId}
              siteId={siteId}
              text={text}
              actions={actions}
            />
          ))}
        </section>
      ))}
    </div>
  );
}

function TextRow({
  companyId,
  siteId,
  text,
  actions,
}: {
  companyId: string;
  siteId: string;
  text: PanelText;
  actions: TextEditsActions;
}) {
  const router = useRouter();
  const id = useId();
  const [value, setValue] = useState(text.text);
  const [busy, start] = useTransition();
  const [message, setMessage] = useState<{
    kind: "error" | "sent";
    text: string;
  } | null>(null);
  const changed = value.trim() !== text.text && value.trim() !== "";

  function send() {
    setMessage(null);
    start(async () => {
      const out = await actions.submit({
        companyId,
        siteId,
        sectionId: text.sectionId,
        path: text.path,
        text: value,
      });
      if (out.ok) {
        setMessage({ kind: "sent", text: TEXT_EDITS.sent });
        router.refresh();
      } else {
        setMessage({ kind: "error", text: TEXT_EDITS.failure[out.code] });
      }
    });
  }

  const Control = text.multiline ? Textarea : Input;
  return (
    <div data-text-edit className="flex flex-col gap-2">
      <Field>
        <FieldLabel htmlFor={`${id}-box`}>{text.label}</FieldLabel>
        <Control
          id={`${id}-box`}
          value={value}
          onChange={(event) => setValue(event.currentTarget.value)}
          aria-describedby={text.pending ? `${id}-waiting` : undefined}
        />
      </Field>
      {text.pending ? (
        <p id={`${id}-waiting`} className="m-0 text-sm text-muted-foreground">
          {TEXT_EDITS.waiting(text.pending)}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={!changed || busy}
          onClick={send}
        >
          {busy ? TEXT_EDITS.buttons.sending : TEXT_EDITS.buttons.send}
        </Button>
        {message ? (
          <Alert
            variant={message.kind === "error" ? "destructive" : "default"}
            role={message.kind === "error" ? "alert" : "status"}
          >
            {message.text}
          </Alert>
        ) : null}
      </div>
    </div>
  );
}
