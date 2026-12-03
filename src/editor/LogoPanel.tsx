"use client";

import { useEffect, useId, useRef, useState } from "react";
import { LOGO_SIZES, type MediaItem, type SiteSpec } from "@/spec";
import { makeLogoIcon } from "./logo-icon";
import { failureText, MediaField } from "./MediaField";
import { uploadLogoFile } from "./logo-upload";
import { ColourPart } from "./SectionStylePanel";
import {
  clearDarkLogo,
  clearLogo,
  footerLogoState,
  setDarkLogo,
  setFooterLogo,
  setLogo,
  setLogoIcon,
  setLogoStyle,
  type LogoResult,
  type LogoStylePatch,
} from "./logo-transforms";
import type { MediaEnv } from "./media-types";
import { UI } from "./strings";
import { FoldPanel } from "./FoldPanel";
import styles from "./editor.module.css";

const T = UI.logo;

export interface LogoPanelProps {
  spec: SiteSpec;
  onSpec: (spec: SiteSpec, key?: string) => void;
  announce: (message: string) => void;
  media: MediaEnv;
}

/**
 * The logo of the site, at the top of the left side (P3.19): choose or upload
 * the picture (the media library does the storing), a colour behind it, a size,
 * and Remove Logo. The picture is `meta.logo` and its look `meta.logoStyle`;
 * the header draws both. Every change goes through `logo-transforms`, which
 * checks the whole spec, so only valid choices reach the draft. The style
 * controls appear once there is a logo.
 */
