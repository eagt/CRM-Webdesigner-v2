import { describe, expect, it } from "vitest";
import {
  FULL_RIGHTS,
  canRestore,
  denialsFor,
  editorRights,
  mayEditSection,
  publishDenialsFor,
  type Denial,
  type SaveRights,
} from "@/crm/save-permission";
import type { Capability } from "@/crm/access";
import type { SiteSpec } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";

// P5.5: the table of what a person may change in one save, with no database.
// Each rule has a case that is refused without the right and allowed with it.

const base = fixtureSpec("valid-studio");
const copy = (): SiteSpec => structuredClone(base);
const sec = (spec: SiteSpec, page: number, index: number) =>
  spec.pages[page].sections[index];

const team = (
  capabilities: Capability[] = [],
  sectionLimit: string[] | null = null,
): SaveRights => ({ role: "team", assigned: true, capabilities, sectionLimit });

const denials = (rights: SaveRights, after: SiteSpec): Denial[] =>
  denialsFor(rights, base, after).sort();

describe("who is held to what", () => {
  it("an administrator may change anything, assigned or not", () => {
    const after = copy();
    after.pages.pop();
    after.design.template = "other";
    after.meta.status = "draft";
    expect(
      denials(
        {
          role: "admin",
          assigned: false,
          capabilities: [],
          sectionLimit: null,
        },
        after,
      ),
    ).toEqual([]);
  });

  it("a client may not change anything, and may 'save' no change", () => {
    const client: SaveRights = {
      role: "client",
      assigned: true,
      capabilities: [],
      sectionLimit: null,
    };
    const after = copy();
    (sec(after, 0, 0).content as Record<string, unknown>).heading = "Edited";
    expect(denials(client, after)).toEqual(["client"]);
    expect(denials(client, copy())).toEqual([]);
  });

  it("a team member who is not on the company may change nothing", () => {
    const stranger: SaveRights = {
      role: "team",
      assigned: false,
      capabilities: ["delete", "publish"],
      sectionLimit: null,
    };
    expect(denials(stranger, copy())).toEqual(["unassigned"]);
  });

  it("a revision stamp alone is not a change", () => {
    const after = copy();
    after.meta.version += 1;
    after.meta.updatedAt = "2031-01-01T00:00:00.000Z";
    after.meta.updatedBy = "someone";
    expect(denials(team(), after)).toEqual([]);
  });
});

describe("editing sections", () => {
  const edit = (after: SiteSpec, page = 0, index = 0) => {
    (sec(after, page, index).content as Record<string, unknown>).heading =
      "Edited";
    return after;
  };

  it("a team member with no limit may edit any section's content", () => {
    expect(denials(team(), edit(copy(), 1, 1))).toEqual([]);
  });

  it("a limited team member may edit only the listed sections", () => {
    const after = edit(copy(), 0, 0);
    const listed = sec(base, 0, 0).id;
    expect(denials(team([], [listed]), after)).toEqual([]);
    expect(denials(team([], ["another-section"]), after)).toEqual(["section"]);
    expect(denials(team([], []), after)).toEqual(["section"]);
  });

  it("a section's visibility and layout are its content too", () => {
    const after = copy();
    sec(after, 0, 0).visible = !sec(after, 0, 0).visible;
    expect(denials(team([], ["x"]), after)).toEqual(["section"]);
  });

  it("key order is not a change", () => {
    const after = copy();
    const s = sec(after, 0, 0);
    const reordered = Object.fromEntries(Object.entries(s).reverse());
    after.pages[0].sections[0] = reordered as typeof s;
    expect(denials(team([], ["x"]), after)).toEqual([]);
  });
});

