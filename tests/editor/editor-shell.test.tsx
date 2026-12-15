import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import { PREVIEW_BASE } from "@/editor/preview-document";
import { UI } from "@/editor/strings";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { at, editedSpec, fixtureSpec } from "../renderer/helpers";

// P4.1: the editor shell as a person uses it: the page list, the section list,
// the live preview, focus, announcements and landmarks. Everything is in the
// page (the spec is a prop): no server, no database, no AI.

const sectionCss = readSectionCss();
const studio = fixtureSpec("valid-studio");

const shell = (spec = studio) =>
  render(<EditorShell spec={spec} sectionCss={sectionCss} />);

const text = (element: Element | null) => element?.textContent ?? "";
const current = (element: Element) => element.getAttribute("aria-current");

/** The buttons that select a section (the region also holds Move and Add buttons, P4.2). */
// Not the chevron that folds the panel either: it is named by the heading.
const SELECT_ONLY = { name: /^(?!Move |Add |Sections on )/ };

const frame = () => screen.getByTitle(/^Preview of the/) as HTMLIFrameElement;
const pagesNav = () =>
  screen.getByRole("navigation", { name: UI.pagesHeading });
// The page buttons only, not the chevron that folds the panel.
const pageButtons = () =>
  within(within(pagesNav()).getByRole("list")).getAllByRole("button");

/** Studio with the blog's post list (drawn since P8.4a) first on Contact. */
const withPost = editedSpec("valid-studio", (raw) => {
  (at(raw, "pages", 2).sections as unknown[]).unshift({
    id: "sec_post",
    type: "blogPost",
    variant: "default",
    content: {},
    media: [],
    visible: true,
  });
});

describe("the editor shell: what is on the screen", () => {
  it("names the site and has one h1, with the five areas as h2", () => {
    shell();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: `Editing ${studio.meta.name}`,
      }),
    ).toBeTruthy();
    const h2 = screen
      .getAllByRole("heading", { level: 2 })
      .map((h) => h.textContent);
    expect(h2).toEqual([
      // P3.19: the logo panel, first on the left.
      "Logo",
      "Pages",
      `Sections on ${studio.pages[0].title}`,
      "Preview",
      // The edit panels sit to the right of the preview.
      // P4.3: the copy panel, before anything is selected.
      "Edit text",
      // X.14: the header's own style.
      "Navbar style",
      // P10.2: the template picker, before the design panel.
      "Template",
      // P4.5: the design panel.
      "Design",
      // P4.9: navigation links and search/sharing details.
      "Navigation",
      "Search and sharing",
      // P4.8: the version history panel (says it is unavailable on the fixture).
      "Version history",
    ]);
  });

  it("has the landmarks: main, the pages as navigation, the sections and the preview as regions", () => {
    shell();
    expect(screen.getByRole("main")).toBeTruthy();
    expect(pagesNav()).toBeTruthy();
    expect(
      screen.getByRole("region", {
        name: `Sections on ${studio.pages[0].title}`,
      }),
    ).toBeTruthy();
    expect(screen.getByRole("region", { name: "Preview" })).toBeTruthy();
  });

  it("lists every page, the home page selected first", () => {
    shell();
    const buttons = pageButtons();
    expect(buttons).toHaveLength(studio.pages.length);
    expect(current(buttons[0])).toBe("page");
    expect(text(buttons[0])).toContain(studio.pages[0].title);
    expect(text(buttons[0])).toContain("Home page");
    expect(current(buttons[1])).toBeNull();
    expect(text(buttons[1])).toContain("/services");
    expect(text(buttons[1])).toContain(
      `${studio.pages[1].sections.length} sections`,
    );
  });

  it("lists the sections of the selected page in order, as an ordered list", () => {
    shell();
    const list = screen.getByRole("region", { name: /^Sections on/ });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(studio.pages[0].sections.length);
    expect(text(items[0])).toContain("Top banner");
    expect(text(items[0])).toContain(
      (studio.pages[0].sections[0].content as { heading: string }).heading,
    );
    expect(list.querySelector("ol")).not.toBeNull();
  });

  it("shows the live preview of the selected page in a frame that cannot run scripts or leave", () => {
    shell();
    const f = frame();
    expect(f.getAttribute("title")).toBe(
      `Preview of the ${studio.pages[0].title} page`,
    );
    expect(f.getAttribute("sandbox")).toBe("allow-same-origin");
    const html = f.getAttribute("srcdoc") ?? "";
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain(
      (studio.pages[0].sections[0].content as { heading: string }).heading,
    );
    expect(html).toContain(`href="${PREVIEW_BASE}/services"`);
  });

  it("has the skip link as the first thing to Tab to, pointing at the preview heading", () => {
    shell();
    const skip = screen.getByRole("link", { name: UI.skipToPreview });
    const first = screen
      .getByRole("main")
      .querySelector("a[href], button, [tabindex='0']");
    expect(first).toBe(skip);
    const target = document.getElementById(skip.getAttribute("href")!.slice(1));
    expect(text(target)).toContain("Preview");
    expect(target?.getAttribute("tabindex")).toBe("-1");
  });
});

