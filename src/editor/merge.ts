import { REVISION_META_KEYS, siteSpecSchema, type SiteSpec } from "@/spec";
import { SECTION_TYPE_LABEL } from "./strings";

/**
 * A three-way merge of two sets of changes to one site (P4.10).
 *
 * `base` is the version the person started from, `theirs` is the newer version
 * someone else saved, `mine` is the person's draft. The result is `theirs`
 * with the person's changes applied on top, when the two sets of changes do not
 * touch the same thing. When they do, nothing is merged: the result lists every
 * clash in words. A clash is never resolved silently.
 *
 * Rules, in one place:
 * - Values are compared by content. A side that did not change a value defers
 *   to the other side. Two sides that made the same change agree.
 * - Objects are merged key by key. A list of plain values (a navigation area,
 *   a list of buttons) is one value: two different edits to it clash.
 * - Lists of things with an id (pages, sections, media, galleries, posts,
 *   forms, redirects) are merged item by item: an item added by one side stays,
 *   an item removed by one side and not touched by the other goes, an item
 *   removed by one side and changed by the other clashes.
 * - Sections are matched by id across the whole site, like `diffSpecs`: a
 *   section moved by one side and edited by the other merges. Moved to two
 *   different pages, or a page removed by one side and changed by the other,
 *   clashes.
 * - The revision fields of `meta` (version, time, author) are `theirs`: the
 *   repository stamps them on every save anyway.
 *
 * Pure: never throws, never mutates its input, and the result is parsed with
 * `siteSpecSchema`.
 */

export interface Clash {
  /** The plain-words sentence the person reads. */
  text: string;
}

export type MergeResult =
  | { ok: true; spec: SiteSpec }
  | { ok: false; reason: "clash"; clashes: Clash[] }
  /** The two sets of changes did not clash but the combination is not a valid site. */
  | { ok: false; reason: "invalid" };

type Json = unknown;
type Obj = Record<string, Json>;

const isObj = (value: Json): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function same(a: Json, b: Json): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) {
    return (
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, i) => same(item, b[i]))
    );
  }
  if (isObj(a)) {
    if (!isObj(b)) return false;
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
      if (!same(a[key], b[key])) return false;
    }
    return true;
  }
  return false;
}

/** Says where in the site a clash is, for example `Hero on “Home”`. */
type Where = string;

class Merge {
  readonly clashes: Clash[] = [];

  clash(where: Where, what: string) {
    this.clashes.push({ text: `${where}: ${what}` });
  }

  /** Three-way merge of one JSON value. Returns `theirs` where it clashes. */
  value(base: Json, theirs: Json, mine: Json, where: Where, field: string) {
    if (same(theirs, mine)) return theirs;
    if (same(base, theirs)) return mine;
    if (same(base, mine)) return theirs;
    if (isObj(theirs) && isObj(mine) && (isObj(base) || base === undefined)) {
      const baseObj: Obj = isObj(base) ? base : {};
      const out: Obj = {};
      const keys = new Set([
        ...Object.keys(theirs),
        ...Object.keys(mine),
        ...Object.keys(baseObj),
      ]);
      for (const key of keys) {
        const next = this.value(
          baseObj[key],
          theirs[key],
          mine[key],
          where,
          key === "content" && field === ""
            ? ""
            : field
              ? `${field} ${humanise(key)}`
              : humanise(key),
        );
        if (next !== undefined) out[key] = next;
      }
      return out;
    }
    const name = field || "details";
    this.clash(
      where,
      theirs === undefined || mine === undefined
        ? `${name} was ${theirs === undefined ? "removed by someone else but changed by you" : "removed by you but changed by someone else"}.`
        : `${name} was changed by you and by someone else.`,
    );
    return theirs;
  }

  /**
   * The order of ids after both sides' changes: the side that reordered gives
   * the skeleton, the other side's additions are put after the item that came
   * before them, and what either side removed is gone.
   */
  order(
    base: readonly string[],
    theirs: readonly string[],
    mine: readonly string[],
    where: Where,
  ): string[] {
    const inBase = new Set(base);
    const inTheirs = new Set(theirs);
    const inMine = new Set(mine);
    const common = base.filter((id) => inTheirs.has(id) && inMine.has(id));
    const sequence = (ids: readonly string[]) =>
      ids.filter((id) => common.includes(id)).join("\u0000");
    const reorderedByTheirs = sequence(theirs) !== sequence(base);
    const reorderedByMine = sequence(mine) !== sequence(base);
    if (
      reorderedByTheirs &&
      reorderedByMine &&
      sequence(theirs) !== sequence(mine)
    ) {
      this.clash(where, "the order was changed by you and by someone else.");
    }
    const [skeleton, other, otherSet] =
      reorderedByMine && !reorderedByTheirs
        ? ([mine, theirs, inTheirs] as const)
        : ([theirs, mine, inMine] as const);
    const result = skeleton.filter(
      (id) => inBase.has(id) === false || otherSet.has(id),
    );
    // Items the other side added: after the item that came before them.
    other.forEach((id, index) => {
      if (inBase.has(id) || result.includes(id)) return;
      const before = other.slice(0, index).reverse();
      const anchor = before.find((candidate) => result.includes(candidate));
      result.splice(
        anchor === undefined ? 0 : result.indexOf(anchor) + 1,
        0,
        id,
      );
    });
    return result;
  }

