import type { SiteSpec } from "./schema";
import type { Section, SectionType } from "./sections";

/**
 * Version diff (P1.7): what changed between two specs, as plain data for a
 * history view. Pure: no clock, no network, no other `src/` folder, never
 * mutates its inputs, and the result shares nothing with them (every value in
 * it is a copy), so it can be sent over the wire or kept after the specs are
 * gone. Rules and decisions are in `src/spec/README.md` ("Version diff").
 */

// ---------------------------------------------------------------------------
// Result types
// ---------------------------------------------------------------------------

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** Keys and list positions leading to a value, e.g. `["content", "items", 2, "title"]`. */
export type ValuePath = (string | number)[];

/**
 * One changed value inside a block (a section, a page, the design...). The path
 * is relative to that block.
 *
 * - `added` / `removed`: a key or list item that appeared or disappeared. The
 *   whole value is given, not its leaves.
 * - `changed`: a value that exists on both sides and differs (including a
 *   change of type, such as an object that became a string).
 *
 * Path rule: it is the position in the NEWER spec. The one exception is a
 * `removed` list item, which has no position in the newer spec, so it carries
 * its position in the older one.
 */
export type ValueChange =
  | { kind: "added"; path: ValuePath; after: JsonValue }
  | { kind: "removed"; path: ValuePath; before: JsonValue }
  | { kind: "changed"; path: ValuePath; before: JsonValue; after: JsonValue };

/** An item present only in the newer spec. `index` is its position there. */
export interface AddedItem<V> {
  id: string;
  index: number;
  value: V;
}

/** An item present only in the older spec. `index` is its position there. */
export interface RemovedItem<V> {
  id: string;
  index: number;
  value: V;
}

/** An item that exists on both sides but sits elsewhere in its list. */
export interface MovedItem {
  id: string;
  /** Position in the older spec's list. */
  from: number;
  /** Position in the newer spec's list. */
  to: number;
}

/** An item on both sides whose value differs. Paths are relative to the item. */
export interface ChangedItem {
  id: string;
  changes: ValueChange[];
}

/**
 * A list of things that have a unique id, diffed by id. Lists are ordered:
 * `added`, `changed` and `moved` by position in the newer spec, `removed` by
 * position in the older one.
 */
export interface CollectionDiff<V> {
  added: AddedItem<V>[];
  removed: RemovedItem<V>[];
  moved: MovedItem[];
  changed: ChangedItem[];
}

/** A page without its sections (sections are diffed site-wide, see `SectionsDiff`). */
export type PageDetails = Omit<SiteSpec["pages"][number], "sections">;

/** Where a section sits: a page and a position in that page's `sections`. */
export interface SectionLocation {
  pageId: string;
  index: number;
}

export interface SectionAdded extends SectionLocation {
  id: string;
  type: SectionType;
  section: Section;
}

export interface SectionRemoved extends SectionLocation {
  id: string;
  type: SectionType;
  section: Section;
}

export interface SectionMoved {
  id: string;
  type: SectionType;
  from: SectionLocation;
  to: SectionLocation;
}

export interface SectionChanged extends SectionLocation {
  id: string;
  /** The section's type in the newer spec. */
  type: SectionType;
  /** Paths relative to the section, e.g. `["content", "heading"]` or `["visible"]`. */
  changes: ValueChange[];
}

/**
 * Sections are matched by `id` across the whole site (the schema makes ids
 * unique site-wide), so a section that goes to another page is `moved`, never
 * `removed` plus `added`. A section can be both `moved` and `changed`; it then
 * appears in both lists. `added` and `changed` and `moved` are in the newer
 * spec's order (pages, then position), `removed` in the older spec's.
 */
export interface SectionsDiff {
  added: SectionAdded[];
  removed: SectionRemoved[];
  moved: SectionMoved[];
  changed: SectionChanged[];
}

export interface SpecDiff {
  /** Everything in `meta` except the revision fields. Paths relative to `meta`. */
  meta: ValueChange[];
  /** Paths relative to `source`. */
  source: ValueChange[];
  /** Template, DESIGN.md and tokens. Paths relative to `design`, e.g. `["tokens", "colors", "primary"]`. */
  design: ValueChange[];
  /** `moved` here means the page's position in `pages` changed. */
  pages: CollectionDiff<PageDetails>;
  sections: SectionsDiff;
  mediaLibrary: CollectionDiff<SiteSpec["mediaLibrary"][number]>;
  galleries: CollectionDiff<SiteSpec["galleries"][number]>;
  blog: {
    posts: CollectionDiff<SiteSpec["blog"]["posts"][number]>;
    /** Paths relative to `blog.settings`. */
    settings: ValueChange[];
  };
  /** Paths relative to `navigation`, e.g. `["header", 0, "label"]`. */
  navigation: ValueChange[];
  forms: CollectionDiff<SiteSpec["forms"][number]>;
  /** Matched by `from` (unique): the `id` of an entry is its `from` path. */
  redirects: CollectionDiff<SiteSpec["redirects"][number]>;
}

