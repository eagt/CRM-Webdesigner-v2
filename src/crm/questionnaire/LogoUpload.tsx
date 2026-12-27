"use client";

import { useRef, useState } from "react";
import type { UploadedLogo } from "@/spec";
import { LOGO_TYPES, uploadLogo, type LogoHost } from "./logo";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription } from "@/components/ui/field";
import { OptionalMark } from "./fields";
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
    <Field role="group" aria-labelledby="q-logo-legend">
      <p id="q-logo-legend" className="m-0 text-sm font-medium">
        {f.legend}
        <OptionalMark />
      </p>
      {host ? (
        <>
          <FieldDescription id="q-logo-hint">{f.hint}</FieldDescription>
          <input
            ref={input}
            type="file"
            className="sr-only"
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
              className="block max-h-24 max-w-48 rounded-xl border border-border bg-card object-contain p-2"
              src={value.url}
              alt={f.previewAlt}
            />
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={state.kind === "busy"}
              onClick={() => input.current?.click()}
            >
              {f.button}
            </Button>
            {value ? (
              <Button
                type="button"
                variant="link"
                className="px-0"
                onClick={() => {
                  onChange(null);
                  setState({ kind: "idle" });
                }}
              >
                {f.remove}
              </Button>
            ) : null}
          </div>
        </>
      ) : (
        <FieldDescription>{f.unavailable}</FieldDescription>
      )}
      <div role="status" className="empty:hidden">
        {state.kind === "busy" ? <p className="m-0">{f.uploading}</p> : null}
        {state.kind === "done" ? (
          <p className="m-0 rounded-lg border border-border bg-card px-3 py-2 text-sm">
            {f.done}
          </p>
        ) : null}
      </div>
      {state.kind === "error" ? (
        <Alert variant="destructive">{state.message}</Alert>
      ) : null}
    </Field>
  );
}
