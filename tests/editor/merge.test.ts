import { describe, expect, it } from "vitest";
import { mergeSpecs } from "@/editor/merge";
import { siteSpecSchema, type SiteSpec } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";

// P4.10: the three-way merge of two sets of changes to one site.

const base = fixtureSpec("valid-studio");

/** A copy of `spec` changed by `change`, with the next version stamped like the repository does. */
function edit(spec: SiteSpec, change: (copy: SiteSpec) => void): SiteSpec {
  const copy = structuredClone(spec);
  change(copy);
  copy.meta.version += 1;
  copy.meta.updatedAt = "2026-11-27T09:00:00.000Z";
  copy.meta.updatedBy = "user_other";
  return copy;
}

const section = (spec: SiteSpec, id: string) =>
  spec.pages.flatMap((p) => p.sections).find((s) => s.id === id)!;
const heading = (spec: SiteSpec, id: string) =>
  (section(spec, id).content as { heading: string }).heading;
const ids = (spec: SiteSpec, pageId: string) =>
  spec.pages.find((p) => p.id === pageId)!.sections.map((s) => s.id);

function merged(theirs: SiteSpec, mine: SiteSpec): SiteSpec {
  const result = mergeSpecs(base, theirs, mine);
  if (!result.ok) throw new Error(`expected a merge, got ${result.reason}`);
  return result.spec;
}

function clashes(theirs: SiteSpec, mine: SiteSpec): string[] {
  const result = mergeSpecs(base, theirs, mine);
  if (result.ok || result.reason !== "clash") {
    throw new Error("expected a clash");
  }
  return result.clashes.map((c) => c.text);
}