/**
 * The `meta` fields the repository rewrites on every write (see
 * `stampRevision` in `src/crm/sites.ts`). They differ between any two saved
 * versions and are not content, so the diff ignores them.
 */
export const REVISION_META_KEYS = [
  "version",
  "updatedAt",
  "updatedBy",
] as const;

// ---------------------------------------------------------------------------
// Plain-JSON helpers
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;

function isObj(value: unknown): value is Obj {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * A stable text form of a JSON value: keys sorted, `undefined` keys dropped.
 * Two values are equal exactly when their texts are, whatever the key order
 * (Postgres `jsonb` does not keep the order a spec was written in).
 */
function canon(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canon).join(",")}]`;
  if (isObj(value)) {
    const parts = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canon(value[key])}`);
    return `{${parts.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** A detached copy, so the result never aliases an input. */
function copy(value: unknown): JsonValue {
  // The spec is plain JSON, so a structured clone is a faithful copy.
  return structuredClone(value) as JsonValue;
}

/** A copy of `value` without the listed keys. */
function omit(value: Obj, keys: readonly string[]): Obj {
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !keys.includes(key)),
  );
}

// ---------------------------------------------------------------------------
// Values: objects by key, lists by content
// ---------------------------------------------------------------------------

/**
 * Differences between two values. Objects are compared key by key (keys in
 * alphabetical order, so the result does not depend on how the JSON was
 * written). Lists are aligned by content: see `diffLists`.
 */
function diffValues(
  before: unknown,
  after: unknown,
  path: ValuePath,
  out: ValueChange[],
): void {
  if (isObj(before) && isObj(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
    for (const key of keys.sort()) {
      const b = before[key];
      const a = after[key];
      if (b === undefined && a === undefined) continue;
      if (b === undefined) {
        out.push({ kind: "added", path: [...path, key], after: copy(a) });
      } else if (a === undefined) {
        out.push({ kind: "removed", path: [...path, key], before: copy(b) });
      } else {
        diffValues(b, a, [...path, key], out);
      }
    }
  } else if (Array.isArray(before) && Array.isArray(after)) {
    diffLists(before, after, path, out);
  } else if (canon(before) !== canon(after)) {
    out.push({
      kind: "changed",
      path,
      before: copy(before),
      after: copy(after),
    });
  }
}

/**
 * Pairs of positions `[i, j]` such that `before[i]` equals `after[j]`, in
 * increasing order, as many as possible (longest common subsequence). Equal
 * items at the start and end are taken first, which is fast for the usual
 * case of a small edit.
 */
function commonItems(before: string[], after: string[]): [number, number][] {
  let start = 0;
  while (
    start < before.length &&
    start < after.length &&
    before[start] === after[start]
  ) {
    start++;
  }
  let endB = before.length;
  let endA = after.length;
  while (endB > start && endA > start && before[endB - 1] === after[endA - 1]) {
    endB--;
    endA--;
  }

  const pairs: [number, number][] = [];
  for (let i = 0; i < start; i++) pairs.push([i, i]);

  // Table of common-suffix lengths for the middle part.
  const n = endB - start;
  const m = endA - start;
  const lengths = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0),
  );
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lengths[i]![j] =
        before[start + i] === after[start + j]
          ? lengths[i + 1]![j + 1]! + 1
          : Math.max(lengths[i + 1]![j]!, lengths[i]![j + 1]!);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (before[start + i] === after[start + j]) {
      pairs.push([start + i, start + j]);
      i++;
      j++;
    } else if (lengths[i + 1]![j]! >= lengths[i]![j + 1]!) {
      i++;
    } else {
      j++;
    }
  }

  for (let k = 0; k < before.length - endB; k++) {
    pairs.push([endB + k, endA + k]);
  }
  return pairs;
}

/**
 * Lists inside a block (list items in section content, navigation links, form
 * fields, tags, spacing steps...) have no id, so they are NOT matched by
 * position (inserting one item at the top would change every item). They are
 * aligned by content instead:
 *
 * 1. Items that are equal on both sides stay put (longest common subsequence).
 * 2. In each stretch between two equal items, the leftovers are paired by
 *    position and compared field by field (an edited item shows as `changed`
 *    paths inside it); extra leftovers on the newer side are `added`, on the
 *    older side `removed`.
 *
 * So an edited item is a precise change, an inserted or deleted item is one
 * `added` or `removed`, and reordering a list shows as items removed and added
 * again (list items have no identity to prove they are the same item).
 */
function diffLists(
  before: unknown[],
  after: unknown[],
  path: ValuePath,
  out: ValueChange[],
): void {
  const anchors = commonItems(before.map(canon), after.map(canon));
  anchors.push([before.length, after.length]);

  let nextB = 0;
  let nextA = 0;
  for (const [anchorB, anchorA] of anchors) {
    const oldGap = anchorB - nextB;
    const newGap = anchorA - nextA;
    const paired = Math.min(oldGap, newGap);
    for (let k = 0; k < paired; k++) {
      diffValues(
        before[nextB + k],
        after[nextA + k],
        [...path, nextA + k],
        out,
      );
    }
    for (let k = paired; k < newGap; k++) {
      out.push({
        kind: "added",
        path: [...path, nextA + k],
        after: copy(after[nextA + k]),
      });
    }
    for (let k = paired; k < oldGap; k++) {
      out.push({
        kind: "removed",
        path: [...path, nextB + k],
        before: copy(before[nextB + k]),
      });
    }
    nextB = anchorB + 1;
    nextA = anchorA + 1;
  }
}

function valueChanges(before: unknown, after: unknown): ValueChange[] {
  const out: ValueChange[] = [];
  diffValues(before, after, [], out);
  return out;
}

// ---------------------------------------------------------------------------
// Moves
// ---------------------------------------------------------------------------

/**
 * Indexes (into `positions`) of one longest strictly increasing run. Items of
 * a list that are not in it are the ones that moved: shifting one item far
 * away is one move, not a move for every item it passed.
 */
function longestIncreasingRun(positions: readonly number[]): Set<number> {
  const tails: number[] = []; // index of the smallest tail for each run length
  const previous: number[] = new Array<number>(positions.length).fill(-1);
  positions.forEach((position, index) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (positions[tails[mid]!]! < position) low = mid + 1;
      else high = mid;
    }
    if (low > 0) previous[index] = tails[low - 1]!;
    tails[low] = index;
  });
  const keep = new Set<number>();
  let at = tails.length > 0 ? tails[tails.length - 1]! : -1;
  while (at !== -1) {
    keep.add(at);
    at = previous[at]!;
  }
  return keep;
}

/**
 * Of the ids present in both orders, those that are not part of the longest
 * run that kept its relative order. `oldOrder` and `newOrder` hold the same
 * ids.
 */
function reordered(oldOrder: string[], newOrder: string[]): Set<string> {
  const newPosition = new Map(newOrder.map((id, i) => [id, i]));
  const keep = longestIncreasingRun(oldOrder.map((id) => newPosition.get(id)!));
  return new Set(oldOrder.filter((_, i) => !keep.has(i)));
}

// ---------------------------------------------------------------------------
// Lists of things with ids
// ---------------------------------------------------------------------------

function diffCollection<T, V>(
  before: readonly T[],
  after: readonly T[],
  keyOf: (item: T) => string,
  view: (item: T) => V,
): CollectionDiff<V> {
  const beforeAt = new Map(before.map((item, i) => [keyOf(item), i]));
  const afterAt = new Map(after.map((item, i) => [keyOf(item), i]));

  const diff: CollectionDiff<V> = {
    added: [],
    removed: [],
    moved: [],
    changed: [],
  };

  before.forEach((item, index) => {
    const id = keyOf(item);
    if (!afterAt.has(id)) {
      diff.removed.push({ id, index, value: copy(view(item)) as V });
    }
  });

  const common = before.map(keyOf).filter((id) => afterAt.has(id));
  const movedIds = reordered(
    common,
    after.map(keyOf).filter((id) => beforeAt.has(id)),
  );

  after.forEach((item, index) => {
    const id = keyOf(item);
    const was = beforeAt.get(id);
    if (was === undefined) {
      diff.added.push({ id, index, value: copy(view(item)) as V });
      return;
    }
    if (movedIds.has(id)) diff.moved.push({ id, from: was, to: index });
    const changes = valueChanges(view(before[was]!), view(item));
    if (changes.length > 0) diff.changed.push({ id, changes });
  });

  return diff;
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

interface Placed {
  section: Section;
  pageId: string;
  index: number;
  /** Position of the page, for ordering. */
  pageIndex: number;
}

/** Every section of the site in reading order. */
function place(spec: SiteSpec): Placed[] {
  return spec.pages.flatMap((page, pageIndex) =>
    page.sections.map((section, index) => ({
      section,
      pageId: page.id,
      index,
      pageIndex,
    })),
  );
}

const location = (placed: Placed): SectionLocation => ({
  pageId: placed.pageId,
  index: placed.index,
});

function diffSections(before: SiteSpec, after: SiteSpec): SectionsDiff {
  const was = place(before);
  const now = place(after);
  const wasById = new Map(was.map((p) => [p.section.id, p]));
  const nowById = new Map(now.map((p) => [p.section.id, p]));

  const diff: SectionsDiff = { added: [], removed: [], moved: [], changed: [] };

  for (const p of was) {
    if (nowById.has(p.section.id)) continue;
    diff.removed.push({
      id: p.section.id,
      type: p.section.type,
      ...location(p),
      section: copy(p.section) as Section,
    });
  }

  // Moves between pages, and moves inside a page. Inside a page only the
  // sections that stayed on that page are compared, so adding, removing or
  // moving a section away never makes the others look moved.
  const moved = new Set<string>();
  for (const p of now) {
    const old = wasById.get(p.section.id);
    if (old && old.pageId !== p.pageId) moved.add(p.section.id);
  }
  for (const page of after.pages) {
    const oldOrder = was
      .filter(
        (p) =>
          p.pageId === page.id && nowById.get(p.section.id)?.pageId === page.id,
      )
      .map((p) => p.section.id);
    const newOrder = now
      .filter(
        (p) =>
          p.pageId === page.id && wasById.get(p.section.id)?.pageId === page.id,
      )
      .map((p) => p.section.id);
    reordered(oldOrder, newOrder).forEach((id) => moved.add(id));
  }

  for (const p of now) {
    const id = p.section.id;
    const old = wasById.get(id);
    if (!old) {
      diff.added.push({
        id,
        type: p.section.type,
        ...location(p),
        section: copy(p.section) as Section,
      });
      continue;
    }
    if (moved.has(id)) {
      diff.moved.push({
        id,
        type: p.section.type,
        from: location(old),
        to: location(p),
      });
    }
    const changes = valueChanges(old.section, p.section);
    if (changes.length > 0) {
      diff.changed.push({
        id,
        type: p.section.type,
        ...location(p),
        changes,
      });
    }
  }

  return diff;
}

// ---------------------------------------------------------------------------
// The whole spec
// ---------------------------------------------------------------------------

const withoutSections = (page: SiteSpec["pages"][number]): PageDetails =>
  omit(page, ["sections"]) as PageDetails;

/**
 * What changed from `before` to `after`. Both are validated specs (read through
 * the repository), so ids are unique and every list is well formed.
 *
 * Not compared: `schemaVersion` (both sides are migrated to the current one on
 * read) and the revision fields of `meta` (`REVISION_META_KEYS`): they change
 * on every save and say nothing about content, so a version that only
 * differs by them diffs as empty (see `isSpecDiffEmpty`). The author, time and
 * number of a version are in the `SiteVersion` the caller already has.
 */
export function diffSpecs(before: SiteSpec, after: SiteSpec): SpecDiff {
  return {
    meta: valueChanges(
      omit(before.meta, REVISION_META_KEYS),
      omit(after.meta, REVISION_META_KEYS),
    ),
    source: valueChanges(before.source, after.source),
    design: valueChanges(before.design, after.design),
    pages: diffCollection(
      before.pages,
      after.pages,
      (page) => page.id,
      withoutSections,
    ),
    sections: diffSections(before, after),
    mediaLibrary: diffCollection(
      before.mediaLibrary,
      after.mediaLibrary,
      (item) => item.id,
      (item) => item,
    ),
    galleries: diffCollection(
      before.galleries,
      after.galleries,
      (gallery) => gallery.id,
      (gallery) => gallery,
    ),
    blog: {
      posts: diffCollection(
        before.blog.posts,
        after.blog.posts,
        (post) => post.id,
        (post) => post,
      ),
      settings: valueChanges(before.blog.settings, after.blog.settings),
    },
    navigation: valueChanges(before.navigation, after.navigation),
    forms: diffCollection(
      before.forms,
      after.forms,
      (form) => form.id,
      (form) => form,
    ),
    redirects: diffCollection(
      before.redirects,
      after.redirects,
      (redirect) => redirect.from,
      (redirect) => redirect,
    ),
  };
}

const collectionIsEmpty = (
  c: Record<"added" | "removed" | "moved" | "changed", readonly unknown[]>,
): boolean =>
  c.added.length === 0 &&
  c.removed.length === 0 &&
  c.moved.length === 0 &&
  c.changed.length === 0;

/** True when the two specs have the same content (see `diffSpecs`). */
export function isSpecDiffEmpty(diff: SpecDiff): boolean {
  return (
    diff.meta.length === 0 &&
    diff.source.length === 0 &&
    diff.design.length === 0 &&
    collectionIsEmpty(diff.pages) &&
    collectionIsEmpty(diff.sections) &&
    collectionIsEmpty(diff.mediaLibrary) &&
    collectionIsEmpty(diff.galleries) &&
    collectionIsEmpty(diff.blog.posts) &&
    diff.blog.settings.length === 0 &&
    diff.navigation.length === 0 &&
    collectionIsEmpty(diff.forms) &&
    collectionIsEmpty(diff.redirects)
  );
}