describe("adding and reordering", () => {
  it("adding a section needs add_reorder", () => {
    const after = copy();
    const added = structuredClone(sec(after, 0, 0));
    added.id = "sec_new";
    after.pages[0].sections.push(added);
    expect(denials(team(), after)).toEqual(["add_reorder"]);
    expect(denials(team(["add_reorder"]), after)).toEqual([]);
  });

  it("moving a section within a page, or to another page, needs add_reorder", () => {
    const within = copy();
    within.pages[0].sections.reverse();
    expect(denials(team(), within)).toEqual(["add_reorder"]);
    expect(denials(team(["add_reorder"]), within)).toEqual([]);

    const across = copy();
    const [moved] = across.pages[0].sections.splice(1, 1);
    across.pages[1].sections.push(moved);
    expect(denials(team(), across)).toEqual(["add_reorder"]);
    expect(denials(team(["add_reorder"]), across)).toEqual([]);
  });

  it("reordering pages needs add_reorder", () => {
    const after = copy();
    after.pages.reverse();
    expect(denials(team(), after)).toContain("add_reorder");
    expect(denials(team(["add_reorder"]), after)).not.toContain("add_reorder");
  });

  it("removing a section at the start does not read as a reorder of the rest", () => {
    const after = copy();
    after.pages[0].sections.shift();
    expect(denials(team(["delete"]), after)).toEqual([]);
  });
});

describe("deleting", () => {
  it("removing a section needs delete, and the section if limited", () => {
    const after = copy();
    const gone = after.pages[0].sections.pop()!;
    expect(denials(team(), after)).toEqual(["delete"]);
    expect(denials(team(["delete"]), after)).toEqual([]);
    expect(denials(team(["delete"], ["other"]), after)).toEqual(["section"]);
    expect(denials(team(["delete"], [gone.id]), after)).toEqual([]);
  });

  it("removing a media item, a gallery, a form or a navigation link needs delete", () => {
    const cases: [string, (s: SiteSpec) => void][] = [
      ["media", (s) => void s.mediaLibrary.pop()],
      ["gallery", (s) => void s.galleries.pop()],
      // P8.2b: an item of a gallery is content too.
      ["gallery item", (s) => void s.galleries[0].items.pop()],
      ["form", (s) => void s.forms.pop()],
      ["header link", (s) => void s.navigation.header.pop()],
      ["footer link", (s) => void s.navigation.footer.pop()],
    ];
    for (const [name, remove] of cases) {
      const after = copy();
      remove(after);
      expect(denials(team(), after), name).toContain("delete");
      expect(denials(team(["delete"]), after), name).not.toContain("delete");
    }
  });

  it("adding a gallery item or changing its caption is site-wide content, not a delete (P8.2b)", () => {
    const added = copy();
    added.galleries[0].items.push({ mediaId: "img_work_1" });
    const captioned = copy();
    captioned.galleries[0].items[0].caption = "A new caption";
    for (const after of [added, captioned]) {
      // Site-wide: allowed with no section limit, refused with one.
      expect(denials(team(), after)).toEqual([]);
      expect(denials(team([], ["about"]), after)).toEqual(["site_wide"]);
    }
  });

  it("removing a blog post needs delete; adding, editing or publishing one is site-wide content (P8.5a)", () => {
    const post: SiteSpec["blog"]["posts"][number] = {
      id: "post_hello",
      slug: "hello",
      title: "Hello",
      date: "2026-12-04",
      author: "Studio North",
      tags: [],
      excerpt: "",
      body: "",
      status: "draft",
    };
    const withPost = copy();
    withPost.blog.posts.push(post);
    const rule = (from: SiteSpec, to: SiteSpec, rights: SaveRights) =>
      denialsFor(rights, from, to).sort();

    // Added: site-wide, not a delete.
    expect(rule(base, withPost, team())).toEqual([]);
    expect(rule(base, withPost, team([], ["about"]))).toEqual(["site_wide"]);
    // Edited and published: the same.
    const edited = structuredClone(withPost);
    Object.assign(edited.blog.posts[0], {
      title: "Hello again",
      body: "## Hi",
      status: "published",
    });
    expect(rule(withPost, edited, team())).toEqual([]);
    // Removed: a delete.
    expect(rule(withPost, copy(), team())).toEqual(["delete"]);
    expect(rule(withPost, copy(), team(["delete"]))).toEqual([]);
  });

  describe("blocks of a custom section (P8.3b)", () => {
    const text = (body: string) => ({ kind: "text" as const, body });
    const withCustom = (blocks: unknown[]): SiteSpec => {
      const spec = copy();
      spec.pages[0].sections.push({
        id: "sec_custom",
        type: "custom",
        variant: "default",
        content: { blocks },
        media: [],
        visible: true,
      } as SiteSpec["pages"][number]["sections"][number]);
      return spec;
    };
    const columns = (...cells: string[][]) => ({
      kind: "columns" as const,
      columns: cells.map((bodies) => ({ blocks: bodies.map(text) })),
    });
    const before = withCustom([
      text("A"),
      text("B"),
      columns(["C", "E"], ["D"], ["F"]),
    ]);
    const check = (rights: SaveRights, after: SiteSpec) =>
      denialsFor(rights, before, after).sort();

    it("fewer blocks, at the top, in a column or a whole column, is a delete", () => {
      const cases: [string, unknown[]][] = [
        ["a top-level block", [text("A"), columns(["C", "E"], ["D"], ["F"])]],
        [
          "a block in a column",
          [text("A"), text("B"), columns(["C"], ["D"], ["F"])],
        ],
        ["a column", [text("A"), text("B"), columns(["C", "E"], ["D"])]],
      ];
      for (const [name, blocks] of cases) {
        const after = withCustom(blocks);
        expect(check(team(), after), name).toEqual(["delete"]);
        expect(check(team(["delete"]), after), name).toEqual([]);
      }
    });

    it("adding, editing and moving blocks is section content, not a delete", () => {
      const cases = [
        withCustom([
          text("A"),
          text("B"),
          columns(["C", "E"], ["D"], ["F"]),
          text("New"),
        ]),
        withCustom([
          text("A, edited"),
          text("B"),
          columns(["C", "E"], ["D"], ["F"]),
        ]),
        withCustom([text("B"), text("A"), columns(["D"], ["C", "E"], ["F"])]),
      ];
      for (const after of cases) {
        expect(check(team(), after)).toEqual([]);
        expect(check(team([], ["other"]), after)).toEqual(["section"]);
        expect(check(team([], ["sec_custom"]), after)).toEqual([]);
      }
    });
  });

  it("removing a page needs delete", () => {
    const after = copy();
    after.pages.pop();
    expect(denials(team(), after)).toContain("delete");
    expect(denials(team(["delete"]), after)).not.toContain("delete");
  });
});

