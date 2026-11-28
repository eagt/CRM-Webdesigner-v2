import type { CollectionDiff, SiteSpec, SpecDiff, ValueChange } from "@/spec";
import { SECTION_TYPE_LABEL } from "./strings";

/**
 * A version diff in plain words (P4.8): one short sentence per change, for the
 * history panel. Pure; the diff itself is `diffSpecs` (P1.7), which ignores
 * `meta.version`, `updatedAt` and `updatedBy`.
 *
 * Page names come from the newer spec (the older one for a page that was
 * removed), so a sentence names a page the team can recognise.
 */
export function describeDiff(
  diff: SpecDiff,
  before: SiteSpec,
  after: SiteSpec,
): string[] {
  const lines: string[] = [];
  const pageTitle = (id: string) =>
    after.pages.find((page) => page.id === id)?.title ??
    before.pages.find((page) => page.id === id)?.title ??
    "a page";
  const quoted = (name: string) => `“${name}”`;

  for (const item of diff.pages.added) {
    lines.push(`Added the page ${quoted(item.value.title)}.`);
  }
  for (const item of diff.pages.removed) {
    lines.push(`Removed the page ${quoted(item.value.title)}.`);
  }
  for (const item of diff.pages.moved) {
    lines.push(`Moved the page ${quoted(pageTitle(item.id))}.`);
  }
  for (const item of diff.pages.changed) {
    lines.push(
      `Changed the page ${quoted(pageTitle(item.id))}: ${fields(item.changes)}.`,
    );
  }

  for (const item of diff.sections.added) {
    lines.push(
      `Added ${SECTION_TYPE_LABEL[item.type]} to ${quoted(pageTitle(item.pageId))}.`,
    );
  }
  for (const item of diff.sections.removed) {
    lines.push(
      `Removed ${SECTION_TYPE_LABEL[item.type]} from ${quoted(pageTitle(item.pageId))}.`,
    );
  }
  for (const item of diff.sections.moved) {
    const label = SECTION_TYPE_LABEL[item.type];
    lines.push(
      item.from.pageId === item.to.pageId
        ? `Moved ${label} on ${quoted(pageTitle(item.to.pageId))} to position ${item.to.index + 1}.`
        : `Moved ${label} from ${quoted(pageTitle(item.from.pageId))} to ${quoted(pageTitle(item.to.pageId))}.`,
    );
  }
  for (const item of diff.sections.changed) {
    lines.push(
      `Changed ${SECTION_TYPE_LABEL[item.type]} on ${quoted(pageTitle(item.pageId))}: ${fields(item.changes, "content")}.`,
    );
  }

  if (diff.design.length > 0) {
    lines.push(`Changed the design: ${fields(diff.design, "tokens")}.`);
  }
  if (diff.navigation.length > 0) {
    lines.push("Changed the navigation.");
  }
  if (diff.meta.length > 0) {
    lines.push(`Changed the site details: ${fields(diff.meta)}.`);
  }
  if (diff.source.length > 0) lines.push("Changed where the site came from.");

  collection(lines, "Media library", diff.mediaLibrary);
  collection(lines, "Galleries", diff.galleries);
  collection(lines, "Blog posts", diff.blog.posts);
  if (diff.blog.settings.length > 0) lines.push("Changed the blog settings.");
  collection(lines, "Forms", diff.forms);
  collection(lines, "Redirects", diff.redirects);
  return lines;
}

/** "3 added, 1 changed": one line for a list the team does not read item by item. */
function collection<V>(
  lines: string[],
  label: string,
  diff: CollectionDiff<V>,
) {
  const parts = [
    diff.added.length ? `${diff.added.length} added` : "",
    diff.removed.length ? `${diff.removed.length} removed` : "",
    diff.changed.length ? `${diff.changed.length} changed` : "",
    diff.moved.length ? `${diff.moved.length} moved` : "",
  ].filter(Boolean);
  if (parts.length > 0) lines.push(`${label}: ${parts.join(", ")}.`);
}

/** The names of the fields a list of changes touched, such as "heading, buttons". */
function fields(changes: readonly ValueChange[], skip?: string): string {
  const names: string[] = [];
  for (const change of changes) {
    const [first, second] = change.path;
    const name = String(skip !== undefined && first === skip ? second : first);
    const word = name === "undefined" ? "details" : humanise(name);
    if (!names.includes(word)) names.push(word);
  }
  return names.length > 0 ? names.join(", ") : "details";
}

/** `ctaLabel` → `cta label`. */
function humanise(key: string): string {
  return key.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
}
