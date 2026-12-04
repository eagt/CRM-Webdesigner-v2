import { sectionSchema, type SectionType } from "@/spec";
import {
  BLOCK_LABEL,
  FIELD_LABEL,
  LIST_ITEM_NAME,
  OPTION_LABEL,
  UI,
} from "./strings";

/**
 * Forms from the content schemas (P4.3). `fieldsFor(type)` reads the Zod
 * schema of a section type's `content` and describes the form for it: one
 * `Field` per key, in the schema's order. Nothing about a section type is
 * written here, so a new type, a new key or a changed rule in `src/spec`
 * shows up in the editor without a change in this file (a key that needs a
 * special control is the only exception, see `REFERENCE_KEYS` and
 * `MULTILINE_KEYS`; `tests/editor/content-form.test.ts` fails when the
 * two lists and the schema disagree).
 *
 * What the schema gives: optional or not (required marker), a string, a
 * boolean, an object (a group), an array (a list, with its minimum length),
 * a discriminated union (a choice, the button's target) and the string format
 * (email, URL). The rules themselves are never copied: the form builds a
 * value, and the spec schema (`updateSectionContent`) is what says whether
 * it is good. What the schema cannot say lives in the small tables below.
 */

/** A control of the form. `path` is built by the renderer: keys and list positions. */
export type Field =
  | {
      kind: "text";
      key: string;
      label: string;
      required: boolean;
      /** A long text: a text area. */
      multiline: boolean;
      input: "text" | "email" | "tel" | "url";
    }
  | { kind: "toggle"; key: string; label: string; required: boolean }
  /** An id of the media library, a form or a gallery: shown, not edited here (P4.4 owns media). */
  | {
      kind: "reference";
      key: string;
      label: string;
      required: boolean;
      refers: "media" | "form" | "gallery";
      /** For media: the kind the slot takes (the key decides, `sectionRefs` is the check). */
      accepts?: "image" | "video" | "any";
    }
  /** A page of the site, chosen from a list. */
  | { kind: "page"; key: string; label: string; required: boolean }
  | {
      kind: "group";
      key: string;
      label: string;
      required: boolean;
      fields: Field[];
    }
  | {
      kind: "list";
      key: string;
      label: string;
      required: boolean;
      /** The fewest entries the schema accepts. */
      min: number;
      /** The most entries the schema accepts, if it says. */
      max?: number;
      /** What one entry is called: "Service". */
      itemName: string;
      /** An entry: a group, or a text for a list of plain texts. Its `key` is empty. */
      item: Field;
    }
  | {
      kind: "choice";
      key: string;
      label: string;
      required: boolean;
      /** The key that says which option the value is (`kind`). */
      discriminator: string;
      options: { value: string; label: string; fields: Field[] }[];
    }
  /**
   * A list whose entries are each one of several kinds (a custom section's
   * blocks, P8.3b): an entry's kind is chosen when it is added and never
   * changes, entries can be moved, and removing one is a delete.
   */
  | {
      kind: "blocks";
      key: string;
      label: string;
      required: boolean;
      /** The key that holds an entry's kind (`kind`). */
      discriminator: string;
      min: number;
      options: { value: string; label: string; fields: Field[] }[];
    };

/** What the form needs to know about the site, apart from the section. */
export interface FormContext {
  /** The pages a link can point to. */
  pages: readonly { id: string; title: string }[];
}

// ---------------------------------------------------------------------------
// What a schema cannot say
// ---------------------------------------------------------------------------

/**
 * Keys that hold an id of something else (the schema calls them plain ids).
 * Every media, form and gallery field of every section type is here; the
 * test compares this with `sectionRefs`, so a new one cannot be forgotten.
 */
const REFERENCE_KEYS: Record<string, "media" | "form" | "gallery"> = {
  visual: "media",
  image: "media",
  avatar: "media",
  video: "media",
  photo: "media",
  logo: "media",
  formId: "form",
  galleryId: "gallery",
};

/** What a media slot takes: `visual` either, `video` a video, every other key an image. */
const mediaAccepts = (key: string): "image" | "video" | "any" =>
  key === "visual" ? "any" : key === "video" ? "video" : "image";

/** Texts that run to a paragraph, so they get a text area. */
export const MULTILINE_KEYS: ReadonlySet<string> = new Set([
  "intro",
  "body",
  "description",
  "answer",
  "quote",
  "bio",
  "note",
  "address",
]);

