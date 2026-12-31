import {
  DEFAULT_TEMPLATE,
  readQuestionnaireAnswers,
  findTemplate,
  isAddedPage,
  mainButtonLink,
  sectionRefs,
  sectionSchema,
  siteSpecSchema,
  starterSpec,
  templateForAnswers,
  type Page,
  type QuestionnaireAnswers,
  type Section,
  type SectionType,
  type SiteSpec,
  type SiteTemplate,
} from "@/spec";
import { planContent, SLOTS } from "./content";
import { SCRAPE_SLOTS } from "./scrape-plan";

/**
 * What a whole-site rewrite keeps of the team's work (P4.12). Pure: no API, no
 * database, no clock.
 *
 * A rewrite replaces the pages with new ones (`applyContent`). This module puts
 * three things of the STORED site back, so a rewrite does not erase them:
 *
 * 1. **Media, visibility and choices** of a section the AI wrote: the fresh
 *    section takes the stored section's id, variant, `media`, `visible`,
 *    `anchorId`, every part of its content that is not AI text (a hero's
 *    visual, a service's image, the contact form, a footer's logo) and a hero
 *    button's target. Only the text the AI writes is new (the same rule as
 *    `applySectionContent`, which rewrites one section).
 *    The target of the hero's and the call to action's button is the exception
 *    when the ANSWERS made it (P3.24): it follows the booking or shop link, or
 *    the contact section when there is none. A target the team set by hand is
 *    still kept. See `ButtonTargets`.
 * 2. **Hidden sections**: a hidden section stays hidden (it is `visible` above).
 * 3. **Sections added by hand**: a stored section the AI did not write is kept
 *    whole, on the page it was on (or, when that page is gone, on the page with
 *    the same address, or the first page), after the section that came before it.
 *
 * "By section id or slot": a fresh section is matched to a stored one first by
 * id (`sec_<page>_<type>`, the same for a page that is still there), then, for
 * the four types the AI writes, by type for a section whose page moved (about
 * and services go onto home when their pages are no longer asked for). A
 * stored AI-written section with no counterpart (its slot is not planned any
 * more) is replaced. The kept section keeps its STORED id, so a link or a
 * comment that names it still finds it.
 *
 * A caller may also name whole pages to keep (`keepPageIds`, X.11: legal
 * pages). They are not rewritten, matched or moved; they stay, after the new
 * pages, with the menu links to them. A page added by hand in the editor
 * (`isAddedPage`, X.13) is always kept this way, named or not.
 *
 * What cannot be kept is said, not hidden: a section that links to a page the
 * new site does not have is left out and reported, and the result is always
 * checked with `siteSpecSchema`. If a kept section makes the spec invalid for a
 * reason this module did not foresee, that section alone is left out; if the
 * spec is still invalid, nothing is carried over (the plain rewrite).
 */

// ---------------------------------------------------------------------------
// The layout of the new site, from a fresh spec or from the plan alone
// ---------------------------------------------------------------------------

export interface LayoutSection {
  id: string;
  type: SectionType;
}
export interface LayoutPage {
  id: string;
  slug: string;
  title: string;
  sections: LayoutSection[];
}

const layoutOf = (pages: readonly Page[]): LayoutPage[] =>
  pages.map((page) => ({
    id: page.id,
    slug: page.slug,
    title: page.title,
    sections: page.sections.map((s) => ({ id: s.id, type: s.type })),
  }));

/**
 * The pages and sections a rewrite WOULD make, from the answers and the template
 * alone (no AI call), for the "what will be replaced" list. It is the same
 * layout `applyContent` makes: the starter's pages, the plan's slots in the
 * template's order, and a footer at the end of each page. (A section the AI
 * did not write because the answer lacked it cannot happen: the schema of the
 * answer asks for every planned slot.)
 */
