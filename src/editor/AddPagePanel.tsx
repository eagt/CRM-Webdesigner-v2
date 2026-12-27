"use client";

import { useId, useState } from "react";
import type { SiteSpec } from "@/spec";
import { addPage, suggestedSlug, type AddPageRefusal } from "./page-transforms";
import { UI } from "./strings";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CheckField } from "./EditorControls";
import {
  ACTION,
  BUTTONS,
  FIELD,
  GROUP,
  HELP,
  LABEL,
  LEGEND,
} from "./editor-ui";

const T = UI.addPage;

export interface AddPagePanelProps {
  spec: SiteSpec;
  onAdd: (added: { spec: SiteSpec; pageId: string; title: string }) => void;
}

/** "Add a Page" under the page list (X.13): title, address, the text. */
export function AddPagePanel({ spec, onAdd }: AddPagePanelProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  /** `null` until the address is edited: until then it follows the title. */
  const [address, setAddress] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [footerLink, setFooterLink] = useState(false);
  const [navbarLink, setNavbarLink] = useState(true);
  const [problem, setProblem] = useState<AddPageRefusal | null>(null);
  const slug = address ?? suggestedSlug(title);

  const close = () => {
    setOpen(false);
    setTitle("");
    setAddress(null);
    setText("");
    setFooterLink(false);
    setNavbarLink(true);
    setProblem(null);
  };

  const submit = () => {
    const result = addPage(spec, {
      title,
      slug,
      text,
      footerLink,
      navbarLink,
    });
    if (!result.ok) {
      setProblem(result.reason);
      return;
    }
    close();
    onAdd({ spec: result.spec, pageId: result.pageId, title: title.trim() });
  };

  if (!open) {
    return (
      <Button
        type="button"
        variant="outline"
        className={ACTION}
        onClick={() => setOpen(true)}
      >
        {T.open}
      </Button>
    );
  }

  return (
    <FieldSet className={GROUP}>
      <FieldLegend className={LEGEND}>{T.legend}</FieldLegend>
      <Field className={FIELD}>
        <FieldLabel htmlFor={`${id}-title`} className={LABEL}>
          {T.title}
        </FieldLabel>
        <Input
          id={`${id}-title`}
          type="text"
          value={title}
          autoComplete="off"
          autoFocus
          onChange={(event) => setTitle(event.target.value)}
        />
      </Field>
      <Field className={FIELD}>
        <FieldLabel htmlFor={`${id}-address`} className={LABEL}>
          {T.address}
        </FieldLabel>
        <Input
          id={`${id}-address`}
          type="text"
          value={slug}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={`${id}-address-help`}
          onChange={(event) => setAddress(event.target.value)}
        />
        <p id={`${id}-address-help`} className={HELP}>
          {T.addressHelp(slug)}
        </p>
      </Field>
      <Field className={FIELD}>
        <FieldLabel htmlFor={`${id}-text`} className={LABEL}>
          {T.text}
        </FieldLabel>
        <Textarea
          id={`${id}-text`}
          rows={8}
          value={text}
          aria-describedby={`${id}-text-help`}
          onChange={(event) => setText(event.target.value)}
        />
        <p id={`${id}-text-help`} className={HELP}>
          {T.textHelp}
        </p>
      </Field>
      <CheckField
        label={T.navbarLink}
        checked={navbarLink}
        onChange={setNavbarLink}
      />
      <CheckField
        label={T.footerLink}
        checked={footerLink}
        onChange={setFooterLink}
      />
      {problem ? (
        <Alert variant="destructive" role="alert">
          {T.refusal[problem]}
        </Alert>
      ) : null}
      <div className={BUTTONS}>
        <Button
          type="button"
          variant="outline"
          className={ACTION}
          onClick={submit}
        >
          {T.submit}
        </Button>
        <Button
          type="button"
          variant="outline"
          className={ACTION}
          onClick={close}
        >
          {T.cancel}
        </Button>
      </div>
    </FieldSet>
  );
}