/** `primaryButton` → `Primary button`, for a key with no entry in `FIELD_LABEL`. */
function humanize(key: string): string {
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const labelOf = (key: string) => FIELD_LABEL[key] ?? humanize(key);

// ---------------------------------------------------------------------------
// Reading a Zod schema
// ---------------------------------------------------------------------------

/**
 * The few parts of Zod 4's internals the generator reads (`_zod.def`). Zod
 * does not export a type for them, so they are described here; if a Zod
 * upgrade moves them, `tests/editor/content-form.test.ts` fails first.
 */
interface Node {
  _zod: { def: Def };
}
interface Def {
  type: string;
  format?: string;
  innerType?: Node;
  element?: Node;
  shape?: Record<string, Node>;
  options?: Node[];
  discriminator?: string;
  values?: unknown[];
  checks?: {
    _zod: { def: { check: string; minimum?: number; maximum?: number } };
  }[];
}

const defOf = (node: Node): Def => node._zod.def;

function fieldFor(type: SectionType, key: string, schema: Node): Field | null {
  let node = schema;
  let required = true;
  if (defOf(node).type === "optional") {
    required = false;
    node = defOf(node).innerType as Node;
  }
  const def = defOf(node);
  const label = labelOf(key);

  switch (def.type) {
    case "string": {
      const refers = REFERENCE_KEYS[key];
      if (refers) {
        return {
          kind: "reference",
          key,
          label,
          required,
          refers,
          ...(refers === "media" ? { accepts: mediaAccepts(key) } : {}),
        };
      }
      if (key === "pageId") return { kind: "page", key, label, required };
      const input =
        def.format === "email"
          ? "email"
          : def.format === "url"
            ? "url"
            : key === "phone"
              ? "tel"
              : "text";
      return {
        kind: "text",
        key,
        label,
        required,
        multiline: MULTILINE_KEYS.has(key),
        input,
      };
    }
    case "boolean":
      return { kind: "toggle", key, label, required };
    case "object":
      return {
        kind: "group",
        key,
        label,
        required,
        fields: fieldsOfShape(type, def.shape ?? {}),
      };
    case "array": {
      const item = fieldFor(type, "", def.element as Node);
      if (!item) return null;
      const check = (name: string) =>
        def.checks?.find((c) => c._zod.def.check === name)?._zod.def;
      const min = check("min_length")?.minimum ?? 0;
      if (item.kind === "choice") {
        // Entries of several kinds: labelled by `BLOCK_LABEL`.
        return {
          kind: "blocks",
          key,
          label,
          required,
          discriminator: item.discriminator,
          min,
          options: item.options.map((option) => ({
            ...option,
            label: BLOCK_LABEL[option.value] ?? option.label,
          })),
        };
      }
      const max = check("max_length")?.maximum;
      return {
        kind: "list",
        key,
        label,
        required,
        min,
        ...(max === undefined ? {} : { max }),
        itemName: LIST_ITEM_NAME[`${type}.${key}`] ?? UI.form.item,
        item,
      };
    }
    case "union": {
      const discriminator = def.discriminator;
      if (!discriminator) return null;
      const options = (def.options ?? []).flatMap((option) => {
        const shape = defOf(option).shape ?? {};
        const value = defOf(shape[discriminator]).values?.[0];
        if (typeof value !== "string") return [];
        const rest = Object.fromEntries(
          Object.entries(shape).filter(([name]) => name !== discriminator),
        );
        return [
          {
            value,
            label: OPTION_LABEL[value] ?? humanize(value),
            fields: fieldsOfShape(type, rest),
          },
        ];
      });
      return { kind: "choice", key, label, required, discriminator, options };
    }
    default:
      // A literal, or anything else the form has no control for: nothing to edit.
      return null;
  }
}

function fieldsOfShape(
  type: SectionType,
  shape: Record<string, Node>,
): Field[] {
  return Object.entries(shape).flatMap(([key, schema]) => {
    const field = fieldFor(type, key, schema);
    return field ? [field] : [];
  });
}

const cache = new Map<SectionType, Field[]>();

/**
 * The form of a section type's content, from its schema. Empty for a type
 * with nothing to edit yet (blog post). Cached: the schemas are fixed.
 */
export function fieldsFor(type: SectionType): Field[] {
  const cached = cache.get(type);
  if (cached) return cached;
  const option = sectionSchema.options.find(
    (candidate) => candidate.shape.type.value === type,
  );
  const content = option?.shape.content as unknown as Node | undefined;
  const fields = content ? fieldsOfShape(type, defOf(content).shape ?? {}) : [];
  cache.set(type, fields);
  return fields;
}

// ---------------------------------------------------------------------------
// Values: paths, blanks, pruning
// ---------------------------------------------------------------------------

export type Path = readonly (string | number)[];

/** `["items", 0, "title"]` → `items.0.title`: the key of a field in the error map. */
export const pathKey = (path: Path): string => path.join(".");

export type Json = Record<string, unknown>;

/** The value at `path`, or `undefined`. */
export function getAt(value: unknown, path: Path): unknown {
  let current = value;
  for (const step of path) {
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<string | number, unknown>)[step];
  }
  return current;
}

/** A copy of `value` with `next` at `path` (`undefined` removes a key). Never mutates. */
export function setAt(value: unknown, path: Path, next: unknown): unknown {
  if (path.length === 0) return next;
  const [step, ...rest] = path;
  if (Array.isArray(value)) {
    const copy = [...value];
    copy[step as number] = setAt(copy[step as number], rest, next);
    return copy;
  }
  const copy: Json = { ...((value as Json | undefined) ?? {}) };
  const inner = setAt(copy[step as string], rest, next);
  if (inner === undefined) delete copy[step as string];
  else copy[step as string] = inner;
  return copy;
}