describe("design, publishing and the rest", () => {
  it("changing the design needs design_tokens", () => {
    const after = copy();
    after.design.template = "changed";
    expect(denials(team(), after)).toEqual(["design"]);
    expect(denials(team(["design_tokens"]), after)).toEqual([]);
  });

  it("going live is not a save: a status of published is refused to everyone (P11.1)", () => {
    const after = copy();
    after.meta.status = "published";
    expect(denials(team(["publish"]), after)).toEqual(["status"]);
    expect(
      denials(
        {
          role: "admin",
          assigned: false,
          capabilities: [],
          sectionLimit: null,
        },
        after,
      ),
    ).toEqual(["status"]);
  });

  it("asking for a review, or taking a site back to draft, needs no capability", () => {
    const back = copy();
    back.meta.status = "draft";
    expect(denials(team(), back)).toEqual([]);
    const draftBase = copy();
    draftBase.meta.status = "draft";
    const ask = copy();
    expect(denialsFor(team(), draftBase, ask)).toEqual([]);
  });

  it("a stored published status (before P11.1) may leave, to draft or in review, by anyone allowed to save", () => {
    const old = copy();
    old.meta.status = "published";
    const review = copy();
    expect(denialsFor(team(), old, review)).toEqual([]);
    const draft = copy();
    draft.meta.status = "draft";
    expect(denialsFor(team(), old, draft)).toEqual([]);
  });

  it("adding or editing a media item is content: nothing more is needed", () => {
    const after = copy();
    const item = structuredClone(after.mediaLibrary[0]);
    item.id = "media_new";
    after.mediaLibrary.push(item);
    expect(denials(team([], ["x"]), after)).toEqual([]);
    const edited = copy();
    const first = edited.mediaLibrary[0];
    if (first.kind === "image") first.alt = "A better description";
    expect(denials(team([], ["x"]), edited)).toEqual([]);
  });

  it("site-wide content is for a person with no section limit", () => {
    const cases: [string, (s: SiteSpec) => void][] = [
      ["page title", (s) => void (s.pages[0].title = "New title")],
      ["site name", (s) => void (s.meta.name = "New name")],
      [
        "navigation label",
        (s) => void (s.navigation.header[0].label = "New label"),
      ],
      [
        "redirects",
        (s) =>
          void s.redirects.push({ from: "/a", to: "/b", status: 301 } as never),
      ],
    ];
    for (const [name, change] of cases) {
      const after = copy();
      change(after);
      expect(denials(team(), after), name).toEqual([]);
      expect(denials(team([], ["x"]), after), name).toEqual(["site_wide"]);
    }
  });

  it("reports every rule that was broken, not just the first", () => {
    const after = copy();
    after.design.template = "changed";
    after.pages[0].sections.pop();
    expect(denials(team(), after)).toEqual(["delete", "design"]);
  });
});