export function rewriteLayout(
  answers: QuestionnaireAnswers,
  template: SiteTemplate = templateForAnswers(answers),
): LayoutPage[] {
  const starter = starterSpec(answers, {
    siteId: "pending",
    now: "2000-01-01T00:00:00.000Z",
    updatedBy: "pending",
    template,
  });
  const plan = planContent(answers, template);
  const planned = new Map(plan.pages.map((page) => [page.pageId, page]));
  return starter.pages.map((page) => ({
    id: page.id,
    slug: page.slug,
    title: page.title,
    sections: [
      ...(planned.get(page.id)?.slots ?? []).map((slot) => ({
        id: sectionIdFor(page.slug, slot),
        type: slot as SectionType,
      })),
      { id: sectionIdFor(page.slug, "footer"), type: "footer" as const },
    ],
  }));
}

/** The id the AI step gives a section: `sec_<page slug, or home>_<type>`. */
export const sectionIdFor = (slug: string, type: string): string =>
  `sec_${slug || "home"}_${type}`;

// ---------------------------------------------------------------------------
// The plan: what goes where (structure only, no text)
// ---------------------------------------------------------------------------

/** Every type the AI writes, on either path (the URL path has more, P8.6b). */
const AI_SLOTS: readonly SectionType[] = [
  ...new Set([...SLOTS, ...SCRAPE_SLOTS]),
];
const AI_TYPES: readonly SectionType[] = [...AI_SLOTS, "footer"];

/** A stored section the AI wrote (its id has the AI's shape and its type is one the AI writes). */
export function isAiWritten(section: Section): boolean {
  return (
    AI_TYPES.includes(section.type) &&
    new RegExp(`^sec_.+_${section.type}$`).test(section.id)
  );
}

export interface Matched {
  stored: Section;
  /** The title of the page it is on now. */
  fromPage: string;
  /** The id of the fresh section it takes the text from. */
  freshId: string;
  pageId: string;
}
export interface HandMade {
  section: Section;
  fromPage: string;
  /** The page of the new site it goes on. */
  pageId: string;
  pageTitle: string;
  /** True when its own page is gone and it goes on another. */
  moved: boolean;
  /** The id of the stored section it follows on the new page, or `null` for the start. */
  after: string | null;
}
export interface CarryPlan {
  matched: Matched[];
  /** AI-written sections with no place in the new site: replaced, and lost if they held work. */
  gone: { section: Section; fromPage: string }[];
  handMade: HandMade[];
  /** Hand-made sections that point at a page the new site does not have. */
  linkLost: { section: Section; fromPage: string }[];
  pagesRemoved: string[];
  pagesAdded: string[];
  /** Titles of pages whose own search settings (title, description, image) carry over. */
  pageSeoKept: string[];
}