  /** A list of items with an id, merged item by item and in order. */
  collection<T extends Obj>(
    base: readonly T[],
    theirs: readonly T[],
    mine: readonly T[],
    idOf: (item: T) => string,
    where: (item: T) => Where,
    field: string,
  ): T[] {
    const by = (items: readonly T[]) =>
      new Map(items.map((item) => [idOf(item), item]));
    const b = by(base);
    const t = by(theirs);
    const m = by(mine);
    const ids = this.order(
      base.map(idOf),
      theirs.map(idOf),
      mine.map(idOf),
      field,
    );
    // Every id is looked at, also the ones the order dropped, so a removal
    // against an edit is found.
    const merged = new Map<string, T | undefined>();
    for (const id of new Set([...b.keys(), ...t.keys(), ...m.keys()])) {
      merged.set(id, this.item(b.get(id), t.get(id), m.get(id), where));
    }
    return ids.flatMap((id) => {
      const item = merged.get(id);
      return item === undefined ? [] : [item];
    });
  }

  /** One item of such a list: added, removed or changed on either side. */
  item<T extends Obj>(
    base: T | undefined,
    theirs: T | undefined,
    mine: T | undefined,
    where: (item: T) => Where,
  ): T | undefined {
    const any = (theirs ?? mine ?? base) as T;
    if (theirs === undefined && mine === undefined) return undefined;
    if (base !== undefined && theirs === undefined) {
      // Removed by someone else: fine unless the person changed it.
      if (!same(base, mine)) {
        this.clash(where(any), "removed by someone else but changed by you.");
      }
      return undefined;
    }
    if (base !== undefined && mine === undefined) {
      if (!same(base, theirs)) {
        this.clash(where(any), "removed by you but changed by someone else.");
      }
      return undefined;
    }
    return this.value(base, theirs, mine, where(any), "") as T;
  }
}

const humanise = (key: string) =>
  key.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

/** What the revision fields of `meta` look like in `theirs`, laid over a side. */
function withTheirRevision(side: SiteSpec, theirs: SiteSpec): Obj {
  const meta: Obj = { ...side.meta };
  for (const key of REVISION_META_KEYS) {
    const value = (theirs.meta as Obj)[key];
    if (value === undefined) delete meta[key];
    else meta[key] = value;
  }
  return meta;
}

export function mergeSpecs(
  base: SiteSpec,
  theirs: SiteSpec,
  mine: SiteSpec,
): MergeResult {
  try {
    return merge(base, theirs, mine);
  } catch {
    return { ok: false, reason: "invalid" };
  }
}

type Page = SiteSpec["pages"][number];
type Section = Page["sections"][number];

function merge(base: SiteSpec, theirs: SiteSpec, mine: SiteSpec): MergeResult {
  const m = new Merge();
  const area = (name: string) => () => name;
  const out: Obj = {};

  out.meta = m.value(
    withTheirRevision(base, theirs),
    theirs.meta,
    withTheirRevision(mine, theirs),
    "The site details",
    "",
  );
  for (const key of ["source", "design", "navigation"] as const) {
    const where =
      key === "design"
        ? "The design"
        : key === "navigation"
          ? "The navigation"
          : "Where the site came from";
    out[key] = m.value(base[key], theirs[key], mine[key], where, "");
  }
  out.schemaVersion = theirs.schemaVersion;

  out.mediaLibrary = m.collection(
    base.mediaLibrary,
    theirs.mediaLibrary,
    mine.mediaLibrary,
    (item) => item.id,
    area("A file in the media library"),
    "The media library",
  );
  out.galleries = m.collection(
    base.galleries,
    theirs.galleries,
    mine.galleries,
    (item) => item.id,
    area("A gallery"),
    "Galleries",
  );
  out.forms = m.collection(
    base.forms,
    theirs.forms,
    mine.forms,
    (item) => item.id,
    area("A form"),
    "Forms",
  );
  out.redirects = m.collection(
    base.redirects,
    theirs.redirects,
    mine.redirects,
    (item) => item.from,
    (item) => `The redirect from ${item.from}`,
    "Redirects",
  );
  out.blog = {
    ...(m.value(
      { ...base.blog, posts: [] },
      { ...theirs.blog, posts: [] },
      { ...mine.blog, posts: [] },
      "The blog settings",
      "",
    ) as Obj),
    posts: m.collection(
      base.blog.posts,
      theirs.blog.posts,
      mine.blog.posts,
      (item) => item.id,
      (item) => `The blog post “${item.title}”`,
      "Blog posts",
    ),
  };

  out.pages = mergePages(m, base, theirs, mine);

  if (m.clashes.length > 0) {
    return { ok: false, reason: "clash", clashes: m.clashes };
  }
  const parsed = siteSpecSchema.safeParse(out);
  return parsed.success
    ? { ok: true, spec: parsed.data }
    : { ok: false, reason: "invalid" };
}

