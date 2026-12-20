import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { editorRights, type EditorRights } from "@/crm/save-permission";
import { EditorShell } from "@/editor/EditorShell";
import { UI } from "@/editor/strings";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";
import type { SaveHost } from "@/editor/save-types";

// P5.7: what the editor closes for someone who may not use it, said in words,
// with the parts they may use left alone. The same rights are checked by the
// server on every save (`tests/integration/save-permissions.test.ts`), and
// `tests/crm/save-permission.test.ts` proves the two agree.

const studio = fixtureSpec("valid-studio");
const firstSection = studio.pages[0].sections[0].id;
const cssText = readSectionCss();

const team = (
  capabilities: Parameters<typeof editorRights>[0]["capabilities"] = [],
  sectionLimit: string[] | null = null,
) => editorRights({ role: "team", assigned: true, capabilities, sectionLimit });

function shell(rights?: EditorRights, saveHost?: SaveHost) {
  return render(
    <EditorShell
      spec={studio}
      sectionCss={cssText}
      rights={rights}
      saveHost={saveHost}
    />,
  );
}

const sectionsRegion = () =>
  screen.getByRole("region", { name: /^Sections on/ });
const disabledFieldsets = (root: ParentNode = document) =>
  root.querySelectorAll("fieldset[disabled]");

describe("an open editor (an administrator, and the fixed example)", () => {
  it("adds nothing: no closed part, no note", () => {
    shell();
    expect(disabledFieldsets()).toHaveLength(0);
    expect(screen.queryByRole("note")).toBeNull();
    expect(screen.queryByText(UI.rights.design)).toBeNull();
    const moves = within(sectionsRegion()).getAllByRole("button", {
      name: /^Move (up|down):/,
    });
    expect(moves.every((b) => !(b as HTMLButtonElement).disabled)).toBe(true);
  });
});

