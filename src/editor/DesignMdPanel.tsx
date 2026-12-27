"use client";

import { useId, useRef, useState } from "react";
import {
  DESIGN_MD_MAX_LENGTH,
  parseDesignMd,
  siteSpecSchema,
  type DesignMdResult,
  type SiteSpec,
} from "@/spec";
import { FoldPanel } from "./FoldPanel";
import { UI } from "./strings";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ACTION, FIELD, HELP, LABEL, NOTICE_LIST } from "./editor-ui";

/** A heading of the report: small and bold, as the panel's other titles. */
const REPORT_HEADING = "m-0 text-sm font-bold";

export function DesignMdPanel({
  spec,
  onSpec,
  announce,
}: {
  spec: SiteSpec;
  onSpec: (spec: SiteSpec) => void;
  announce: (message: string) => void;
}) {
  const id = useId();
  const sequence = useRef(0);
  const [result, setResult] = useState<DesignMdResult | null>(null);
  const [error, setError] = useState(false);
  const T = UI.designMd;
  function choose(file: File | undefined) {
    const current = ++sequence.current;
    setResult(null);
    setError(false);
    if (!file) return;
    if (file.size > DESIGN_MD_MAX_LENGTH) {
      setError(true);
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => {
      if (sequence.current === current) setError(true);
    };
    reader.onload = () => {
      if (sequence.current !== current) return;
      try {
        setResult(parseDesignMd(String(reader.result)));
      } catch {
        setError(true);
      }
    };
    reader.readAsText(file);
  }
  function apply() {
    if (!result) return;
    const parsed = siteSpecSchema.safeParse({
      ...spec,
      design: {
        ...spec.design,
        template: "custom",
        tokens: result.tokens,
        designMd: result.designMd,
      },
    });
    if (!parsed.success) {
      announce(T.invalid);
      return;
    }
    onSpec(parsed.data);
    announce(T.applied);
  }
  return (
    <FoldPanel headingId={id} heading={T.heading}>
      <p className={HELP}>{T.help}</p>
      <Field className={FIELD}>
        <FieldLabel htmlFor={`${id}-file`} className={LABEL}>
          {T.file}
        </FieldLabel>
        <Input
          id={`${id}-file`}
          type="file"
          // The file button keeps the 44px touch target it had (e2e/design-md).
          className="h-auto file:h-auto file:min-h-11"
          accept=".md,text/markdown,text/plain"
          onChange={(event) => choose(event.target.files?.[0])}
        />
      </Field>
      {error && (
        <Alert variant="destructive" role="alert">
          {T.error}
        </Alert>
      )}
      {result && (
        <>
          <h3 className={REPORT_HEADING}>{T.appliedHeading}</h3>
          {result.report.applied.length ? (
            <ul className={NOTICE_LIST}>
              {result.report.applied.map((entry, i) => (
                <li key={i}>
                  {entry.field}: {entry.value}
                </li>
              ))}
            </ul>
          ) : (
            <p className={HELP}>{T.empty}</p>
          )}
          <h3 className={REPORT_HEADING}>{T.adjustedHeading}</h3>
          {result.report.adjusted.length ? (
            <ul className={NOTICE_LIST}>
              {result.report.adjusted.map((entry, i) => (
                <li key={i}>
                  {entry.field}: {entry.from} → {entry.to} ({entry.reason})
                </li>
              ))}
            </ul>
          ) : (
            <p className={HELP}>{T.empty}</p>
          )}
          <h3 className={REPORT_HEADING}>{T.ignoredHeading}</h3>
          {result.report.ignored.length ? (
            <ul className={NOTICE_LIST}>
              {result.report.ignored.map((entry, i) => (
                <li key={i}>
                  {entry.field}: {entry.value} ({entry.reason})
                </li>
              ))}
            </ul>
          ) : (
            <p className={HELP}>{T.empty}</p>
          )}
          <Button
            type="button"
            variant="outline"
            className={ACTION}
            onClick={apply}
          >
            {T.apply}
          </Button>
        </>
      )}
    </FoldPanel>
  );
}