/** Where each section is: its page id. */
function placement(spec: SiteSpec): Map<string, string> {
  const at = new Map<string, string>();
  for (const page of spec.pages) {
    for (const section of page.sections) at.set(section.id, page.id);
  }
  return at;
}

function mergePages(
  m: Merge,
  base: SiteSpec,
  theirs: SiteSpec,
  mine: SiteSpec,
): Obj[] {
  const sectionsOf = (spec: SiteSpec) =>
    new Map(
      spec.pages.flatMap((page) =>
        page.sections.map((section) => [section.id, section] as const),
      ),
    );
  const pageTitle = (id: string) =>
    [theirs, mine, base]
      .flatMap((spec) => spec.pages)
      .find((page) => page.id === id)?.title ?? "a page";
  const sectionWhere = (section: Section, pageId: string) =>
    `${SECTION_TYPE_LABEL[section.type]} on “${pageTitle(pageId)}”`;

  const bs = sectionsOf(base);
  const ts = sectionsOf(theirs);
  const ms = sectionsOf(mine);
  const bAt = placement(base);
  const tAt = placement(theirs);
  const mAt = placement(mine);

  // Each section once: its content merged, and the page it ends up on.
  const mergedSection = new Map<string, Section>();
  const finalPage = new Map<string, string>();
  const ids = new Set([...bs.keys(), ...ts.keys(), ...ms.keys()]);
  for (const id of ids) {
    const b = bs.get(id);
    const t = ts.get(id);
    const mi = ms.get(id);
    const any = (t ?? mi ?? b) as Section;
    const pageId = tAt.get(id) ?? mAt.get(id) ?? bAt.get(id) ?? "";
    const section = m.item(
      b as Obj | undefined,
      t as Obj | undefined,
      mi as Obj | undefined,
      () => sectionWhere(any, pageId),
    ) as Section | undefined;
    if (section === undefined) continue;
    mergedSection.set(id, section);
    const movedByTheirs = b !== undefined && tAt.get(id) !== bAt.get(id);
    const movedByMine = b !== undefined && mAt.get(id) !== bAt.get(id);
    if (movedByTheirs && movedByMine && tAt.get(id) !== mAt.get(id)) {
      m.clash(
        sectionWhere(section, tAt.get(id) ?? ""),
        "it was moved to a different page by you and by someone else.",
      );
    }
    finalPage.set(
      id,
      (movedByMine && !movedByTheirs ? mAt.get(id) : tAt.get(id)) ??
        mAt.get(id) ??
        "",
    );
  }

  const pageOf = (spec: SiteSpec) =>
    new Map(spec.pages.map((page) => [page.id, page]));
  const bp = pageOf(base);
  const tp = pageOf(theirs);
  const mp = pageOf(mine);
  const sectionIds = (page: Page | undefined) =>
    page ? page.sections.map((section) => section.id) : [];
  const details = (page: Page | undefined): Obj | undefined => {
    if (!page) return undefined;
    const { sections, ...rest } = page;
    void sections;
    return rest;
  };

  const pageIds = m.order(
    base.pages.map((p) => p.id),
    theirs.pages.map((p) => p.id),
    mine.pages.map((p) => p.id),
    "The page order",
  );
  // Every page is looked at, also the ones the order dropped.
  const built = new Map<string, Obj>();
  const allPageIds = new Set([...bp.keys(), ...tp.keys(), ...mp.keys()]);
  for (const id of allPageIds) {
    const b = bp.get(id);
    const t = tp.get(id);
    const mi = mp.get(id);
    const changedBy = (side: Page) =>
      !same(details(b), details(side)) ||
      !same(sectionIds(b), sectionIds(side));
    const where = () => `The page “${pageTitle(id)}”`;
    if (b && !t && mi) {
      if (changedBy(mi)) {
        m.clash(where(), "removed by someone else but changed by you.");
      }
      continue;
    }
    if (b && t && !mi) {
      if (changedBy(t)) {
        m.clash(where(), "removed by you but changed by someone else.");
      }
      continue;
    }
    if (!t && !mi) continue;
    const merged = m.value(
      details(b),
      details(t),
      details(mi),
      where(),
      "",
    ) as Obj;
    const order = m.order(
      sectionIds(b),
      sectionIds(t),
      sectionIds(mi),
      `The sections on “${pageTitle(id)}”`,
    );
    const sections = order.flatMap((sectionId) => {
      const section = mergedSection.get(sectionId);
      return section && finalPage.get(sectionId) === id ? [section] : [];
    });
    built.set(id, { ...merged, sections });
  }
  const result = pageIds.flatMap((id) => {
    const page = built.get(id);
    return page ? [page] : [];
  });
  // A section that fell out of every page would be lost without a word.
  const placed = result.reduce(
    (count, page) => count + (page.sections as Section[]).length,
    0,
  );
  if (placed !== mergedSection.size && m.clashes.length === 0) {
    throw new Error("a section was left without a page");
  }
  return result;
}
