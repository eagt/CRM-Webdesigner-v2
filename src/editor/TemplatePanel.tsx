"use client";

import { useId, useState } from "react";
import { findTemplate, TEMPLATES, type SiteSpec } from "@/spec";
import { FoldPanel } from "./FoldPanel";
import { UI } from "./strings";
import {
  planTemplateSwitch,
  replacedByHand,
  switchTemplate,
} from "./template-transforms";
import styles from "./editor.module.css";

export interface TemplatePanelProps {
  spec: SiteSpec;
  /** A switch the schema accepted: the new draft (saving it makes a version). */
  onSpec: (spec: SiteSpec) => void;
  /** Says something in the live region. */
  announce: (message: string) => void;
}

/**
 * The template picker of the editor (P10.2). Choose a template, then Apply
 * Template: the content stays, the tokens and layouts change. When the switch
 * would replace settings the person changed by hand, it says which and asks
 * first (Replace My Settings or Cancel). Colours and fonts that are the
 * person's are kept unless they untick the box; see `template-transforms.ts`.
 */
export function TemplatePanel({ spec, onSpec, announce }: TemplatePanelProps) {
  const headingId = useId();
  const T = UI.template;
  const current = findTemplate(spec.design.template);
  const [picked, setPicked] = useState<string | null>(null);
  const [keepColours, setKeepColours] = useState(true);
  const [keepFonts, setKeepFonts] = useState(true);
  const [asking, setAsking] = useState<string | null>(null);

  const plan = planTemplateSwitch(spec);
  const showColours = plan.colours === "own";
  const showFonts = plan.fonts === "own";
  const options = {
    keepColours: showColours ? keepColours : false,
    keepFonts: showFonts ? keepFonts : false,
  };
  // What a switch would take from the person, for the question.
  const lost = picked ? replacedByHand(spec, picked, options) : [];

  const choose = (id: string) => {
    setPicked(id);
    setAsking(null);
  };

  const run = () => {
    if (!picked) return;
    const target = findTemplate(picked);
    if (!target) return;
    const result = switchTemplate(spec, picked, options);
    setAsking(null);
    if (result.ok) {
      onSpec(result.spec);
      announce(T.applied(target.name));
    } else if (result.reason === "unchanged") {
      announce(T.already(target.name));
    } else {
      announce(T.refused);
    }
  };

  const apply = () => {
    if (lost.length > 0 && asking !== picked) {
      setAsking(picked);
      announce(confirmText());
      return;
    }
    run();
  };

  const confirmText = () => {
    const name = picked ? (findTemplate(picked)?.name ?? "") : "";
    return T.confirm(name, lost.map((part) => T.parts[part]).join(", "));
  };

  return (
    <FoldPanel headingId={headingId} heading={T.heading}>
      <p className={styles.help}>{T.help}</p>
      <p className={styles.help}>{T.current(current?.name ?? null)}</p>

      <fieldset className={styles.group}>
        <legend className={styles.legend}>{T.choose}</legend>
        {TEMPLATES.map((template) => (
          <TemplateChoice
            key={template.id}
            id={template.id}
            name={template.name}
            description={template.description}
            checked={picked === template.id}
            onPick={choose}
          />
        ))}
      </fieldset>

      {showColours ? (
        <Check
          label={T.keepColours}
          checked={keepColours}
          onChange={setKeepColours}
        />
      ) : null}
      {showFonts ? (
        <Check
          label={T.keepFonts}
          checked={keepFonts}
          onChange={setKeepFonts}
        />
      ) : null}

      {asking === picked && lost.length > 0 ? (
        <p role="alert" className={styles.help}>
          {confirmText()}
        </p>
      ) : null}

      {asking === picked && lost.length > 0 ? (
        <div className={styles.row}>
          <button type="button" className={styles.add} onClick={run}>
            {T.confirmYes}
          </button>
          <button
            type="button"
            className={styles.add}
            onClick={() => {
              setAsking(null);
              announce(T.cancelled);
            }}
          >
            {T.confirmNo}
          </button>
        </div>
      ) : (
        <button
          type="button"
          className={styles.add}
          aria-disabled={picked === null}
          onClick={() => {
            if (picked !== null) apply();
          }}
        >
          {T.apply}
        </button>
      )}
    </FoldPanel>
  );
}

function TemplateChoice({
  id,
  name,
  description,
  checked,
  onPick,
}: {
  id: string;
  name: string;
  description: string;
  checked: boolean;
  onPick: (id: string) => void;
}) {
  const inputId = useId();
  const hintId = `${inputId}-hint`;
  return (
    <div className={styles.templateChoice}>
      <input
        id={inputId}
        type="radio"
        name="template"
        value={id}
        checked={checked}
        aria-describedby={hintId}
        onChange={() => onPick(id)}
      />
      <label htmlFor={inputId}>{name}</label>
      <span id={hintId} className={styles.help}>
        {description}
      </span>
    </div>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className={styles.check}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <label htmlFor={id}>{label}</label>
    </div>
  );
}
