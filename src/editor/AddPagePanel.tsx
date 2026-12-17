"use client";

import { useId, useState } from "react";
import type { SiteSpec } from "@/spec";
import { addPage, suggestedSlug, type AddPageRefusal } from "./page-transforms";
import { UI } from "./strings";
import styles from "./editor.module.css";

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
      <button
        type="button"
        className={styles.add}
        onClick={() => setOpen(true)}
      >
        {T.open}
      </button>
    );
  }

  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>{T.legend}</legend>
      <div className={styles.field}>
        <label htmlFor={`${id}-title`} className={styles.label}>
          {T.title}
        </label>
        <input
          id={`${id}-title`}
          type="text"
          className={styles.input}
          value={title}
          autoComplete="off"
          autoFocus
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>
      <div className={styles.field}>
        <label htmlFor={`${id}-address`} className={styles.label}>
          {T.address}
        </label>
        <input
          id={`${id}-address`}
          type="text"
          className={styles.input}
          value={slug}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={`${id}-address-help`}
          onChange={(event) => setAddress(event.target.value)}
        />
        <p id={`${id}-address-help`} className={styles.help}>
          {T.addressHelp(slug)}
        </p>
      </div>
      <div className={styles.field}>
        <label htmlFor={`${id}-text`} className={styles.label}>
          {T.text}
        </label>
        <textarea
          id={`${id}-text`}
          className={styles.input}
          rows={8}
          value={text}
          aria-describedby={`${id}-text-help`}
          onChange={(event) => setText(event.target.value)}
        />
        <p id={`${id}-text-help`} className={styles.help}>
          {T.textHelp}
        </p>
      </div>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={navbarLink}
          onChange={(event) => setNavbarLink(event.target.checked)}
        />
        {T.navbarLink}
      </label>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={footerLink}
          onChange={(event) => setFooterLink(event.target.checked)}
        />
        {T.footerLink}
      </label>
      {problem ? (
        <p role="alert" className={styles.errorText}>
          {T.refusal[problem]}
        </p>
      ) : null}
      <div className={styles.moves}>
        <button type="button" className={styles.add} onClick={submit}>
          {T.submit}
        </button>
        <button type="button" className={styles.add} onClick={close}>
          {T.cancel}
        </button>
      </div>
    </fieldset>
  );
}