describe("a team member with nothing extra", () => {
  it("can edit every section, but not reorder, add, change the design, or use what they lack", async () => {
    const { container } = shell(team());
    // Every section may be edited: nothing is closed around the section form.
    const closed = [...disabledFieldsets()].map((f) => f.textContent ?? "");
    expect(closed.some((t) => t.includes(UI.rights.addReorder))).toBe(true);
    expect(closed.some((t) => t.includes(UI.rights.design))).toBe(true);
    expect(closed.some((t) => t.includes(UI.rights.section))).toBe(false);
    expect(closed.some((t) => t.includes(UI.rights.siteWide))).toBe(false);
    // Reordering is closed, choosing a section is not.
    const moves = within(sectionsRegion()).getAllByRole("button", {
      name: /^Move (up|down):/,
    });
    expect(moves.every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    const pick = within(sectionsRegion()).getAllByRole("button", {
      name: /^(?!Move|Add|Sections on)/,
    })[0];
    expect((pick as HTMLButtonElement).disabled).toBe(false);
    const add = within(sectionsRegion()).getByRole("button", {
      name: "Add About",
    });
    // Disabled by the closed fieldset around the library (`:disabled` counts ancestors).
    expect(add.matches(":disabled")).toBe(true);
    // The design panel's fields are disabled and the reason is in words.
    const design = screen.getByRole("region", { name: "Design" });
    expect(design.closest("fieldset")?.disabled).toBe(true);
    expect(screen.getByLabelText("Choose DESIGN.md").matches(":disabled")).toBe(
      true,
    );
    expect(screen.getByText(UI.rights.design)).toBeTruthy();
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("cannot remove a link without the right, and may with it", () => {
    shell(team(["delete"]));
    const remove = screen.getAllByRole("button", {
      name: /^Remove /,
    })[0] as HTMLButtonElement;
    expect(remove.disabled).toBe(false);
  });

  it("is told they may not remove links when they lack the right", () => {
    shell(team());
    const remove = screen.getAllByRole("button", {
      name: /^Remove /,
    })[0] as HTMLButtonElement;
    expect(remove.disabled).toBe(true);
    expect(screen.getByText(UI.rights.removeLinks)).toBeTruthy();
  });
});

describe("a team member limited to one section", () => {
  const limited = () =>
    team(["add_reorder", "design_tokens", "delete"], [firstSection]);

  it("may change the section they were given and is told about the others", () => {
    shell(limited());
    // The selected section starts as the first of the first page: theirs.
    const open = [...disabledFieldsets()].map((f) => f.textContent ?? "");
    expect(open.some((t) => t.includes(UI.rights.section))).toBe(false);
    // Another section closes the form and says so.
    const others = within(sectionsRegion()).getAllByRole("button", {
      name: /^(?!Move|Add|Sections on)/,
    });
    fireEvent.click(others[1]);
    const closed = [...disabledFieldsets()].map((f) => f.textContent ?? "");
    expect(closed.some((t) => t.includes(UI.rights.section))).toBe(true);
    // Said once, not once per closed part.
    expect(screen.getAllByText(UI.rights.section)).toHaveLength(1);
    // Back on theirs, it opens again.
    fireEvent.click(others[0]);
    expect(
      [...disabledFieldsets()].some((f) =>
        (f.textContent ?? "").includes(UI.rights.section),
      ),
    ).toBe(false);
  });

  it("closes the logo, page titles, search and navigation for them, with the reason", () => {
    shell(limited());
    const logo = screen.getByRole("region", { name: "Logo" });
    expect(logo.closest("fieldset")?.disabled).toBe(true);
    const nav = screen.getByRole("region", { name: "Navigation" });
    expect(nav.closest("fieldset")?.disabled).toBe(true);
    const seo = screen.getByRole("region", { name: "Search and sharing" });
    expect(seo.closest("fieldset")?.disabled).toBe(true);
    expect(screen.getAllByText(UI.rights.siteWide)).toHaveLength(3);
  });
});

describe("a client and a team member who is not on the company", () => {
  const client = () =>
    editorRights({
      role: "client",
      assigned: true,
      capabilities: [],
      sectionLimit: null,
    });
  const stranger = () =>
    editorRights({
      role: "team",
      assigned: false,
      capabilities: [],
      sectionLimit: null,
    });

  it("can look, is told why they cannot change anything, and has nothing to save with", async () => {
    const saves: number[] = [];
    const host: SaveHost = {
      siteId: studio.meta.id,
      version: 1,
      drafts: null,
      save: async () => {
        saves.push(1);
        return { ok: true, version: 2 };
      },
    };
    const { container } = shell(client(), host);
    expect(screen.getByRole("note").textContent).toBe(UI.rights.readOnlyClient);
    expect(
      screen.getByRole("complementary", { name: UI.editPanels }).tabIndex,
    ).toBe(0);
    // Everything that changes the site is closed; nothing says "ask an administrator for the right" per panel.
    expect(screen.queryByText(UI.rights.design)).toBeNull();
    expect(
      screen.getByRole("region", { name: "Design" }).closest("fieldset")
        ?.disabled,
    ).toBe(true);
    expect(
      screen.getByRole("region", { name: "Navigation" }).closest("fieldset")
        ?.disabled,
    ).toBe(true);
    expect(
      screen.queryByRole("button", { name: UI.save.saveVersion }),
    ).toBeNull();
    expect(saves).toHaveLength(0);
    // Looking still works: choosing a section, and the preview.
    const pick = within(sectionsRegion()).getAllByRole("button", {
      name: /^(?!Move|Add|Sections on)/,
    })[1];
    fireEvent.click(pick);
    expect(pick.getAttribute("aria-current")).toBe("true");
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("says a stranger is not assigned", () => {
    shell(stranger());
    expect(screen.getByRole("note").textContent).toBe(
      UI.rights.readOnlyUnassigned,
    );
  });
});
