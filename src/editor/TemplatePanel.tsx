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
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";
import { CheckField } from "./EditorControls";
import { ACTION, BUTTONS, GROUP, HELP, LEGEND, UNAVAILABLE } from "./editor-ui";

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
      <p className={HELP}>{T.help}</p>
      <p className={HELP}>{T.current(current?.name ?? null)}</p>

      <FieldSet className={GROUP}>
        <FieldLegend className={LEGEND}>{T.choose}</FieldLegend>
        <RadioGroup
          aria-label={T.choose}
          value={picked ?? ""}
          onValueChange={(next) => {
            if (typeof next === "string" && next !== "") choose(next);
          }}
          className="grid-cols-[minmax(0,1fr)] gap-2"
        >
          {TEMPLATES.map((template) => (
            <TemplateChoice
              key={template.id}
              id={template.id}
              name={template.name}
              description={template.description}
            />
          ))}
        </RadioGroup>
      </FieldSet>

      {showColours ? (
        <CheckField
          label={T.keepColours}
          checked={keepColours}
          onChange={setKeepColours}
        />
      ) : null}
      {showFonts ? (
        <CheckField
          label={T.keepFonts}
          checked={keepFonts}
          onChange={setKeepFonts}
        />
      ) : null}

      {/* The question is said at once: the Apply button keeps focus. */}
      {asking === picked && lost.length > 0 ? (
        <p role="alert" className={HELP}>
          {confirmText()}
        </p>
      ) : null}

      {asking === picked && lost.length > 0 ? (
        <div className={BUTTONS}>
          <Button
            type="button"
            variant="outline"
            className={ACTION}
            onClick={run}
          >
            {T.confirmYes}
          </Button>
          <Button
            type="button"
            variant="outline"
            className={ACTION}
            onClick={() => {
              setAsking(null);
              announce(T.cancelled);
            }}
          >
            {T.confirmNo}
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          className={cn(ACTION, UNAVAILABLE)}
          aria-disabled={picked === null}
          onClick={() => {
            if (picked !== null) apply();
          }}
        >
          {T.apply}
        </Button>
      )}
    </FoldPanel>
  );
}

function TemplateChoice({
  id,
  name,
  description,
}: {
  id: string;
  name: string;
  description: string;
}) {
  const inputId = useId();
  const hintId = `${inputId}-hint`;
  return (
    <Field orientation="horizontal" className="min-h-9 items-start">
      <RadioGroupItem
        id={inputId}
        value={id}
        className="mt-0.5"
        aria-describedby={hintId}
      />
      <FieldContent className="gap-0.5">
        <FieldLabel htmlFor={inputId}>{name}</FieldLabel>
        <p id={hintId} className={HELP}>
          {description}
        </p>
      </FieldContent>
    </Field>
  );
}