/** The order and place of everything. Pure, structure only. */
export function planCarryOver(
  stored: SiteSpec,
  layout: readonly LayoutPage[],
): CarryPlan {
  // A page added by hand is kept whole (X.13): nothing of it is planned.
  const own = stored.pages.filter((page) => !isAddedPage(page));
  const pageIds = new Set([
    ...layout.map((page) => page.id),
    ...stored.pages.filter(isAddedPage).map((page) => page.id),
  ]);
  const freshById = new Map(
    layout.flatMap((page) =>
      page.sections.map((s) => [s.id, { ...s, pageId: page.id }] as const),
    ),
  );
  const taken = new Set<string>();
  const matched: Matched[] = [];
  const unmatched: { section: Section; fromPage: string }[] = [];

  // 1. By id (same id, same type).
  for (const page of own) {
    for (const section of page.sections) {
      if (!isAiWritten(section)) continue;
      const fresh = freshById.get(section.id);
      if (fresh && fresh.type === section.type && !taken.has(fresh.id)) {
        taken.add(fresh.id);
        matched.push({
          stored: section,
          fromPage: page.title,
          freshId: fresh.id,
          pageId: fresh.pageId,
        });
      } else {
        unmatched.push({ section, fromPage: page.title });
      }
    }
  }

  // 2. By slot: a section whose page moved takes the new place of its type.
  const gone: CarryPlan["gone"] = [];
  for (const entry of unmatched) {
    const type = entry.section.type;
    const free = AI_SLOTS.includes(type)
      ? layout
          .flatMap((page) =>
            page.sections.map((s) => ({ ...s, pageId: page.id })),
          )
          .find((s) => s.type === type && !taken.has(s.id))
      : undefined;
    if (free) {
      taken.add(free.id);
      matched.push({
        stored: entry.section,
        fromPage: entry.fromPage,
        freshId: free.id,
        pageId: free.pageId,
      });
    } else {
      gone.push(entry);
    }
  }

  // 3. Hand-made sections, kept whole.
  const handMade: HandMade[] = [];
  const linkLost: CarryPlan["linkLost"] = [];
  for (const page of own) {
    const target =
      layout.find((candidate) => candidate.id === page.id) ??
      layout.find((candidate) => candidate.slug === page.slug) ??
      layout[0];
    if (!target) continue;
    page.sections.forEach((section, index) => {
      if (isAiWritten(section)) return;
      const dangling = sectionRefs(section).some(
        (ref) => ref.kind === "page" && !pageIds.has(ref.id),
      );
      if (dangling) {
        linkLost.push({ section, fromPage: page.title });
        return;
      }
      const after =
        page.sections
          .slice(0, index)
          .reverse()
          .find((previous) => {
            // Present on the target page: matched there, or hand-made kept there.
            const match = matched.find((m) => m.stored.id === previous.id);
            if (match) return match.pageId === target.id;
            return handMade.some(
              (h) => h.section.id === previous.id && h.pageId === target.id,
            );
          })?.id ?? null;
      handMade.push({
        section,
        fromPage: page.title,
        pageId: target.id,
        pageTitle: target.title,
        moved: target.id !== page.id,
        after,
      });
    });
  }

  const storedIds = new Set(stored.pages.map((page) => page.id));
  const layoutIds = new Set(layout.map((page) => page.id));
  return {
    matched,
    gone,
    handMade,
    linkLost,
    pagesRemoved: own
      .filter((page) => !layoutIds.has(page.id))
      .map((page) => page.title),
    pagesAdded: layout
      .filter((page) => !storedIds.has(page.id))
      .map((page) => page.title),
    pageSeoKept: stored.pages
      .filter((page) => page.seo && layoutIds.has(page.id))
      .map((page) => page.title),
  };
}

// ---------------------------------------------------------------------------
// Merging the text of a fresh section into a stored one
// ---------------------------------------------------------------------------

type Content = Record<string, unknown>;

type StoredButton = {
  label: string;
  target: { kind: string; pageId?: string; anchorId?: string; url?: string };
};

/**
 * Which button targets the answers made, and which the team set (P3.24).
 *
 * A stored target is the answers' own when it is where the answers would send
 * it: the contact section (the contact anchor, or a page that holds a contact
 * section), or the link the buttons were last written from (`source.buttonLink`,
 * recorded by every rewrite). Anything else is the team's (another page, another
 * address, a section) and is kept. One case cannot be told apart: a target the
 * team set by hand to the contact section is the same as the generated one, so
 * it follows a new link.
 */
export interface ButtonTargets {
  /** Ids of the stored pages that hold a contact section. */
  contactPageIds: ReadonlySet<string>;
  /** The link the stored buttons were written from, if any. */
  writtenLink: string | undefined;
}

const isGeneratedTarget = (
  target: StoredButton["target"],
  generated: ButtonTargets,
): boolean =>
  (target.kind === "anchor" && target.anchorId === "contact") ||
  (target.kind === "page" &&
    generated.contactPageIds.has(target.pageId ?? "")) ||
  (target.kind === "external" &&
    generated.writtenLink !== undefined &&
    target.url === generated.writtenLink);

/** The stored button, with the new label, when it is the team's own and still works. */
function keptButton(
  storedButton: StoredButton | undefined,
  freshButton: { label: string; target: unknown },
  pageIds: ReadonlySet<string>,
  generated: ButtonTargets,
): unknown {
  const reusable =
    storedButton &&
    (storedButton.target.kind !== "page" ||
      pageIds.has(storedButton.target.pageId ?? "")) &&
    !isGeneratedTarget(storedButton.target, generated);
  return reusable ? { ...storedButton, label: freshButton.label } : freshButton;
}

