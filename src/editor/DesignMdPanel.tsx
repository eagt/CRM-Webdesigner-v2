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
import styles from "./editor.module.css";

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
      <p className={styles.help}>{T.help}</p>
      <label htmlFor={`${id}-file`}>{T.file}</label>
      <input
        id={`${id}-file`}
        type="file"
        className={styles.designMdFile}
        accept=".md,text/markdown,text/plain"
        onChange={(event) => choose(event.target.files?.[0])}
      />
      {error && <p role="alert">{T.error}</p>}
      {result && (
        <>
          <h3>{T.appliedHeading}</h3>
          {result.report.applied.length ? (
            <ul className={styles.designMdReport}>
              {result.report.applied.map((entry, i) => (
                <li key={i}>
                  {entry.field}: {entry.value}
                </li>
              ))}
            </ul>
          ) : (
            <p>{T.empty}</p>
          )}
          <h3>{T.adjustedHeading}</h3>
          {result.report.adjusted.length ? (
            <ul className={styles.designMdReport}>
              {result.report.adjusted.map((entry, i) => (
                <li key={i}>
                  {entry.field}: {entry.from} → {entry.to} ({entry.reason})
                </li>
              ))}
            </ul>
          ) : (
            <p>{T.empty}</p>
          )}
          <h3>{T.ignoredHeading}</h3>
          {result.report.ignored.length ? (
            <ul className={styles.designMdReport}>
              {result.report.ignored.map((entry, i) => (
                <li key={i}>
                  {entry.field}: {entry.value} ({entry.reason})
                </li>
              ))}
            </ul>
          ) : (
            <p>{T.empty}</p>
          )}
          <button type="button" className={styles.add} onClick={apply}>
            {T.apply}
          </button>
        </>
      )}
    </FoldPanel>
  );
}