/** The value a new entry, or a newly added optional group, starts with: required fields only. */
export function blankValue(field: Field, context: FormContext): unknown {
  switch (field.kind) {
    case "text":
      return "";
    case "toggle":
      return false;
    case "reference":
      return undefined;
    case "page":
      return context.pages[0]?.id ?? "";
    case "group":
      return blankObject(field.fields, context);
    case "list":
      return Array.from({ length: field.min }, () =>
        blankValue(field.item, context),
      );
    case "choice": {
      const first = field.options[0];
      return first ? choiceBlank(field, first.value, context) : undefined;
    }
    case "blocks": {
      const first = field.options[0];
      return first
        ? Array.from({ length: field.min }, () =>
            blockBlank(field, first.value, context),
          )
        : [];
    }
  }
}

function blankObject(fields: Field[], context: FormContext): Json {
  const out: Json = {};
  for (const field of fields) {
    if (!field.required) continue;
    const value = blankValue(field, context);
    if (value !== undefined) out[field.key] = value;
  }
  return out;
}

/** A choice set to `option`: its discriminator and the option's required fields. */
export function choiceBlank(
  field: Extract<Field, { kind: "choice" | "blocks" }>,
  option: string,
  context: FormContext,
): Json {
  const chosen = field.options.find((candidate) => candidate.value === option);
  return {
    [field.discriminator]: option,
    ...blankObject(chosen?.fields ?? [], context),
  };
}

/** A new block of kind `kind`: its kind and its required fields. */
export function blockBlank(
  field: Extract<Field, { kind: "blocks" }>,
  kind: string,
  context: FormContext,
): Json {
  return choiceBlank(field, kind, context);
}

const isBlank = (value: unknown) =>
  typeof value === "string" && value.trim() === "";

function pruneValue(field: Field, value: unknown): unknown {
  switch (field.kind) {
    case "text":
      // A blank text is "no text": the key is left out (the spec never
      // stores an empty string). A required one stays blank so the schema
      // can say it is missing.
      return isBlank(value) ? (field.required ? "" : undefined) : value;
    case "group":
      return pruneObject(field.fields, value);
    case "list": {
      if (!Array.isArray(value)) return value;
      if (value.length === 0 && !field.required) return undefined;
      return value.map((entry) => pruneValue(field.item, entry));
    }
    case "choice":
      return pruneChoice(field, value);
    case "blocks":
      return Array.isArray(value)
        ? value.map((entry) => pruneChoice(field, entry))
        : value;
    default:
      return value;
  }
}

function pruneChoice(
  field: Extract<Field, { kind: "choice" | "blocks" }>,
  value: unknown,
): unknown {
  if (typeof value !== "object" || value === null) return value;
  const chosen = field.options.find(
    (option) => option.value === (value as Json)[field.discriminator],
  );
  return pruneObject(chosen?.fields ?? [], value);
}

function pruneObject(fields: Field[], value: unknown): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return value;
  }
  // Keys the form does not know (a type with a fixed placeholder) are kept as they are.
  const out: Json = { ...(value as Json) };
  for (const field of fields) {
    const next = pruneValue(field, out[field.key]);
    if (next === undefined) delete out[field.key];
    else out[field.key] = next;
  }
  return out;
}

/**
 * The content as the spec wants it, from what the form holds: a blank
 * optional text or an empty optional list is left out. Pure.
 */
export function pruneContent(fields: Field[], content: Json): Json {
  return pruneObject(fields, content) as Json;
}

// ---------------------------------------------------------------------------
// Problems
// ---------------------------------------------------------------------------

/** One thing wrong with a content value, as the spec schema reports it. */
export interface ContentIssue {
  /** Relative to the section's `content`. Empty for the content as a whole. */
  path: (string | number)[];
  /** Zod's issue code (`too_small`, `invalid_format`, ...). */
  code: string;
  /** Zod's own message. */
  message: string;
  /** For `too_small` and `too_big`: what was measured (`string`, `array`). */
  origin?: string;
  minimum?: number;
  /** For `invalid_format`: `email`, `url`, `regex`... */
  format?: string;
}

/** An issue in words the team reads. Our message for the usual ones; the schema's own for the rest. */
export function issueText(issue: ContentIssue): string {
  if (issue.code === "invalid_type") return UI.form.required;
  if (issue.code === "too_small" && issue.origin === "string") {
    return UI.form.required;
  }
  if (issue.code === "too_small" && issue.origin === "array") {
    return UI.form.atLeast(issue.minimum ?? 1);
  }
  if (issue.code === "invalid_format" && issue.format === "email") {
    return UI.form.badEmail;
  }
  if (issue.code === "invalid_format" && issue.format === "url") {
    return UI.form.badUrl;
  }
  // Custom rules and patterns carry a message written for people.
  return issue.message;
}