/**
 * The fresh section's text on the stored section's body. Only the types the AI
 * writes (and the footer) are ever merged. A hero button keeps the stored
 * target (the label is new) when that target still exists.
 */
function mergeSection(
  stored: Section,
  fresh: Section,
  pageIds: ReadonlySet<string>,
  generated: ButtonTargets,
): Section {
  const keep = {
    ...stored,
    id: stored.id,
    variant: stored.variant,
    media: stored.media,
    visible: stored.visible,
    ...(stored.anchorId ? { anchorId: stored.anchorId } : {}),
  };
  const old = stored.content as Content;
  const text = fresh.content as Content;
  switch (stored.type) {
    case "hero": {
      const storedButton = (old.primaryButton ?? undefined) as
        StoredButton | undefined;
      const freshButton = (text.primaryButton ?? undefined) as
        { label: string; target: unknown } | undefined;
      const { primaryButton: _drop, ...rest } = old;
      void _drop;
      return build({
        ...keep,
        content: {
          ...rest,
          heading: text.heading,
          subheading: text.subheading,
          ...(freshButton
            ? {
                primaryButton: keptButton(
                  storedButton,
                  freshButton,
                  pageIds,
                  generated,
                ),
              }
            : {}),
        },
      });
    }
    case "about":
      return build({ ...keep, content: { ...old, ...text } });
    case "services": {
      const oldItems = (old.items ?? []) as Content[];
      const freshItems = (text.items ?? []) as Content[];
      return build({
        ...keep,
        content: {
          ...old,
          heading: text.heading,
          intro: text.intro,
          // The same service in the same place keeps its image and button.
          items: freshItems.map((item, index) => ({
            ...oldItems[index],
            ...item,
          })),
        },
      });
    }
    case "contact": {
      // The details come from the answers: a detail no longer given goes.
      const { email, phone, address, hours, ...rest } = old;
      void email;
      void phone;
      void address;
      void hours;
      return build({ ...keep, content: { ...rest, ...text } });
    }
    case "footer": {
      const { tagline, ...rest } = old;
      void tagline;
      return build({ ...keep, content: { ...rest, ...text } });
    }
    case "faq":
      // The questions are new; an intro the team wrote stays.
      return build({
        ...keep,
        content: { ...old, heading: text.heading, items: text.items },
      });
    case "cta": {
      const storedButton = old.primaryButton as StoredButton | undefined;
      const freshButton = text.primaryButton as {
        label: string;
        target: unknown;
      };
      return build({
        ...keep,
        content: {
          ...old,
          heading: text.heading,
          body: text.body,
          primaryButton: keptButton(
            storedButton,
            freshButton,
            pageIds,
            generated,
          ),
        },
      });
    }
    // P8.6b: the same item in the same place keeps what the team added to it
    // (a photo, an avatar, a picture, a plan's button or highlight).
    case "features":
    case "testimonials":
      return build({
        ...keep,
        content: {
          ...old,
          heading: text.heading,
          items: byPosition(old.items, text.items),
        },
      });
    case "team":
      return build({
        ...keep,
        content: {
          ...old,
          heading: text.heading,
          members: byPosition(old.members, text.members),
        },
      });
    case "pricing":
      return build({
        ...keep,
        content: {
          ...old,
          heading: text.heading,
          plans: byPosition(old.plans, text.plans),
        },
      });
    case "gallery":
      // The pictures are the stored gallery's; only the heading is new.
      return build({ ...keep, content: { ...old, heading: text.heading } });
    case "custom": {
      // A custom section the team built on (a picture, a button, columns) is
      // theirs now: kept whole. Text only: the fresh text.
      const blocks = (old.blocks ?? []) as { kind: string }[];
      const built = blocks.some(
        (block) => block.kind !== "heading" && block.kind !== "text",
      );
      return build({ ...keep, content: built ? old : text });
    }
    default:
      return fresh;
  }
}