describe("mergeSpecs: edits that do not touch the same thing", () => {
  it("keeps both people's copy changes in different sections", () => {
    const theirs = edit(base, (s) => {
      (section(s, "sec_home_hero").content as { heading: string }).heading =
        "Theirs";
    });
    const mine = edit(base, (s) => {
      (section(s, "sec_home_about").content as { heading: string }).heading =
        "Mine";
    });
    const result = merged(theirs, mine);
    expect(heading(result, "sec_home_hero")).toBe("Theirs");
    expect(heading(result, "sec_home_about")).toBe("Mine");
  });

  it("keeps both changes to different fields of one section", () => {
    const theirs = edit(base, (s) => {
      (section(s, "sec_home_hero").content as { heading: string }).heading =
        "Theirs";
    });
    const mine = edit(base, (s) => {
      (
        section(s, "sec_home_hero").content as { subheading: string }
      ).subheading = "Mine";
    });
    const result = merged(theirs, mine);
    expect(heading(result, "sec_home_hero")).toBe("Theirs");
    expect(
      (section(result, "sec_home_hero").content as { subheading: string })
        .subheading,
    ).toBe("Mine");
  });

  it("takes the newer version's revision fields", () => {
    const theirs = edit(base, (s) => {
      s.meta.name = "Renamed";
    });
    const mine = edit(base, (s) => {
      s.pages[0].title = "Start";
    });
    const result = merged(theirs, mine);
    expect(result.meta.version).toBe(theirs.meta.version);
    expect(result.meta.updatedBy).toBe("user_other");
    expect(result.meta.name).toBe("Renamed");
    expect(result.pages[0].title).toBe("Start");
  });

  it("agrees when both made the same change", () => {
    const change = (s: SiteSpec) => {
      (section(s, "sec_home_hero").content as { heading: string }).heading =
        "Same";
    };
    expect(
      heading(merged(edit(base, change), edit(base, change)), "sec_home_hero"),
    ).toBe("Same");
  });

  it("merges sections added to the same page and keeps their places", () => {
    const theirs = edit(base, (s) => {
      const extra = structuredClone(section(s, "sec_home_about"));
      extra.id = "sec_theirs_new";
      s.pages[0].sections.splice(1, 0, extra);
    });
    const mine = edit(base, (s) => {
      const extra = structuredClone(section(s, "sec_home_about"));
      extra.id = "sec_mine_new";
      s.pages[0].sections.splice(3, 0, extra);
    });
    const result = merged(theirs, mine);
    expect(ids(result, "page_home")).toEqual([
      "sec_home_hero",
      "sec_theirs_new",
      "sec_home_about",
      "sec_home_features",
      "sec_mine_new",
      "sec_home_testimonials",
      "sec_home_cta",
      "sec_home_footer",
    ]);
  });

  it("keeps a reorder by one side next to an edit by the other", () => {
    const theirs = edit(base, (s) => {
      const [first] = s.pages[0].sections.splice(0, 1);
      s.pages[0].sections.splice(1, 0, first);
    });
    const mine = edit(base, (s) => {
      (section(s, "sec_home_features").content as { heading: string }).heading =
        "Mine";
    });
    const result = merged(theirs, mine);
    expect(ids(result, "page_home").slice(0, 2)).toEqual([
      "sec_home_about",
      "sec_home_hero",
    ]);
    expect(heading(result, "sec_home_features")).toBe("Mine");
  });

  it("merges a section moved by one and edited by the other", () => {
    const theirs = edit(base, (s) => {
      const [moved] = s.pages[1].sections.splice(3, 1);
      s.pages[0].sections.splice(5, 0, moved);
    });
    const mine = edit(base, (s) => {
      (section(s, "sec_services_faq").content as { heading: string }).heading =
        "Questions";
    });
    const result = merged(theirs, mine);
    expect(ids(result, "page_home")).toContain("sec_services_faq");
    expect(ids(result, "page_services")).not.toContain("sec_services_faq");
    expect(heading(result, "sec_services_faq")).toBe("Questions");
  });

  it("merges a section moved to another page by me while they edit it", () => {
    const theirs = edit(base, (s) => {
      (section(s, "sec_services_faq").content as { heading: string }).heading =
        "Theirs";
    });
    const mine = edit(base, (s) => {
      const [moved] = s.pages[1].sections.splice(3, 1);
      s.pages[0].sections.splice(5, 0, moved);
    });
    const result = merged(theirs, mine);
    expect(ids(result, "page_home")).toContain("sec_services_faq");
    expect(heading(result, "sec_services_faq")).toBe("Theirs");
  });

  it("merges removing one section while the other edits a different one", () => {
    const theirs = edit(base, (s) => {
      s.pages[1].sections.splice(3, 1);
    });
    const mine = edit(base, (s) => {
      (section(s, "sec_services_list").content as { heading: string }).heading =
        "Mine";
    });
    const result = merged(theirs, mine);
    expect(ids(result, "page_services")).not.toContain("sec_services_faq");
    expect(heading(result, "sec_services_list")).toBe("Mine");
  });

  it("merges page SEO and navigation changes to different places", () => {
    const theirs = edit(base, (s) => {
      s.pages[0].seo = { ...s.pages[0].seo, title: "Their title" };
    });
    const mine = edit(base, (s) => {
      s.pages[0].seo = { ...s.pages[0].seo, description: "My description" };
      s.pages[1].seo = { ...s.pages[1].seo, title: "My services title" };
    });
    const result = merged(theirs, mine);
    expect(result.pages[0].seo?.title).toBe("Their title");
    expect(result.pages[0].seo?.description).toBe("My description");
    expect(result.pages[1].seo?.title).toBe("My services title");
  });

  it("merges changes to different design tokens", () => {
    const theirs = edit(base, (s) => {
      s.design.tokens.colors.primary = "#0a3d91";
    });
    const mine = edit(base, (s) => {
      s.design.tokens.radius = "lg";
    });
    const result = merged(theirs, mine);
    expect(result.design.tokens.colors.primary).toBe("#0a3d91");
    expect(result.design.tokens.radius).toBe("lg");
  });

  it("keeps a media item added by one side and another added by the other", () => {
    const theirs = edit(base, (s) => {
      s.mediaLibrary.push({ ...s.mediaLibrary[0], id: "img_theirs" });
    });
    const mine = edit(base, (s) => {
      s.mediaLibrary.push({ ...s.mediaLibrary[0], id: "img_mine" });
    });
    const result = merged(theirs, mine);
    const mediaIds = result.mediaLibrary.map((m) => m.id);
    expect(mediaIds.slice(0, base.mediaLibrary.length)).toEqual(
      base.mediaLibrary.map((m) => m.id),
    );
    expect(mediaIds.slice(base.mediaLibrary.length).sort()).toEqual([
      "img_mine",
      "img_theirs",
    ]);
  });

  it("returns the newer version when I changed nothing", () => {
    const theirs = edit(base, (s) => {
      s.meta.name = "Renamed";
    });
    expect(merged(theirs, base)).toEqual(theirs);
  });
});

