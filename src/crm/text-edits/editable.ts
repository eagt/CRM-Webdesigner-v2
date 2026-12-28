import { fieldsFor, type Field } from "@/editor/content-form";
import type { SiteSpec } from "@/spec";

/**
 * Which texts a client may change, and what a change may do (P11.5). A client
 * edits words only: the words of a visible section, found from the section's
 * content schema (`fieldsFor`), so a new section type or key is covered with no
 * change here. Never listed: links and their targets, emails, phone numbers,
 * media, form and gallery references, toggles, hidden sections, page titles,
 * the design and the structure.
 *
 * The check (`checkTextEdit`) is the wall; the screen only lists what the
 * check would accept. Pure: no database, no React.
 */

/** The longest text a client can send for one field. */
export const MAX_TEXT_EDIT_LENGTH = 4000;

export interface EditableText {
  pageId: string;
  pageTitle: string;
  sectionId: string;
  sectionType: string;
  /** The path of the text in the section's content, joined with dots (`items.0.title`). */
  path: string;
  /** Where it is, for a person: `Service 2 › Title`. */
  label: string;
  text: string;
  /** A long text: a text area. */
  multiline: boolean;
}

type Leaf = Pick<EditableText, "path" | "label" | "text" | "multiline">;

/**
 * Text fields that hold a name the site is wired by, not copy: the id of the
 * section a button scrolls to. Changing one would break a link.
 */
const WIRING_KEYS: ReadonlySet<string> = new Set(["anchorId"]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The words in `value` that `fields` describe: plain-text fields only. */
function leavesOf(
  fields: readonly Field[],
  value: unknown,
  path: readonly (string | number)[],
  label: readonly string[],
): Leaf[] {
  if (!isRecord(value)) return [];
  return fields.flatMap((field) =>
    leavesOfField(field, value[field.key], path, label),
  );
}

function leavesOfField(
  field: Field,
  value: unknown,
  parent: readonly (string | number)[],
  parentLabel: readonly string[],
  /** A list entry has no key of its own: its path and label are the list's. */
  keyed = true,
): Leaf[] {
  const path = keyed ? [...parent, field.key] : parent;
  const label = keyed ? [...parentLabel, field.label] : parentLabel;
  switch (field.kind) {
    case "text":
      return typeof value === "string" &&
        field.input === "text" &&
        !WIRING_KEYS.has(field.key)
        ? [
            {
              path: path.join("."),
              label: label.join(" › "),
              text: value,
              multiline: field.multiline,
            },
          ]
        : [];
    case "group":
      return leavesOf(field.fields, value, path, label);
    case "choice": {
      if (!isRecord(value)) return [];
      const option = field.options.find(
        (o) => o.value === value[field.discriminator],
      );
      return option ? leavesOf(option.fields, value, path, label) : [];
    }
    case "list": {
      if (!Array.isArray(value)) return [];
      const name = field.itemName;
      return value.flatMap((entry, i) =>
        leavesOfField(
          field.item,
          entry,
          [...path, i],
          [...label.slice(0, -1), `${name} ${i + 1}`],
          false,
        ),
      );
    }
    case "blocks": {
      if (!Array.isArray(value)) return [];
      return value.flatMap((entry, i) => {
        if (!isRecord(entry)) return [];
        const option = field.options.find(
          (o) => o.value === entry[field.discriminator],
        );
        return option
          ? leavesOf(
              option.fields,
              entry,
              [...path, i],
              [...label, `${option.label} ${i + 1}`],
            )
          : [];
      });
    }
    default:
      // A reference, a page, a toggle: not words.
      return [];
  }
}

/** Every text of the spec a client may change, in the order of the site. */
export function listEditableTexts(spec: SiteSpec): EditableText[] {
  return spec.pages.flatMap((page) =>
    page.sections.flatMap((section) => {
      if (!section.visible) return [];
      const styled = new Set(Object.keys(section.textStyles ?? {}));
      return leavesOf(fieldsFor(section.type), section.content, [], [])
        .filter((leaf) => !styled.has(leaf.path))
        .map((leaf) => ({
          pageId: page.id,
          pageTitle: page.title,
          sectionId: section.id,
          sectionType: section.type,
          ...leaf,
        }));
    }),
  );
}

export interface TextEditRequest {
  sectionId: string;
  path: string;
  text: string;
}

export type TextEditCheck =
  | { ok: true; before: string; after: string }
  | {
      ok: false;
      code:
        "not_editable" | "invalid_text" | "empty" | "too_long" | "unchanged";
    };

// Control characters other than a line break (tab and the rest stay out).
const CONTROL = /[\u0000-\u0009\u000B-\u001F\u007F]/;

/** What a client's words must be, for the text it replaces. */
export function checkTextEdit(
  spec: SiteSpec,
  request: TextEditRequest,
): TextEditCheck {
  const target = listEditableTexts(spec).find(
    (t) => t.sectionId === request.sectionId && t.path === request.path,
  );
  if (!target) return { ok: false, code: "not_editable" };
  const after = request.text.trim();
  if (after.length === 0) return { ok: false, code: "empty" };
  if (after.length > MAX_TEXT_EDIT_LENGTH) {
    return { ok: false, code: "too_long" };
  }
  if (CONTROL.test(after) || (!target.multiline && /[\n\r]/.test(after))) {
    return { ok: false, code: "invalid_text" };
  }
  if (after.includes("\r")) return { ok: false, code: "invalid_text" };
  if (after === target.text) return { ok: false, code: "unchanged" };
  return { ok: true, before: target.text, after };
}

/**
 * A copy of `spec` with the one string replaced. Throws for an edit the check
 * refuses, so a caller cannot apply what `checkTextEdit` would not accept.
 */
export function applyTextEdit(
  spec: SiteSpec,
  request: TextEditRequest,
): SiteSpec {
  const checked = checkTextEdit(spec, request);
  if (!checked.ok) throw new Error(`Text edit refused: ${checked.code}`);
  const next = structuredClone(spec);
  const section = next.pages
    .flatMap((page) => page.sections)
    .find((s) => s.id === request.sectionId);
  if (!section) throw new Error("Text edit refused: not_editable");
  const steps = request.path
    .split(".")
    .map((step) => (/^\d+$/.test(step) ? Number(step) : step));
  let node: unknown = section.content;
  for (const step of steps.slice(0, -1)) {
    node = (node as Record<string | number, unknown>)[step];
  }
  (node as Record<string | number, unknown>)[steps[steps.length - 1]!] =
    checked.after;
  return next;
}