describe("restoring", () => {
  it("is for an administrator, or a team member on the company with the right", () => {
    expect(
      canRestore({
        role: "admin",
        assigned: false,
        capabilities: [],
        sectionLimit: null,
      }),
    ).toBe(true);
    expect(canRestore(team(["restore"]))).toBe(true);
    expect(canRestore(team())).toBe(false);
    expect(canRestore({ ...team(["restore"]), assigned: false })).toBe(false);
    expect(
      canRestore({
        role: "client",
        assigned: true,
        capabilities: ["restore"],
        sectionLimit: null,
      }),
    ).toBe(false);
  });
});

// P5.7: the editor's flags are derived from the same rights, and must agree
// with what the server would refuse. For every combination of rights, a
// change of each kind is tried against `denialsFor`; the flag the editor uses
// to open or close the matching control must say the same.
describe("the editor's rights agree with the server's", () => {
  const roles: SaveRights["role"][] = ["admin", "team", "client"];
  const capabilitySets: Capability[][] = [
    [],
    ["design_tokens"],
    ["add_reorder"],
    ["delete"],
    ["restore"],
    ["design_tokens", "add_reorder", "delete", "publish", "restore"],
  ];
  const limits: (string[] | null)[] = [null, [], ["sec_home_hero"], ["other"]];
  const combos: SaveRights[] = [];
  for (const role of roles) {
    for (const assigned of [true, false]) {
      for (const capabilities of capabilitySets) {
        for (const sectionLimit of limits) {
          combos.push({ role, assigned, capabilities, sectionLimit });
        }
      }
    }
  }

  const heroId = base.pages[0].sections[0].id;
  const changes: Record<string, (s: SiteSpec) => void> = {
    design: (s) => void (s.design.template = "changed"),
    addReorder: (s) => void s.pages[0].sections.reverse(),
    delete: (s) => void s.navigation.header.pop(),
    siteWide: (s) => void (s.pages[0].title = "A new title"),
    section: (s) => heading(s, 0, 0, "A new heading"),
  };

  function heading(spec: SiteSpec, page: number, index: number, text: string) {
    (
      spec.pages[page].sections[index].content as Record<string, unknown>
    ).heading = text;
  }

  it("matches the server for every kind of change and every combination", () => {
    for (const rights of combos) {
      const ui = editorRights(rights);
      const server = (kind: string) => {
        const after = copy();
        changes[kind](after);
        return denialsFor(rights, base, after).length === 0;
      };
      const label = JSON.stringify(rights);
      // A control that is open must be allowed by the server; a closed one refused.
      expect(server("design"), `design ${label}`).toBe(ui.design);
      expect(server("addReorder"), `addReorder ${label}`).toBe(ui.addReorder);
      // Removing a navigation link is a deletion AND site-wide content.
      expect(server("delete"), `delete ${label}`).toBe(
        ui.delete && ui.siteWide,
      );
      expect(server("siteWide"), `siteWide ${label}`).toBe(ui.siteWide);
      expect(server("section"), `section ${label}`).toBe(
        mayEditSection(ui, heroId),
      );
      expect(canRestore(rights), `restore ${label}`).toBe(ui.restore);
    }
  });

  it("an administrator and an open host are the same: everything", () => {
    expect(
      editorRights({
        role: "admin",
        assigned: false,
        capabilities: [],
        sectionLimit: null,
      }),
    ).toBe(FULL_RIGHTS);
    expect(mayEditSection(FULL_RIGHTS, "anything")).toBe(true);
  });

  it("says why a client or a stranger can only look", () => {
    expect(
      editorRights({
        role: "client",
        assigned: true,
        capabilities: [],
        sectionLimit: null,
      }).readOnly,
    ).toBe("client");
    expect(
      editorRights({
        role: "team",
        assigned: false,
        capabilities: [],
        sectionLimit: null,
      }).readOnly,
    ).toBe("unassigned");
    expect(editorRights(team()).readOnly).toBeNull();
  });
});