/** Fresh items, each over the stored item in the same place. */
function byPosition(old: unknown, fresh: unknown): Content[] {
  const before = (old ?? []) as Content[];
  return ((fresh ?? []) as Content[]).map((item, index) => ({
    ...before[index],
    ...item,
  }));
}

/** Parse, so a merge that does not fit throws and the caller can fall back. */
const build = (value: unknown): Section => sectionSchema.parse(value);

// ---------------------------------------------------------------------------
// The rewrite
// ---------------------------------------------------------------------------

/** True when a hero or call-to-action button of these pages opens `url`. */
function freshHasButtonTo(pages: SiteSpec["pages"], url: string): boolean {
  return pages.some((page) =>
    page.sections.some(
      (section) =>
        (section.type === "hero" || section.type === "cta") &&
        section.content.primaryButton?.target.kind === "external" &&
        section.content.primaryButton.target.url === url,
    ),
  );
}

export interface CarryOverResult {
  /**
   * The stored site with the new pages, navigation and SEO description, and the
   * team's work put back. Always valid (`siteSpecSchema`).
   */
  spec: SiteSpec;
  /** The new pages alone (`spec.pages`). */
  pages: SiteSpec["pages"];
  plan: CarryPlan;
  /** Sections that were meant to be kept and could not be (a link that no longer works, or a merge that did not fit). */
  lost: { section: Section; fromPage: string }[];
}

/**
 * The rewritten site: `stored` with the freshly written pages, navigation and
 * SEO description (`fresh` is the spec `applyContent` made), and the stored
 * pages' team work put back on the new pages. Everything else of `stored`
 * (tokens, template, source, media library, forms, redirects, blog and the
 * rest of `meta`) stays.
 */
