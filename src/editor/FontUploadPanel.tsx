"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  findCuratedFont,
  siteSpecSchema,
  type FontSlot,
  type SiteSpec,
} from "@/spec";
import { MAX_UPLOADED_FONT_BYTES } from "@/spec/uploaded-font";
import { FoldPanel } from "./FoldPanel";
import { UI } from "./strings";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { CheckField, EditorSelect } from "./EditorControls";
import { ACTION, FIELD, HELP, LABEL } from "./editor-ui";

export type FontUpload = (request: {
  file: File;
  licenceNote: string;
  licenceConfirmed: boolean;
}) => Promise<NonNullable<FontSlot["file"]> | null>;

export function FontUploadPanel({
  spec,
  upload,
  onSpec,
  announce,
}: {
  spec: SiteSpec;
  upload: FontUpload | null;
  onSpec: (spec: SiteSpec) => void;
  announce: (message: string) => void;
}) {
  const id = useId();
  const latest = useRef(spec);
  useEffect(() => {
    latest.current = spec;
  }, [spec]);
  const [family, setFamily] = useState("");
  const [note, setNote] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [slot, setSlot] = useState<"heading" | "body">("heading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const T = UI.fontUpload;
  async function apply() {
    setError(false);
    if (
      !upload ||
      !file ||
      file.size === 0 ||
      file.size > MAX_UPLOADED_FONT_BYTES ||
      !confirmed ||
      !note.trim() ||
      !!findCuratedFont(family) ||
      !/^[A-Za-z0-9](?:[A-Za-z0-9 -]{0,62}[A-Za-z0-9])?$/.test(family)
    ) {
      setError(true);
      return;
    }
    setBusy(true);
    try {
      const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Could not read font"));
        reader.onload = () =>
          reader.result instanceof ArrayBuffer
            ? resolve(reader.result)
            : reject(new Error("Could not read font"));
        reader.readAsArrayBuffer(file);
      });
      await new FontFace(family, bytes).load();
      const result = await upload({
        file,
        licenceNote: note.trim(),
        licenceConfirmed: confirmed,
      });
      if (!result) throw new Error("Upload failed");
      const current = latest.current;
      const parsed = siteSpecSchema.safeParse({
        ...current,
        design: {
          ...current.design,
          template: "custom",
          tokens: {
            ...current.design.tokens,
            fonts: {
              ...current.design.tokens.fonts,
              [slot]: { family, source: "upload", file: result },
            },
          },
        },
      });
      if (!parsed.success) throw new Error("Invalid font");
      onSpec(parsed.data);
      announce(T.applied);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <FoldPanel headingId={id} heading={T.heading}>
      <p className={HELP}>{T.help}</p>
      <Field className={FIELD}>
        <FieldLabel htmlFor={`${id}-family`} className={LABEL}>
          {T.family}
        </FieldLabel>
        <Input
          id={`${id}-family`}
          value={family}
          disabled={busy}
          maxLength={64}
          onChange={(e) => setFamily(e.target.value)}
        />
      </Field>
      <Field className={FIELD}>
        <FieldLabel htmlFor={`${id}-slot`} className={LABEL}>
          {T.slot}
        </FieldLabel>
        <EditorSelect
          id={`${id}-slot`}
          value={slot}
          disabled={busy}
          options={[
            { value: "heading", label: T.headingSlot },
            { value: "body", label: T.bodySlot },
          ]}
          onChange={(value) => setSlot(value as "heading" | "body")}
        />
      </Field>
      <Field className={FIELD}>
        <FieldLabel htmlFor={`${id}-file`} className={LABEL}>
          {T.file}
        </FieldLabel>
        <Input
          id={`${id}-file`}
          type="file"
          // A 44px touch target, as before (e2e/editor-shell).
          className="h-11 file:h-9"
          disabled={busy}
          accept=".woff2,font/woff2"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </Field>
      <Field className={FIELD}>
        <FieldLabel htmlFor={`${id}-note`} className={LABEL}>
          {T.note}
        </FieldLabel>
        <Input
          id={`${id}-note`}
          value={note}
          disabled={busy}
          maxLength={1000}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
      <CheckField
        label={T.confirm}
        checked={confirmed}
        className="min-h-11"
        disabled={busy}
        onChange={setConfirmed}
      />
      {error && (
        <Alert variant="destructive" role="alert">
          {T.error}
        </Alert>
      )}
      <Button
        type="button"
        variant="outline"
        className={ACTION}
        disabled={busy || !upload}
        onClick={apply}
      >
        {T.apply}
      </Button>
    </FoldPanel>
  );
}
