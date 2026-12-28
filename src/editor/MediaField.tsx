"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { storageLevel, uploadLimitBytes } from "@/crm/media/limits";
import type { MediaItem } from "@/spec";
import { classifyVideoAddress } from "./media-upload";
import {
  altFromFileName,
  uploadImage,
  uploadVideo,
  videoFromLink,
  type Built,
  type MediaFailure,
} from "./media-upload";
import { itemName, type Accepts, type MediaEnv } from "./media-types";
import { UI } from "./strings";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  ACTION,
  FIELD,
  GROUP,
  HELP,
  LABEL,
  LEGEND,
  READ_ONLY,
  REQUIRED_MARK,
  UNAVAILABLE,
} from "./editor-ui";

const T = UI.media;
const mb = (bytes: number) =>
  `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;

export interface MediaFieldProps {
  /** The visible name of the slot, e.g. "Visual". */
  label: ReactNode;
  /** Plain text of the name, for announcements. */
  name: string;
  accepts: Accepts;
  required: boolean;
  currentId: string | undefined;
  env: MediaEnv;
  /** Use a library item, or a new one that is added to the library in the same edit. */
  onPick: (id: string, add?: MediaItem) => void;
  onClear: () => void;
  announce: (text: string) => void;
  problems: string[];
  errorId: string;
}

type Mode = "closed" | "choose" | "details";

/**
 * A media slot of a section (P4.4): what is there now, and a picker to
 * choose from the library, upload a file or add a video link. The picker is
 * a region in place (not a modal), so nothing traps focus: opening moves
 * focus to its heading, Escape or Close puts it back on the button that
 * opened it.
 */
export function MediaField(props: MediaFieldProps) {
  const { label, name, accepts, required, currentId, env, onClear, announce } =
    props;
  const [mode, setMode] = useState<Mode>("closed");
  const base = useId();
  const opener = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const current = env.library.find((item) => item.id === currentId);
  const kindWord = accepts === "any" ? "image or video" : accepts;

  useEffect(() => {
    if (mode !== "closed") heading.current?.focus();
  }, [mode]);

  const close = () => {
    setMode("closed");
    // After the region has gone, put focus back on the button that opened it.
    queueMicrotask(() => opener.current?.focus());
  };

  const pick = (id: string, add?: MediaItem) => {
    props.onPick(id, add);
    const item = add ?? env.library.find((entry) => entry.id === id);
    announce(T.attached(item ? itemName(item) : id, name));
    close();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      close();
    }
  };

  return (
    <Field className={FIELD}>
      <FieldTitle id={`${base}-label`} className={LABEL}>
        {label}
      </FieldTitle>
      <p aria-labelledby={`${base}-label`} className={READ_ONLY}>
        {currentId
          ? T.current(current ? itemName(current) : currentId)
          : T.none}
      </p>
      {props.problems.length > 0 ? (
        <FieldError id={props.errorId} role={undefined}>
          {props.problems.join(" ")}
        </FieldError>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          ref={opener}
          type="button"
          variant="outline"
          className={ACTION}
          aria-expanded={mode === "choose"}
          aria-controls={`${base}-picker`}
          onClick={() => setMode(mode === "choose" ? "closed" : "choose")}
        >
          {currentId ? T.replace(kindWord) : T.choose(kindWord)}
        </Button>
        {current ? (
          <Button
            type="button"
            variant="outline"
            className={ACTION}
            aria-expanded={mode === "details"}
            aria-controls={`${base}-picker`}
            onClick={() => setMode(mode === "details" ? "closed" : "details")}
          >
            {T.editDetails}
          </Button>
        ) : null}
        {currentId && !required ? (
          <Button
            type="button"
            variant="outline"
            className={ACTION}
            onClick={() => {
              onClear();
              announce(T.removed(name));
              opener.current?.focus();
            }}
          >
            {T.removeFromSection}
          </Button>
        ) : null}
      </div>
      {currentId && !required ? <p className={HELP}>{T.removeHelp}</p> : null}

      {mode !== "closed" ? (
        <Card
          id={`${base}-picker`}
          size="sm"
          role="group"
          aria-labelledby={`${base}-heading`}
          className="grid-cols-[minmax(0,1fr)] gap-3 px-3"
          onKeyDown={onKeyDown}
        >
          <h3
            ref={heading}
            id={`${base}-heading`}
            tabIndex={-1}
            className="m-0 rounded text-base font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {mode === "details" && current
              ? T.detailsHeading(itemName(current))
              : UI.media.pickerHeading(name)}
          </h3>
          <p className={HELP}>{T.escapeHint}</p>
          {mode === "details" && current ? (
            <DetailsForm
              key={current.id}
              item={current}
              env={env}
              announce={announce}
              onDone={close}
            />
          ) : (
            <Chooser
              accepts={accepts}
              currentId={currentId}
              env={env}
              onPick={pick}
              announce={announce}
            />
          )}
          <Button
            type="button"
            variant="outline"
            className={ACTION}
            onClick={close}
          >
            {T.close}
          </Button>
        </Card>
      ) : null}
    </Field>
  );
}

// ---------------------------------------------------------------------------

const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/avif,image/gif";
const VIDEO_ACCEPT = "video/mp4,video/webm";

function Chooser({
  accepts,
  currentId,
  env,
  onPick,
  announce,
}: {
  accepts: Accepts;
  currentId: string | undefined;
  env: MediaEnv;
  onPick: (id: string, add?: MediaItem) => void;
  announce: (text: string) => void;
}) {
  const fits = env.library.filter(
    (item) => accepts === "any" || item.kind === accepts,
  );
  const base = useId();
  const canVideo = accepts !== "image";
  return (
    <>
      <StorageNote env={env} />
      <FieldSet className={GROUP}>
        <FieldLegend className={LEGEND}>{T.libraryHeading}</FieldLegend>
        {fits.length === 0 ? (
          <p className={HELP}>{T.libraryEmpty}</p>
        ) : (
          <>
            {/* The column heading; each radio carries the full name for a screen reader. */}
            <p className="m-0 text-end text-sm font-bold" aria-hidden="true">
              {T.useThis}
            </p>
            <RadioGroup
              aria-label={T.libraryHeading}
              value={currentId ?? ""}
              onValueChange={(next) => onPick(String(next))}
              className="grid-cols-[minmax(0,1fr)] gap-2"
            >
              {fits.map((item) => (
                <div
                  key={item.id}
                  className="grid grid-cols-[minmax(0,1fr)_2.25rem] items-center gap-2 rounded-lg border border-border p-2"
                >
                  <FieldLabel
                    htmlFor={`${base}-use-${item.id}`}
                    className="min-w-0 cursor-pointer flex-col items-start gap-1 font-normal"
                  >
                    <span className="[overflow-wrap:anywhere]">
                      {itemName(item)}
                    </span>
                    <span className={HELP}>
                      {item.kind === "image"
                        ? `${item.width} × ${item.height}`
                        : "Video"}
                    </span>
                  </FieldLabel>
                  <RadioGroupItem
                    id={`${base}-use-${item.id}`}
                    value={item.id}
                    className="justify-self-center"
                    aria-label={T.pickItem(itemName(item))}
                  />
                </div>
              ))}
            </RadioGroup>
          </>
        )}
      </FieldSet>
      <UploadForm
        accepts={accepts}
        env={env}
        onPick={onPick}
        announce={announce}
      />
      {canVideo ? (
        <LinkForm env={env} onPick={onPick} announce={announce} />
      ) : null}
    </>
  );
}

function StorageNote({ env }: { env: MediaEnv }) {
  const used = env.host?.usedBytes;
  if (used == null) return null;
  const { level, percent } = storageLevel(used);
  if (level === "ok") return null;
  return (
    <Alert variant="destructive" role="note">
      {level === "full" ? T.storage.full(percent) : T.storage.warn(percent)}
    </Alert>
  );
}

export function failureText(reason: MediaFailure, limitBytes?: number): string {
  switch (reason) {
    case "type":
      return T.errors.type;
    case "empty":
      return T.errors.empty;
    case "too-large":
      return T.errors.tooLarge(mb(limitBytes ?? uploadLimitBytes(undefined)));
    case "unreadable":
      return T.errors.unreadable;
    case "storage-full":
      return T.errors.storageFull;
    case "signed-out":
      return T.errors.signedOut;
    case "invalid":
      return T.errors.invalid;
    case "content":
      return T.errors.content;
    default:
      return T.errors.failed;
  }
}

type Errors = Partial<Record<string, string>>;

/** A labelled text control with its help and its problem tied to it. */
function Text({
  id,
  label,
  help,
  error,
  value,
  onChange,
  required = false,
  type = "text",
  multiline = false,
}: {
  id: string;
  label: string;
  help?: string;
  error?: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  type?: string;
  multiline?: boolean;
}) {
  const describedBy =
    [help ? `${id}-help` : "", error ? `${id}-error` : ""]
      .filter(Boolean)
      .join(" ") || undefined;
  const common = {
    id,
    value,
    "aria-required": required ? true : undefined,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
  };
  return (
    <Field className={FIELD}>
      <FieldLabel htmlFor={id} className={LABEL}>
        {label}
        {required ? (
          <>
            {" "}
            <span className={REQUIRED_MARK}>({UI.form.requiredWord})</span>
          </>
        ) : null}
      </FieldLabel>
      {help ? (
        <FieldDescription id={`${id}-help`}>{help}</FieldDescription>
      ) : null}
      {multiline ? (
        <Textarea
          {...common}
          rows={2}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <Input
          {...common}
          type={type}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {error ? (
        <FieldError id={`${id}-error`} role={undefined}>
          {error}
        </FieldError>
      ) : null}
    </Field>
  );
}

function FileInput({
  id,
  label,
  help,
  error,
  accept,
  onChange,
}: {
  id: string;
  label: string;
  help: string;
  error?: string;
  accept: string;
  onChange: (file: File | null) => void;
}) {
  const describedBy = [`${id}-help`, error ? `${id}-error` : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <Field className={FIELD}>
      <FieldLabel htmlFor={id} className={LABEL}>
        {label} <span className={REQUIRED_MARK}>({UI.form.requiredWord})</span>
      </FieldLabel>
      <FieldDescription id={`${id}-help`}>{help}</FieldDescription>
      <Input
        id={id}
        type="file"
        accept={accept}
        aria-required
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.files?.[0] ?? null)}
      />
      {error ? (
        <FieldError id={`${id}-error`} role={undefined}>
          {error}
        </FieldError>
      ) : null}
    </Field>
  );
}

/** Focus the first control that has a problem and say how many there are. */
function reportProblems(
  base: string,
  errors: Errors,
  order: string[],
  announce: (text: string) => void,
) {
  const keys = order.filter((key) => errors[key]);
  if (keys.length === 0) return;
  announce(T.problems(keys.length));
  document.getElementById(`${base}-${keys[0]}`)?.focus();
}

// ---------------------------------------------------------------------------

function UploadForm({
  accepts,
  env,
  onPick,
  announce,
}: {
  accepts: Accepts;
  env: MediaEnv;
  onPick: (id: string, add?: MediaItem) => void;
  announce: (text: string) => void;
}) {
  const base = useId();
  const host = env.host;
  const [kind, setKind] = useState<"image" | "video">(
    accepts === "video" ? "video" : "image",
  );
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [credit, setCredit] = useState("");
  const [silent, setSilent] = useState(false);
  const [captions, setCaptions] = useState<File | null>(null);
  const [language, setLanguage] = useState("en");
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  if (!host) {
    return (
      <FieldSet className={GROUP}>
        <FieldLegend className={LEGEND}>{T.uploadHeading}</FieldLegend>
        <p className={HELP}>{T.uploadUnavailable}</p>
      </FieldSet>
    );
  }
  const limit = mb(host.maxUploadBytes);
  const isVideo = kind === "video";

  /**
   * An image is uploaded and used as soon as it is chosen: its file name is
   * the alt text, changed afterwards with Edit Details. A video still needs
   * its form (a title, and captions or "no sound").
   */
  const uploadNow = async (chosen: File | null) => {
    if (!chosen || busy) return;
    setFile(chosen);
    setErrors({});
    setBusy(true);
    announce(T.working);
    const result = await uploadImage(
      host,
      { file: chosen, alt: altFromFileName(chosen.name) },
      env.newId("image"),
    );
    setBusy(false);
    if (!result.ok) {
      const problem = { file: failureText(result.reason, result.limitBytes) };
      setErrors(problem);
      announce(problem.file);
      document.getElementById(`${base}-file`)?.focus();
      return;
    }
    announce(T.uploaded(itemName(result.item)));
    onPick(result.item.id, result.item);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const next: Errors = {};
    if (!file) next.file = T.errors.fileRequired;
    if (!text.trim())
      next.text = isVideo ? T.errors.titleRequired : T.errors.altRequired;
    if (isVideo && !silent && !captions)
      next.captions = T.errors.captionsRequired;
    setErrors(next);
    if (Object.keys(next).length > 0 || !file) {
      reportProblems(base, next, ["file", "text", "captions"], announce);
      return;
    }
    setBusy(true);
    announce(T.working);
    const id = env.newId(kind);
    const result: Built<MediaItem> = isVideo
      ? await uploadVideo(
          host,
          {
            file,
            title: text,
            licenceNote: credit,
            captions: silent || !captions ? null : { file: captions, language },
          },
          id,
        )
      : await uploadImage(host, { file, alt: text, licenceNote: credit }, id);
    setBusy(false);
    if (!result.ok) {
      const problem = { file: failureText(result.reason, result.limitBytes) };
      setErrors(problem);
      announce(problem.file);
      document.getElementById(`${base}-file`)?.focus();
      return;
    }
    announce(T.uploaded(itemName(result.item)));
    onPick(result.item.id, result.item);
  };

  return (
    <form
      className={GROUP}
      onSubmit={submit}
      noValidate
      aria-labelledby={`${base}-legend`}
    >
      <h4 id={`${base}-legend`} className={cn(LEGEND, "m-0")}>
        {T.uploadHeading}
      </h4>
      <FileInput
        id={`${base}-file`}
        label={T.fileLabel}
        help={
          accepts === "video"
            ? T.videoFileHelp(limit)
            : accepts === "any"
              ? `${T.imageFileHelp(limit)} ${T.videoFileHelp(limit)}`
              : T.imageFileHelp(limit)
        }
        accept={[
          accepts !== "video" ? IMAGE_ACCEPT : "",
          accepts !== "image" ? VIDEO_ACCEPT : "",
        ]
          .filter(Boolean)
          .join(",")}
        error={errors.file}
        onChange={(chosen) => {
          if (!chosen) return;
          // What the file is decides what happens: an image is used at once,
          // a video asks for its title (from its name) and captions.
          if (accepts === "video" || chosen.type.startsWith("video/")) {
            setKind("video");
            setFile(chosen);
            setText((old) => old || altFromFileName(chosen.name));
            setErrors({});
            return;
          }
          setKind("image");
          void uploadNow(chosen);
        }}
      />
      {!isVideo ? (
        <p className={HELP} aria-live="polite">
          {busy ? T.working : T.imageAuto}
        </p>
      ) : null}
      {isVideo ? (
        <>
          <Text
            id={`${base}-text`}
            label={isVideo ? T.titleLabel : T.altLabel}
            help={isVideo ? T.titleHelp : T.altHelp}
            error={errors.text}
            value={text}
            onChange={setText}
            required
            multiline={!isVideo}
          />
          <Text
            id={`${base}-credit`}
            label={T.creditLabel}
            help={T.creditHelp}
            value={credit}
            onChange={setCredit}
          />
          <CaptionsFields
            base={base}
            silent={silent}
            onSilent={setSilent}
            language={language}
            onLanguage={setLanguage}
            onFile={setCaptions}
            error={errors.captions}
          />
          <Button
            type="submit"
            variant="outline"
            className={cn(ACTION, UNAVAILABLE)}
            aria-disabled={busy ? true : undefined}
          >
            {busy ? T.working : T.submitUpload}
          </Button>
        </>
      ) : null}
    </form>
  );
}

function CaptionsFields({
  base,
  silent,
  onSilent,
  language,
  onLanguage,
  onFile,
  error,
}: {
  base: string;
  silent: boolean;
  onSilent: (value: boolean) => void;
  language: string;
  onLanguage: (value: string) => void;
  onFile: (file: File | null) => void;
  error?: string;
}) {
  return (
    <FieldSet className={GROUP}>
      <FieldLegend className={LEGEND}>{T.soundLegend}</FieldLegend>
      <Field orientation="horizontal" className="min-h-9">
        <Checkbox
          id={`${base}-silent`}
          checked={silent}
          onCheckedChange={(checked) => onSilent(checked === true)}
        />
        <FieldLabel htmlFor={`${base}-silent`}>{T.noSound}</FieldLabel>
      </Field>
      {silent ? null : (
        <>
          <p className={HELP}>{T.captionsHelp}</p>
          <Field className={FIELD}>
            <FieldLabel htmlFor={`${base}-captions`} className={LABEL}>
              {T.captionsFile}
            </FieldLabel>
            <Input
              id={`${base}-captions`}
              type="file"
              accept=".vtt,text/vtt"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${base}-captions-error` : undefined}
              onChange={(event) => onFile(event.target.files?.[0] ?? null)}
            />
            {error ? (
              <FieldError id={`${base}-captions-error`} role={undefined}>
                {error}
              </FieldError>
            ) : null}
          </Field>
          <Text
            id={`${base}-language`}
            label={T.captionsLanguage}
            value={language}
            onChange={onLanguage}
          />
        </>
      )}
    </FieldSet>
  );
}