export function carryOverTeamWork(
  stored: SiteSpec,
  written: SiteSpec,
  options: { keepPageIds?: readonly string[] } = {},
): CarryOverResult {
  const keep = new Set(options.keepPageIds);
  for (const page of stored.pages) if (isAddedPage(page)) keep.add(page.id);
  const whole = stored.pages.filter((page) => keep.has(page.id));
  // A kept page wins over a new one with its id or address.
  const freshPages = written.pages.filter(
    (page) => !whole.some((k) => k.id === page.id || k.slug === page.slug),
  );
  const freshIds = new Set(freshPages.map((page) => page.id));
  const pageIds = new Set([...freshIds, ...whole.map((page) => page.id)]);
  const linksToKept = (link: SiteSpec["navigation"]["header"][number]) =>
    link.target.kind === "page" &&
    whole.some(
      (page) => link.target.kind === "page" && page.id === link.target.pageId,
    );
  const menu = (area: "header" | "footer") => [
    ...written.navigation[area].filter(
      (link) => link.target.kind !== "page" || freshIds.has(link.target.pageId),
    ),
    ...stored.navigation[area].filter(linksToKept),
  ];
  const fresh: SiteSpec = {
    ...written,
    pages: freshPages,
    navigation: { header: menu("header"), footer: menu("footer") },
  };
  const plan = planCarryOver(
    { ...stored, pages: stored.pages.filter((page) => !keep.has(page.id)) },
    [
      ...layoutOf(fresh.pages),
      // Their ids only, so a link to one is not taken for lost.
      ...layoutOf(whole).map((page) => ({ ...page, sections: [] })),
    ],
  );
  // P3.24: what the buttons of the answers' own making lead to.
  const answers = readQuestionnaireAnswers(written.source);
  const link = answers ? mainButtonLink(answers) : null;
  const generated: ButtonTargets = {
    contactPageIds: new Set(
      stored.pages
        .filter((page) => page.sections.some((s) => s.type === "contact"))
        .map((page) => page.id),
    ),
    writtenLink:
      stored.source.origin === "questionnaire"
        ? stored.source.buttonLink
        : undefined,
  };
  // Recorded only when a fresh button really opens it (no contact section: none does).
  const writtenNow =
    link !== null && freshHasButtonTo(fresh.pages, link) ? link : undefined;
  const sourceNow = (): SiteSpec["source"] => {
    if (stored.source.origin !== "questionnaire") return stored.source;
    const { buttonLink: _old, ...rest } = stored.source;
    void _old;
    return writtenNow ? { ...rest, buttonLink: writtenNow } : rest;
  };
  const rewritten = (pages: SiteSpec["pages"]): SiteSpec => ({
    ...stored,
    source: sourceNow(),
    meta: {
      ...stored.meta,
      seo: {
        ...stored.meta.seo,
        description: fresh.meta.seo.description,
      },
    },
    pages,
    navigation: fresh.navigation,
  });
  const storedPage = new Map(stored.pages.map((page) => [page.id, page]));
  /** Ids (stored) the checks below left out. */
  const rejected = new Set<string>();
  const lost: CarryOverResult["lost"] = [...plan.linkLost];
  // On a kept page, only a section whose link would break is left out.
  const dangles = (section: Section) =>
    sectionRefs(section).some(
      (ref) => ref.kind === "page" && !pageIds.has(ref.id),
    );
  for (const page of whole) {
    for (const section of page.sections.filter(dangles)) {
      lost.push({ section, fromPage: page.title });
    }
  }
  const keptPages = whole.map((page) => ({
    ...page,
    sections: page.sections.filter((section) => !dangles(section)),
  }));

  // A fresh gallery points at the gallery the import fills (P8.6c). Its
  // pictures are not copied again, so with no stored gallery of that id it
  // would be empty: it is left out.
  const storedGalleries = new Set(stored.galleries.map((g) => g.id));
  const kept = (section: Section) =>
    section.type !== "gallery" ||
    storedGalleries.has(section.content.galleryId);

  const assemble = (): SiteSpec["pages"] =>
    fresh.pages.map((page) => {
      const sections: Section[] = page.sections.filter(kept).map((section) => {
        const match = plan.matched.find(
          (m) => m.freshId === section.id && !rejected.has(m.stored.id),
        );
        if (!match) return section;
        try {
          return mergeSection(match.stored, section, pageIds, generated);
        } catch {
          rejected.add(match.stored.id);
          return section;
        }
      });
      for (const hand of plan.handMade) {
        if (hand.pageId !== page.id || rejected.has(hand.section.id)) continue;
        const found = hand.after
          ? sections.findIndex((s) => s.id === hand.after)
          : -2;
        // `after` is a stored id. Not found (its section was left out): the
        // end of the page. Nothing before it: the start. Never after a footer.
        let at = found === -2 ? 0 : found === -1 ? sections.length : found + 1;
        if (at > 0 && sections[at - 1]?.type === "footer") at -= 1;
        sections.splice(at, 0, hand.section);
      }
      const seo = storedPage.get(page.id)?.seo;
      return { ...page, sections, ...(seo ? { seo } : {}) };
    });

  // Check; when a kept section breaks the spec, leave out that section alone.
  const limit = plan.matched.length + plan.handMade.length + 1;
  for (let attempt = 0; attempt < limit; attempt += 1) {
    const pages = [...assemble(), ...keptPages];
    const parsed = siteSpecSchema.safeParse(rewritten(pages));

    if (parsed.success) {
      for (const hand of plan.handMade) {
        if (rejected.has(hand.section.id)) {
          lost.push({ section: hand.section, fromPage: hand.fromPage });
        }
      }
      for (const m of plan.matched) {
        if (
          rejected.has(m.stored.id) &&
          (m.stored.media.length > 0 || !m.stored.visible)
        ) {
          lost.push({ section: m.stored, fromPage: m.fromPage });
        }
      }
      return { spec: parsed.data, pages: parsed.data.pages, plan, lost };
    }
    const ours = new Set([
      ...plan.matched.map((m) => m.stored.id),
      ...plan.handMade.map((h) => h.section.id),
    ]);
    let progressed = false;
    for (const issue of parsed.error.issues) {
      const [root, p, , s] = issue.path;
      if (root !== "pages" || typeof p !== "number" || typeof s !== "number") {
        continue;
      }
      const id = pages[p]?.sections[s]?.id;
      if (id && ours.has(id) && !rejected.has(id)) {
        rejected.add(id);
        progressed = true;
      }
    }
    if (!progressed) break;
  }
  // Nothing sound could be carried over: the plain rewrite.
  return {
    spec: siteSpecSchema.parse(rewritten([...fresh.pages, ...keptPages])),
    pages: [...fresh.pages, ...keptPages],
    plan,
    lost: [
      ...plan.linkLost,
      ...plan.handMade.map((h) => ({
        section: h.section,
        fromPage: h.fromPage,
      })),
    ],
  };
}

