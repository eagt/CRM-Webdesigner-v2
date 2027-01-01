"use client";

import { useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FieldDescription } from "@/components/ui/field";
import { QUESTIONNAIRE_LIMITS } from "@/spec";
import type { FieldErrors, PhotoDraft } from "./draft";
import { ChoiceGroup, controlId, TextField } from "./fields";
import { PHOTO_TYPES, uploadPhoto, type PhotoHost } from "./photo";
import { FIELDS, PHOTO_FAILURES } from "./strings";

/**
 * The photos on the Proof and Photos step (P3.25b): an Add Photo button, each
 * photo shown with a required description (alt text) and Remove Photo, and a
 * plain sentence when a file is refused. The upload's own steps are in
 * `photo.ts`. With no host (uploads are not wired here) it says so, and to ask
 * the team. Remove Photo only takes the photo out of the answers: the file
 * stays stored, and nothing here can delete it.
 */
export function PhotosField({
  photos,
  onChange,
  errors,
  host,
}: {
  photos: PhotoDraft[];
  onChange: (photos: PhotoDraft[]) => void;
  errors: FieldErrors;
  host: PhotoHost | null;
}) {
  const f = FIELDS.proof.photos;
  const max = QUESTIONNAIRE_LIMITS.photos;
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  // The control to focus after the list changed; `n` makes a repeat count.
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => {
    if (focus) document.getElementById(focus.id)?.focus();
  }, [focus]);
  const focusOn = (id: string) =>
    setFocus((current) => ({ id, n: (current?.n ?? 0) + 1 }));

  const atLimit = photos.length >= max;

  async function onFile(file: File | undefined) {
    if (!file || !host || atLimit) return;
    setBusy(true);
    setError(null);
    setStatus(f.uploading);
    const result = await uploadPhoto(host, file);
    setBusy(false);
    if (!result.ok) {
      setStatus("");
      const failure = PHOTO_FAILURES[result.reason];
      setError(
        typeof failure === "function"
          ? failure(result.limitBytes ?? 0)
          : failure,
      );
      return;
    }
    const key = photos.reduce((most, item) => Math.max(most, item.key), 0) + 1;
    onChange([...photos, { key, ...result.photo, alt: "" }]);
    setStatus(f.done(photos.length + 1));
    focusOn(controlId(`proof.photos.${photos.length}.alt`));
  }

  function remove(index: number) {
    onChange(photos.filter((_, i) => i !== index));
    setError(null);
    setStatus(f.removed(index + 1));
    focusOn(controlId("proof.photos"));
  }

  return (
    <ChoiceGroup
      fieldKey="proof.photos"
      legend={f.legend}
      hint={host ? f.hint : undefined}
      error={errors["proof.photos"]}
    >
      {host ? null : <FieldDescription>{f.unavailable}</FieldDescription>}
      {photos.length > 0 ? (
        <ol className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-4 p-0">
          {photos.map((photo, index) => (
            <li key={photo.key}>
              <Card size="sm">
                <CardContent className="flex flex-col gap-4">
                  {/* The person's own picture, shown as it is; its description is the field below. */}
                  {/* eslint-disable-next-line @next/next/no-img-element -- a stored file of ours, not a site asset */}
                  <img
                    className="block max-h-40 max-w-full self-start rounded-xl border border-border bg-card object-contain"
                    src={photo.url}
                    alt={f.previewAlt}
                  />
                  <TextField
                    fieldKey={`proof.photos.${index}.alt`}
                    label={f.alt(index + 1)}
                    hint={f.altHint}
                    maxCharacters={QUESTIONNAIRE_LIMITS.photoAlt}
                    error={errors[`proof.photos.${index}.alt`]}
                    autoComplete="off"
                    value={photo.alt}
                    onChange={(alt) =>
                      onChange(
                        photos.map((item, i) =>
                          i === index ? { ...item, alt } : item,
                        ),
                      )
                    }
                  />
                  <Button
                    type="button"
                    variant="destructive"
                    className="self-end"
                    onClick={() => remove(index)}
                  >
                    {f.remove(index + 1)}
                  </Button>
                </CardContent>
              </Card>
            </li>
          ))}
        </ol>
      ) : null}
      {host ? (
        <>
          <input
            ref={input}
            type="file"
            className="sr-only"
            aria-label={f.fileLabel}
            accept={PHOTO_TYPES.join(",")}
            tabIndex={-1}
            onChange={(event) => {
              void onFile(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <Button
            type="button"
            id={controlId("proof.photos")}
            variant="outline"
            className="self-start"
            disabled={busy || atLimit}
            aria-describedby={
              atLimit ? `${controlId("proof.photos")}-limit` : undefined
            }
            onClick={() => input.current?.click()}
          >
            {f.button}
          </Button>
          {atLimit ? (
            <FieldDescription id={`${controlId("proof.photos")}-limit`}>
              {f.limit(max)}
            </FieldDescription>
          ) : null}
        </>
      ) : null}
      {/* Said to screen readers only: the row has gone, or the upload has finished. */}
      <p aria-live="polite" className="sr-only">
        {status}
      </p>
      {error ? <Alert variant="destructive">{error}</Alert> : null}
    </ChoiceGroup>
  );
}