// ---------------------------------------------------------------------------

function LinkForm({
  env,
  onPick,
  announce,
}: {
  env: MediaEnv;
  onPick: (id: string, add?: MediaItem) => void;
  announce: (text: string) => void;
}) {
  const base = useId();
  const [address, setAddress] = useState("");
  const [title, setTitle] = useState("");
  const [credit, setCredit] = useState("");
  const [silent, setSilent] = useState(false);
  const [captions, setCaptions] = useState<File | null>(null);
  const [language, setLanguage] = useState("en");
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  const kind = address.trim() ? classifyVideoAddress(address).kind : "unknown";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const next: Errors = {};
    if (!address.trim()) next.address = T.errors.linkRequired;
    else if (kind === "unknown") next.address = T.errors.linkUnknown;
    if (!title.trim()) next.title = T.errors.titleRequired;
    if (kind === "file" && !silent && !captions) {
      next.captions = T.errors.captionsRequired;
    }
    setErrors(next);
    if (Object.keys(next).length > 0) {
      reportProblems(base, next, ["address", "title", "captions"], announce);
      return;
    }
    setBusy(true);
    const result = await videoFromLink(
      env.host,
      {
        address,
        title,
        licenceNote: credit,
        captions:
          kind === "file" && !silent && captions
            ? { file: captions, language }
            : null,
      },
      env.newId("video"),
    );
    setBusy(false);
    if (!result.ok) {
      const problem = {
        address: failureText(result.reason, result.limitBytes),
      };
      setErrors(problem);
      announce(problem.address);
      document.getElementById(`${base}-address`)?.focus();
      return;
    }
    onPick(result.item.id, result.item);
  };

  return (
    <form
      className={GROUP}
      onSubmit={submit}
      noValidate
      aria-labelledby={`${base}-legend`}
    >
      <h4 id={`${base}-legend`} className={cn(LEGEND, "m-0")}>
        {T.linkHeading}
      </h4>
      <Text
        id={`${base}-address`}
        label={T.linkLabel}
        help={T.linkHelp}
        error={errors.address}
        value={address}
        onChange={setAddress}
        required
        type="url"
      />
      <Text
        id={`${base}-title`}
        label={T.titleLabel}
        help={T.titleHelp}
        error={errors.title}
        value={title}
        onChange={setTitle}
        required
      />
      <Text
        id={`${base}-credit`}
        label={T.creditLabel}
        help={T.creditHelp}
        value={credit}
        onChange={setCredit}
      />
      {kind === "embed" ? <p className={HELP}>{T.embedCaptions}</p> : null}
      {kind === "file" ? (
        env.host ? (
          <CaptionsFields
            base={base}
            silent={silent}
            onSilent={setSilent}
            language={language}
            onLanguage={setLanguage}
            onFile={setCaptions}
            error={errors.captions}
          />
        ) : (
          <p className={HELP}>{T.uploadUnavailable}</p>
        )
      ) : null}
      <Button
        type="submit"
        variant="outline"
        className={cn(ACTION, UNAVAILABLE)}
        aria-disabled={busy ? true : undefined}
      >
        {T.submitLink}
      </Button>
    </form>
  );
}