describe("mergeSpecs: clashes", () => {
  it("clashes on the same field changed on both sides, in words", () => {
    const theirs = edit(base, (s) => {
      (section(s, "sec_home_hero").content as { heading: string }).heading =
        "Theirs";
    });
    const mine = edit(base, (s) => {
      (section(s, "sec_home_hero").content as { heading: string }).heading =
        "Mine";
    });
    expect(clashes(theirs, mine)).toEqual([
      "Top banner on “Home”: heading was changed by you and by someone else.",
    ]);
  });

  it("lists every clash, not only the first", () => {
    const theirs = edit(base, (s) => {
      s.design.tokens.colors.primary = "#0a3d91";
      s.meta.name = "Theirs";
    });
    const mine = edit(base, (s) => {
      s.design.tokens.colors.primary = "#0b3b8f";
      s.meta.name = "Mine";
    });
    expect(clashes(theirs, mine)).toHaveLength(2);
  });

  it("clashes when one side removed a section the other edited", () => {
    const theirs = edit(base, (s) => {
      s.pages[1].sections.splice(3, 1);
    });
    const mine = edit(base, (s) => {
      (section(s, "sec_services_faq").content as { heading: string }).heading =
        "Mine";
    });
    expect(clashes(theirs, mine)).toEqual([
      "Questions and answers on “Services”: removed by someone else but changed by you.",
    ]);
    expect(clashes(mine, theirs)).toEqual([
      "Questions and answers on “Services”: removed by you but changed by someone else.",
    ]);
  });

  it("clashes when both moved a section to different pages", () => {
    const toPage = (index: number) =>
      edit(base, (s) => {
        const [moved] = s.pages[1].sections.splice(3, 1);
        s.pages[index].sections.push(moved);
      });
    const result = clashes(toPage(0), toPage(2));
    expect(result[0]).toMatch(/moved to a different page/);
  });

  it("clashes when the page order was changed differently", () => {
    const swap = (a: number, b: number) =>
      edit(base, (s) => {
        [s.pages[a], s.pages[b]] = [s.pages[b], s.pages[a]];
      });
    expect(clashes(swap(0, 1), swap(1, 2))[0]).toMatch(/page order/);
  });

  it("clashes when a page was removed by one and changed by the other", () => {
    const theirs = edit(base, (s) => {
      s.pages.splice(2, 1);
      s.navigation.header = s.navigation.header.filter(
        (l) =>
          !(l.target.kind === "page" && l.target.pageId === "page_contact"),
      );
    });
    const mine = edit(base, (s) => {
      s.pages[2].title = "Get in touch";
    });
    expect(clashes(theirs, mine)).toContain(
      "The page “Get in touch”: removed by someone else but changed by you.",
    );
  });

  it("clashes on a navigation list edited differently on both sides", () => {
    const theirs = edit(base, (s) => {
      s.navigation.header[0].label = "Start";
    });
    const mine = edit(base, (s) => {
      s.navigation.header[1].label = "Work";
    });
    expect(clashes(theirs, mine)[0]).toMatch(
      /^The navigation: header was changed/,
    );
  });
});

describe("mergeSpecs: safety", () => {
  const theirs = edit(base, (s) => {
    (section(s, "sec_home_hero").content as { heading: string }).heading =
      "Theirs";
  });
  const mine = edit(base, (s) => {
    (section(s, "sec_home_about").content as { heading: string }).heading =
      "Mine";
    s.pages[1].sections.splice(3, 1);
  });

  it("never mutates its input", () => {
    const copies = [base, theirs, mine].map((s) => structuredClone(s));
    mergeSpecs(base, theirs, mine);
    expect([base, theirs, mine]).toEqual(copies);
  });

  it("returns a spec that passes siteSpecSchema", () => {
    const result = merged(theirs, mine);
    expect(siteSpecSchema.safeParse(result).success).toBe(true);
  });

  it("refuses, without throwing, when the combination is not a valid site", () => {
    // Theirs links a page that mine removed.
    const removes = edit(base, (s) => {
      s.pages.splice(2, 1);
      s.navigation.header = s.navigation.header.filter(
        (l) =>
          !(l.target.kind === "page" && l.target.pageId === "page_contact"),
      );
    });
    const links = edit(base, (s) => {
      s.navigation.footer.push({
        label: "Contact",
        target: { kind: "page", pageId: "page_contact" },
      } as never);
    });
    const result = mergeSpecs(base, links, removes);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(["clash", "invalid"]).toContain(result.reason);
  });

  it("does not throw on a spec that is not a site", () => {
    const result = mergeSpecs(base, {} as SiteSpec, mine);
    expect(result.ok).toBe(false);
  });
});