export function LogoPanel({ spec, onSpec, announce, media }: LogoPanelProps) {
  const headingId = useId();
  const sizeId = useId();
  const style = spec.meta.logoStyle;
  const footer = footerLogoState(spec);
  // The newest spec, for the square copy that finishes after a render.
  const latest = useRef(spec);
  useEffect(() => {
    latest.current = spec;
  });
  // A JPEG cannot be transparent. Stored files keep their extension (`.jpg`).
  const logoItem = spec.mediaLibrary.find((m) => m.id === spec.meta.logo);
  const isJpeg =
    logoItem?.kind === "image" && /\.jpe?g(?:[?#].*)?$/i.test(logoItem.url);
  const fileInput = useRef<HTMLInputElement>(null);
  const [upload, setUpload] = useState<
    { kind: "idle" } | { kind: "busy" } | { kind: "error"; message: string }
  >({ kind: "idle" });
  const hasLogo = spec.meta.logo !== undefined;

  const take = (result: LogoResult, said: string, key?: string) => {
    if (!result.ok) {
      if (result.reason !== "unchanged") announce(T.notAllowed);
      return;
    }
    onSpec(result.spec, key);
    announce(said);
  };

  const restyle = (patch: LogoStylePatch, said: string, key: string) =>
    take(setLogoStyle(spec, patch), said, key);

  return (
    <FoldPanel headingId={headingId} heading={T.heading}>
      <p className={styles.help}>{T.help}</p>
      <p className={styles.help}>{T.fileHint}</p>

      {media.host ? (
        <div className={styles.field}>
          <input
            ref={fileInput}
            type="file"
            className={styles.visuallyHidden}
            aria-label={T.fileLabel}
            accept="image/png,image/jpeg,image/webp,image/gif"
            tabIndex={-1}
            onChange={(event) => {
              void onFile(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <button
            type="button"
            className={styles.add}
            aria-disabled={upload.kind === "busy"}
            onClick={() => {
              if (upload.kind !== "busy") fileInput.current?.click();
            }}
          >
            {hasLogo ? T.uploadReplace : T.upload}
          </button>
          {upload.kind === "busy" ? (
            <p className={styles.help}>{T.uploading}</p>
          ) : null}
          {upload.kind === "error" ? (
            <p role="alert" className={styles.errorText}>
              {upload.message}
            </p>
          ) : null}
        </div>
      ) : null}

      <MediaField
        label={T.name}
        name={T.name}
        accepts="image"
        required
        currentId={spec.meta.logo}
        env={media}
        onPick={(id, add?: MediaItem) => setLogoFrom(id, add)}
        onClear={() => undefined}
        announce={announce}
        problems={[]}
        errorId={`${headingId}-error`}
      />

      {isJpeg ? (
        <p role="note" className={styles.help}>
          {T.jpegWarning}
        </p>
      ) : null}

      {hasLogo ? (
        <>
          <ColourPart
            name={T.background}
            value={style?.backgroundColor ?? ""}
            siteValue="#ffffff"
            placeholder={T.noBackground}
            clearLabel={T.clearBackground}
            onChange={(hex) =>
              restyle(
                { backgroundColor: hex },
                hex === undefined ? T.backgroundRemoved : T.backgroundChanged,
                "logo:background",
              )
            }
          />

          <div className={styles.field}>
            <label htmlFor={sizeId} className={styles.label}>
              {T.size}
            </label>
            <select
              id={sizeId}
              className={styles.select}
              value={style?.size ?? "md"}
              onChange={(event) =>
                restyle(
                  {
                    size:
                      event.target.value === "md"
                        ? undefined
                        : (event.target.value as (typeof LOGO_SIZES)[number]),
                  },
                  T.sizeChanged,
                  "logo:size",
                )
              }
            >
              {LOGO_SIZES.map((size) => (
                <option key={size} value={size}>
                  {T.sizes[size]}
                </option>
              ))}
            </select>
            <p className={styles.help}>{T.sizeHelp}</p>
          </div>

          <label className={styles.check}>
            <input
              type="checkbox"
              checked={footer === "on"}
              disabled={footer === "no-footer"}
              onChange={(event) =>
                take(
                  setFooterLogo(spec, event.target.checked),
                  event.target.checked ? T.footerOn : T.footerOff,
                )
              }
            />
            <span>{T.footer}</span>
          </label>
          <p className={styles.help}>
            {footer === "no-footer" ? T.noFooter : T.footerHelp}
          </p>

          <button
            type="button"
            className={styles.add}
            onClick={() => take(clearLogo(spec), T.removed)}
          >
            {T.remove}
          </button>
          <p className={styles.help}>{T.removeHelp}</p>
        </>
      ) : null}

      {spec.design.tokens.darkColors !== undefined ? (
        <DarkLogo
          spec={spec}
          onSpec={onSpec}
          announce={announce}
          media={media}
        />
      ) : null}
    </FoldPanel>
  );

  /** A file was chosen: upload it, name it from the file, and use it. */
  async function onFile(file: File | undefined) {
    const host = media.host;
    if (!file || !host) return;
    setUpload({ kind: "busy" });
    const result = await uploadLogoFile(host, file, media.newId("image"));
    if (!result.ok) {
      setUpload({
        kind: "error",
        message: failureText(result.reason, result.limitBytes),
      });
      return;
    }
    setUpload({ kind: "idle" });
    setLogoFrom(result.item.id, result.item);
    announce(T.uploaded(result.item.alt));
  }

  /**
   * A logo was chosen: use it now (the tab icon is the logo itself for the
   * moment), then make the square copy for the tab icon in the background.
   */
  function setLogoFrom(id: string, add?: MediaItem) {
    const result = setLogo(spec, id, add);
    if (!result.ok) {
      if (result.reason !== "unchanged") announce(T.notAllowed);
      return;
    }
    onSpec(result.spec);
    const logo = result.spec.mediaLibrary.find((item) => item.id === id);
    const host = media.host;
    if (!logo || !host) return;
    let iconId = `${id}-icon`;
    for (let n = 2; result.spec.mediaLibrary.some((m) => m.id === iconId); n++)
      iconId = `${id}-icon-${n}`;
    void makeLogoIcon(host, logo, iconId).then((made) => {
      const next = made.ok ? setLogoIcon(latest.current, id, made.item) : null;
      if (next?.ok) {
        onSpec(next.spec, "logo:icon");
        announce(T.iconMade);
      } else if (!made.ok) {
        announce(T.iconFallback);
      }
    });
  }
}

type UploadState =
  { kind: "idle" } | { kind: "busy" } | { kind: "error"; message: string };

/**
 * The "Logo Dark site" box (P3.21), on a site with a dark theme only.
 * Unticked, it is all there is. Ticked, an upload button: the chosen file is
 * uploaded, named from its file name and used at once as `meta.darkLogo`, the
 * header's logo in the dark theme. Unticking stops using it (the file stays in
 * the library); undo brings it back. A site that has a dark logo starts ticked.
 */
function DarkLogo({ spec, onSpec, announce, media }: LogoPanelProps) {
  const [ticked, setTicked] = useState(false);
  const [upload, setUpload] = useState<UploadState>({ kind: "idle" });
  const fileInput = useRef<HTMLInputElement>(null);
  // The newest spec, and how often the box was unticked, for an upload that
  // finishes after a render (an untick in the meantime wins).
  const latest = useRef(spec);
  const unticks = useRef(0);
  useEffect(() => {
    latest.current = spec;
  });
  const item =
    spec.meta.darkLogo === undefined
      ? undefined
      : spec.mediaLibrary.find((m) => m.id === spec.meta.darkLogo);
  const on = ticked || item !== undefined;

  const toggle = (checked: boolean) => {
    setTicked(checked);
    if (checked) return;
    unticks.current += 1;
    setUpload({ kind: "idle" });
    const result = clearDarkLogo(spec);
    if (result.ok) {
      onSpec(result.spec);
      announce(T.darkRemoved);
    }
  };

  return (
    <>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={on}
          onChange={(event) => toggle(event.target.checked)}
        />
        <span>{T.darkToggle}</span>
      </label>
      {on ? (
        <>
          <p className={styles.help}>{T.darkHelp}</p>
          {item?.kind === "image" ? (
            <p className={styles.help}>{T.darkCurrent(item.alt)}</p>
          ) : null}
          {media.host ? (
            <div className={styles.field}>
              <input
                ref={fileInput}
                type="file"
                className={styles.visuallyHidden}
                aria-label={T.darkFileLabel}
                accept="image/png,image/jpeg,image/webp,image/gif"
                tabIndex={-1}
                onChange={(event) => {
                  void onFile(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
              <button
                type="button"
                className={styles.add}
                aria-disabled={upload.kind === "busy"}
                onClick={() => {
                  if (upload.kind !== "busy") fileInput.current?.click();
                }}
              >
                {item ? T.darkUploadReplace : T.darkUpload}
              </button>
              {upload.kind === "busy" ? (
                <p className={styles.help}>{T.darkUploading}</p>
              ) : null}
              {upload.kind === "error" ? (
                <p role="alert" className={styles.errorText}>
                  {upload.message}
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </>
  );

  /** A file was chosen: upload it, name it from the file, and use it. */
  async function onFile(file: File | undefined) {
    const host = media.host;
    if (!file || !host) return;
    const at = unticks.current;
    setUpload({ kind: "busy" });
    const result = await uploadLogoFile(host, file, media.newId("image"));
    if (unticks.current !== at) return;
    if (!result.ok) {
      setUpload({
        kind: "error",
        message: failureText(result.reason, result.limitBytes),
      });
      return;
    }
    setUpload({ kind: "idle" });
    const next = setDarkLogo(latest.current, result.item.id, result.item);
    if (!next.ok) {
      announce(T.notAllowed);
      return;
    }
    onSpec(next.spec);
    announce(T.darkUploaded(result.item.alt));
  }
}