describe("the header's style (X.14)", () => {
  it("is design: it needs the design right, and a client cannot save it", () => {
    const before = fixtureSpec("valid-studio");
    const after = {
      ...before,
      design: {
        ...before.design,
        navbar: { backgroundColor: "#102030" },
      },
    };
    const team = {
      role: "team" as const,
      assigned: true,
      sectionLimit: null,
    };
    expect(denialsFor({ ...team, capabilities: [] }, before, after)).toEqual([
      "design",
    ]);
    expect(
      denialsFor({ ...team, capabilities: ["design_tokens"] }, before, after),
    ).toEqual([]);
    expect(
      denialsFor({ ...team, role: "client", capabilities: [] }, before, after),
    ).toEqual(["client"]);
  });
});

// P11.1: who may publish and unpublish. A pointer on the site, not a save, so
// the rule is its own function. The gate runs in `publishSiteFor`.
describe("who may publish and unpublish", () => {
  const admin: SaveRights = {
    role: "admin",
    assigned: false,
    capabilities: [],
    sectionLimit: null,
  };

  it("an administrator always; a team member on the company only with the right", () => {
    expect(publishDenialsFor(admin)).toEqual([]);
    expect(publishDenialsFor(team(["publish"]))).toEqual([]);
    expect(publishDenialsFor(team([]))).toEqual(["publish"]);
    expect(publishDenialsFor(team(["delete", "restore"]))).toEqual(["publish"]);
  });

  it("a section limit does not matter: publishing is the whole site", () => {
    expect(publishDenialsFor(team(["publish"], ["x"]))).toEqual([]);
  });

  it("a team member not on the company, and a client, never", () => {
    expect(
      publishDenialsFor({ ...team(["publish"]), assigned: false }),
    ).toEqual(["unassigned"]);
    expect(
      publishDenialsFor({
        role: "client",
        assigned: true,
        capabilities: ["publish"],
        sectionLimit: null,
      }),
    ).toEqual(["client"]);
  });

  it("shows the Publish buttons only to those who hold the right", () => {
    expect(editorRights(admin).publish).toBe(true);
    expect(editorRights(team(["publish"])).publish).toBe(true);
    expect(editorRights(team([])).publish).toBe(false);
    expect(
      editorRights({ ...team(["publish"]), assigned: false }).publish,
    ).toBe(false);
    expect(
      editorRights({
        role: "client",
        assigned: true,
        capabilities: ["publish"],
        sectionLimit: null,
      }).publish,
    ).toBe(false);
    expect(FULL_RIGHTS.publish).toBe(true);
  });

  it("the editor's flag agrees with the server's rule for every combination", () => {
    for (const role of ["admin", "team", "client"] as const) {
      for (const assigned of [true, false]) {
        for (const capabilities of [[], ["publish"]] as Capability[][]) {
          const rights: SaveRights = {
            role,
            assigned,
            capabilities,
            sectionLimit: null,
          };
          expect(
            publishDenialsFor(rights).length === 0,
            JSON.stringify(rights),
          ).toBe(editorRights(rights).publish);
        }
      }
    }
  });
});