// ---------------------------------------------------------------------------

function DetailsForm({
  item,
  env,
  announce,
  onDone,
}: {
  item: MediaItem;
  env: MediaEnv;
  announce: (text: string) => void;
  onDone: () => void;
}) {
  const base = useId();
  const [text, setText] = useState(itemName(item));
  const [credit, setCredit] = useState(item.licenceNote ?? "");
  const [errors, setErrors] = useState<Errors>({});
  const isImage = item.kind === "image";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) {
      const next = {
        text: isImage ? T.errors.altRequired : T.errors.titleRequired,
      };
      setErrors(next);
      reportProblems(base, next, ["text"], announce);
      return;
    }
    const note = credit.trim() || undefined;
    const ok = env.updateItem(
      item.id,
      isImage
        ? { alt: text.trim(), licenceNote: note }
        : { title: text.trim(), licenceNote: note },
    );
    if (ok) {
      announce(T.detailsSaved(text.trim()));
      onDone();
    } else {
      setErrors({ text: T.errors.invalid });
    }
  };

  return (
    <form
      className={GROUP}
      onSubmit={submit}
      noValidate
      aria-label={T.detailsHeading(itemName(item))}
    >
      <p className={HELP}>{T.detailsUsedElsewhere}</p>
      <Text
        id={`${base}-text`}
        label={isImage ? T.altLabel : T.titleLabel}
        help={isImage ? T.altHelp : T.titleHelp}
        error={errors.text}
        value={text}
        onChange={setText}
        required
        multiline={isImage}
      />
      <Text
        id={`${base}-credit`}
        label={T.creditLabel}
        help={T.creditHelp}
        value={credit}
        onChange={setCredit}
      />
      <Button type="submit" variant="outline" className={ACTION}>
        {T.saveDetails}
      </Button>
    </form>
  );
}
