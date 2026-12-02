"use client";

import { useRef, useState } from "react";
import type { UploadedLogo } from "@/spec";
import { LOGO_TYPES, uploadLogo, type LogoHost } from "./logo";
import styles from "./questionnaire.module.css";
import { FIELDS, LOGO_FAILURES } from "./strings";

type State =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "done" }
  | { kind: "error"; message: string };

/**
 * The logo upload on the Brand Style step (P3.14): an Upload Logo button, the
 * picture once it is stored with Remove Logo, and a plain sentence when a file
 * is refused. The picture's own steps are in `logo.ts`. With no host (uploads
 * are not wired here) it says so, and the web address field is the way in.
 * Remove Logo only takes the logo out of the answers: the file stays stored.
 */
export function LogoUpload({
  value,
  onChange,
  host,
}: {
  value: UploadedLogo | null;
  onChange: (logo: UploadedLogo | null) => void;
  host: LogoHost | null;
}) {
  const f = FIELDS.brand.logoUpload;
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<State>({ kind: "idle" });

  async function onFile(file: File | undefined) {
    if (!file || !host) return;
    setState({ kind: "busy" });
    const result = await uploadLogo(host, file);
    if (result.ok) {
      onChange(result.logo);
      setState({ kind: "done" });
      return;
    }
    const failure = LOGO_FAILURES[result.reason];
    setState({
      kind: "error",
      message:
        typeof failure === "function"
          ? failure(result.limitBytes ?? 0)
          : failure,
    });
  }

  return (
    <div className={styles.field} role="group" aria-labelledby="q-logo-legend">
      <p id="q-logo-legend" className={styles.label}>
        {f.legend}
        <span className={styles.optional}> (optional)</span>
      </p>
      {host ? (
        <>
          <p id="q-logo-hint" className={styles.hint}>
            {f.hint}
          </p>
          <input
            ref={input}
            type="file"
            className={styles.visuallyHidden}
            aria-label={f.fileLabel}
            aria-describedby="q-logo-hint"
            accept={LOGO_TYPES.join(",")}
            tabIndex={-1}
            onChange={(event) => {
              void onFile(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          {value ? (
            // The picture is the person's own data, shown as it is.
            // eslint-disable-next-line @next/next/no-img-element -- a stored file of ours, not a site asset
            <img
              className={styles.logoPreview}
              src={value.url}
              alt={f.previewAlt}
            />
          ) : null}
          <div className={styles.logoActions}>
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={state.kind === "busy"}
              onClick={() => input.current?.click()}
            >
              {f.button}
            </button>
            {value ? (
              <button
                type="button"
                className={styles.linkButton}
                onClick={() => {
                  onChange(null);
                  setState({ kind: "idle" });
                }}
              >
                {f.remove}
              </button>
            ) : null}
          </div>
        </>
      ) : (
        <p className={styles.hint}>{f.unavailable}</p>
      )}
      <div role="status" className={styles.feedback}>
        {state.kind === "busy" ? <p>{f.uploading}</p> : null}
        {state.kind === "done" ? (
          <p className={styles.success}>{f.done}</p>
        ) : null}
      </div>
      {state.kind === "error" ? (
        <p role="alert" className={styles.error}>
          {state.message}
        </p>
      ) : null}
    </div>
  );
}