// ---------------------------------------------------------------------------
// The list shown before the rewrite
// ---------------------------------------------------------------------------

export interface SectionNote {
  page: string;
  section: SectionType;
}

/**
 * What a rewrite would do to this stored site, as data (the screen turns it
 * into words). JSON-safe: it travels in `SiteView`.
 */
export interface RewriteSummary {
  /** Per stored page: the AI-written sections whose text is replaced. */
  textReplaced: { page: string; sections: SectionType[] }[];
  pagesRemoved: string[];
  pagesAdded: string[];
  /** Kept: a section's pictures. */
  pictures: (SectionNote & { count: number })[];
  /** Kept: a section that stays hidden. */
  hidden: SectionNote[];
  /** Kept: a section added by hand, and where it goes when its page is gone. */
  addedByHand: (SectionNote & { movedTo?: string })[];
  /** Kept: pages' own search settings. */
  pageSeo: string[];
  /** Cannot be kept, and why. */
  notKept: (SectionNote & { why: "no-place" | "link" })[];
}

/** What would happen, from the stored spec and the layout (no AI call). */
export function summarizeRewrite(
  stored: SiteSpec,
  layout: readonly LayoutPage[],
): RewriteSummary {
  const plan = planCarryOver(stored, layout);
  const note = (section: Section, page: string): SectionNote => ({
    page,
    section: section.type,
  });
  const replaced = new Map<string, SectionType[]>();
  for (const m of plan.matched) {
    replaced.set(m.fromPage, [
      ...(replaced.get(m.fromPage) ?? []),
      m.stored.type,
    ]);
  }
  for (const g of plan.gone) {
    replaced.set(g.fromPage, [
      ...(replaced.get(g.fromPage) ?? []),
      g.section.type,
    ]);
  }
  return {
    textReplaced: [...replaced].map(([page, sections]) => ({ page, sections })),
    pagesRemoved: plan.pagesRemoved,
    pagesAdded: plan.pagesAdded,
    pictures: plan.matched
      .filter((m) => m.stored.media.length > 0)
      .map((m) => ({
        ...note(m.stored, m.fromPage),
        count: m.stored.media.length,
      })),
    hidden: plan.matched
      .filter((m) => !m.stored.visible)
      .map((m) => note(m.stored, m.fromPage)),
    addedByHand: plan.handMade.map((h) => ({
      ...note(h.section, h.fromPage),
      ...(h.moved ? { movedTo: h.pageTitle } : {}),
    })),
    pageSeo: plan.pageSeoKept,
    notKept: [
      ...plan.gone
        .filter((g) => g.section.media.length > 0 || !g.section.visible)
        .map((g) => ({
          ...note(g.section, g.fromPage),
          why: "no-place" as const,
        })),
      ...plan.linkLost.map((l) => ({
        ...note(l.section, l.fromPage),
        why: "link" as const,
      })),
    ],
  };
}

/**
 * The summary for a stored site, or `null` when it has no questionnaire answers
 * (a rewrite is refused for such a site anyway).
 */
export function summarizeRewriteOf(stored: SiteSpec): RewriteSummary | null {
  const answers = readQuestionnaireAnswers(stored.source);
  if (!answers) return null;
  const template = findTemplate(stored.design.template) ?? DEFAULT_TEMPLATE;
  return summarizeRewrite(stored, rewriteLayout(answers, template));
}