describe("the editor shell: choosing a page", () => {
  it("shows that page's sections and preview, marks it current and says so", () => {
    shell();
    const services = studio.pages[1];
    const button = within(pagesNav()).getByRole("button", {
      name: new RegExp(services.title),
    });
    fireEvent.click(button);

    expect(current(button)).toBe("page");
    expect(current(pageButtons()[0])).toBeNull();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: `Sections on ${services.title}`,
      }),
    ).toBeTruthy();
    expect(
      within(screen.getByRole("region", { name: /^Sections on/ })).getAllByRole(
        "listitem",
      ),
    ).toHaveLength(services.sections.length);
    expect(frame().getAttribute("title")).toBe(
      `Preview of the ${services.title} page`,
    );
    expect(text(screen.getByRole("status"))).toContain(
      UI.pageSelected(services.title, services.sections.length),
    );
  });

  it("keeps focus on the button the person used", () => {
    shell();
    const button = pageButtons()[2];
    button.focus();
    fireEvent.click(button);
    expect(document.activeElement).toBe(button);
  });

  it("clears the selected section", () => {
    shell();
    const list = screen.getByRole("region", { name: /^Sections on/ });
    fireEvent.click(within(list).getAllByRole("button", SELECT_ONLY)[1]);
    fireEvent.click(pageButtons()[1]);
    const next = screen.getByRole("region", { name: /^Sections on/ });
    for (const button of within(next).getAllByRole("button", SELECT_ONLY)) {
      expect(current(button)).toBeNull();
    }
  });
});

describe("the editor shell: choosing a section", () => {
  it("marks it current, says where it is, and keeps focus on the button", () => {
    shell();
    const list = screen.getByRole("region", { name: /^Sections on/ });
    const buttons = within(list).getAllByRole("button", SELECT_ONLY);
    buttons[1].focus();
    fireEvent.click(buttons[1]);
    expect(current(buttons[1])).toBe("true");
    expect(document.activeElement).toBe(buttons[1]);
    expect(current(buttons[0])).toBeNull();
    expect(text(screen.getByRole("status"))).toContain(
      UI.sectionSelected("About", 2, studio.pages[0].sections.length),
    );
  });

  it("moves the selection to the next section, not adds to it", () => {
    shell();
    const buttons = within(
      screen.getByRole("region", { name: /^Sections on/ }),
    ).getAllByRole("button", SELECT_ONLY);
    fireEvent.click(buttons[0]);
    fireEvent.click(buttons[1]);
    expect(current(buttons[0])).toBeNull();
    expect(current(buttons[1])).toBe("true");
  });
});

describe("the editor shell: sections that are hidden", () => {
  const contact = studio.pages[2];

  it("says so in words, and says it will not be in the preview", () => {
    // Since P8.4a every type has a design, so only a hidden section is not
    // shown; gallery, custom and then the blog post were the undrawn example.
    const contact = withPost.pages[2];
    shell(withPost);
    fireEvent.click(pageButtons()[2]);
    const list = screen.getByRole("region", { name: /^Sections on/ });
    const rows = within(list).getAllByRole("listitem");
    const post = rows[contact.sections.findIndex((s) => s.type === "blogPost")];
    const gallery =
      rows[contact.sections.findIndex((s) => s.type === "gallery")];
    const footer = rows[contact.sections.findIndex((s) => s.type === "footer")];
    for (const row of [post, gallery, footer])
      expect(text(row)).not.toContain(UI.notDrawn);
    expect(text(footer)).toContain(UI.hidden);

    fireEvent.click(within(post).getByRole("button", SELECT_ONLY));
    expect(text(screen.getByRole("status"))).toContain(
      UI.sectionSelected("Blog", 1, contact.sections.length),
    );
  });
});

describe("the editor shell: odd specs", () => {
  it("says so for a page with no sections", () => {
    const spec = editedSpec("valid-studio", (raw) => {
      at(raw, "pages", 1).sections = [];
    });
    shell(spec);
    fireEvent.click(pageButtons()[1]);
    expect(screen.getByText(UI.noSections)).toBeTruthy();
    expect(frame()).toBeTruthy();
  });

  it("repairs a selection when the spec changes under it", () => {
    const { rerender } = shell();
    fireEvent.click(pageButtons()[2]);
    const smaller = fixtureSpec("valid-small");
    rerender(<EditorShell spec={smaller} sectionCss={sectionCss} />);
    expect(pageButtons()).toHaveLength(1);
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: `Sections on ${smaller.pages[0].title}`,
      }),
    ).toBeTruthy();
  });
});

describe("the editor shell: accessibility (axe, WCAG 2.2 AA)", () => {
  // jsdom cannot load the frame, so axe looks at the shell only (iframes:
  // false); the frame's title is checked by axe in the outer page, and the
  // site inside it by the renderer's own page tests and the e2e (with contrast).
  it("has no violations on the first page", async () => {
    const { container } = shell();
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("has no violations with a page and a section selected", async () => {
    const { container } = shell();
    fireEvent.click(pageButtons()[1]);
    fireEvent.click(
      within(screen.getByRole("region", { name: /^Sections on/ })).getAllByRole(
        "button",
      )[0],
    );
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("has no violations on a page with hidden and undrawn sections", async () => {
    const { container } = shell();
    fireEvent.click(pageButtons()[2]);
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("has no violations for a page with no sections", async () => {
    const spec = editedSpec("valid-studio", (raw) => {
      at(raw, "pages", 1).sections = [];
    });
    const { container } = shell(spec);
    fireEvent.click(pageButtons()[1]);
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });
});
