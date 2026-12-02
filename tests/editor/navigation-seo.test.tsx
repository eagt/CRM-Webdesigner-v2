import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import { pageHead } from "@/renderer/head";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";

// P4.9: the navigation and search panels as a person uses them.

const sectionCss = readSectionCss();
const studio = fixtureSpec("valid-studio");
const shell = () =>
  render(<EditorShell spec={studio} sectionCss={sectionCss} />);
const nav = () => screen.getByRole("region", { name: "Navigation" });
const seo = () => screen.getByRole("region", { name: "Search and sharing" });
const status = () => screen.getByRole("status").textContent ?? "";
const srcdoc = () =>
  (screen.getByTitle(/^Preview of the/) as HTMLIFrameElement).getAttribute(
    "srcdoc",
  ) ?? "";
const type = (el: HTMLElement, value: string) =>
  fireEvent.change(el, { target: { value } });

describe("navigation panel", () => {
  it("lists header and footer links with labelled fields and passes axe", async () => {
    const { container } = shell();
    expect(
      within(nav()).getByRole("group", { name: "Header links" }),
    ).toBeTruthy();
    expect(
      within(nav()).getByRole("textbox", { name: "Header link 1 text" }),
    ).toHaveProperty("value", studio.navigation.header[0].label);
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("offers pages of the site (and a web address) as targets, nothing else", () => {
    shell();
    const select = within(nav()).getByRole("combobox", {
      name: "Header link 1 goes to",
    }) as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual([
      ...studio.pages.map((p) => p.title),
      "A web address",
    ]);
  });

  it("changes a link's text and target, announces, and the draft follows", () => {
    shell();
    type(
      within(nav()).getByRole("textbox", { name: "Header link 1 text" }),
      "Welcome",
    );
    expect(srcdoc()).toContain("Welcome");
    const select = within(nav()).getByRole("combobox", {
      name: "Header link 1 goes to",
    });
    type(select, studio.pages[1].id);
    expect(status()).toContain(`now goes to ${studio.pages[1].title}`);
  });

  it("keeps a refused empty text in the field and ties the error to it", () => {
    shell();
    const field = within(nav()).getByRole("textbox", {
      name: "Header link 1 text",
    });
    type(field, "");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    const note = document.getElementById(
      field.getAttribute("aria-describedby") ?? "",
    );
    expect(note?.textContent).toContain("Enter the text of the link");
    type(field, "Back");
    expect(field.getAttribute("aria-invalid")).toBeNull();
  });

  it("adds a page link (text defaults to the page title), then removes it", () => {
    shell();
    const group = within(nav()).getByRole("group", { name: "Footer links" });
    const before = within(group).queryAllByRole("textbox", {
      name: /^Footer link \d+ text$/,
    }).length;
    type(
      within(group).getByRole("combobox", { name: "New footer link goes to" }),
      studio.pages[1].id,
    );
    fireEvent.click(
      within(group).getByRole("button", { name: "Add Link to Footer" }),
    );
    expect(status()).toContain(`${studio.pages[1].title} added to the footer`);
    expect(
      within(group).getAllByRole("textbox", { name: /^Footer link \d+ text$/ }),
    ).toHaveLength(before + 1);
    fireEvent.click(
      within(group).getByRole("button", {
        name: `Remove link ${studio.pages[1].title} from footer`,
      }),
    );
    expect(status()).toContain("removed from the footer");
  });

  it("refuses a bad web address with an alert, and adds a good one", () => {
    shell();
    const group = within(nav()).getByRole("group", { name: "Header links" });
    type(
      within(group).getByRole("combobox", { name: "New header link goes to" }),
      "external",
    );
    type(
      within(group).getByRole("textbox", { name: "New header link text" }),
      "Blog",
    );
    type(
      within(group).getByRole("textbox", {
        name: "New header link web address",
      }),
      "javascript:alert(1)",
    );
    fireEvent.click(
      within(group).getByRole("button", { name: "Add Link to Header" }),
    );
    expect(within(group).getByRole("alert").textContent).toContain("https://");
    type(
      within(group).getByRole("textbox", {
        name: "New header link web address",
      }),
      "https://example.com/blog",
    );
    fireEvent.click(
      within(group).getByRole("button", { name: "Add Link to Header" }),
    );
    expect(within(group).queryByRole("alert")).toBeNull();
    expect(status()).toContain("Blog added to the header");
  });

  it("moves with the keyboard, keeps focus, and ends with aria-disabled (not disabled)", () => {
    shell();
    const first = studio.navigation.header[0].label;
    const up = within(nav()).getByRole("button", {
      name: `Move up link: ${first}`,
    });
    expect(up.getAttribute("aria-disabled")).toBe("true");
    expect((up as HTMLButtonElement).disabled).toBe(false);
    const down = within(nav()).getByRole("button", {
      name: `Move down link: ${first}`,
    });
    down.focus();
    fireEvent.click(down); // Enter on a button is a click
    // Focus follows the link to its new place.
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      `Move down link: ${first}`,
    );
    expect(status()).toContain(`Link ${first} moved to position 2`);
  });
});

describe("search and sharing panel", () => {
  it("shows the site defaults and the page's overrides, labelled, and passes axe", async () => {
    const { container } = shell();
    expect(
      within(seo()).getByRole("textbox", { name: "Title template" }),
    ).toHaveProperty("value", studio.meta.seo.titleTemplate);
    expect(
      within(seo()).getByRole("textbox", { name: "Page title override" }),
    ).toHaveProperty("value", studio.pages[0].seo?.title);
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("the preview and the renderer's head agree with the edited spec", () => {
    shell();
    type(
      within(seo()).getByRole("textbox", { name: "Title template" }),
      "%s ~ Edited",
    );
    type(
      within(seo()).getByRole("textbox", { name: "Page title override" }),
      "Fresh title",
    );
    const edited = {
      ...studio,
      meta: {
        ...studio.meta,
        seo: { ...studio.meta.seo, titleTemplate: "%s ~ Edited" },
      },
    };
    const page = {
      ...studio.pages[0],
      seo: { ...studio.pages[0].seo, title: "Fresh title" },
    };
    const head = pageHead(edited, page);
    expect(head.title).toBe("Fresh title ~ Edited");
    expect(srcdoc()).toContain(`<title>${head.title}</title>`);
    expect(seo().textContent).toContain(`Search title: ${head.title}`);
  });

  it("refuses an empty template in words and keeps the last good value", () => {
    shell();
    const field = within(seo()).getByRole("textbox", {
      name: "Title template",
    });
    type(field, "");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(seo().textContent).toContain("Enter a title template.");
    expect(srcdoc()).toContain(`${studio.pages[0].seo?.title} · Studio North`);
  });

  it("an empty page override falls back to the default and says so", () => {
    shell();
    type(
      within(seo()).getByRole("textbox", { name: "Page description override" }),
      "",
    );
    expect(seo().textContent).toContain("Uses the site default");
  });

  it("warns, as advice, about long text", () => {
    shell();
    type(
      within(seo()).getByRole("textbox", { name: "Description" }),
      "x".repeat(200),
    );
    expect(seo().textContent).toContain("The description is 200 characters");
  });

  it("noindex is a checkbox that announces; removing overrides asks nothing and announces", () => {
    shell();
    const box = within(seo()).getByRole("checkbox", {
      name: "Ask search engines not to list this page",
    });
    fireEvent.click(box);
    expect(status()).toContain("changed");
    expect(srcdoc()).toContain("noindex");
    fireEvent.click(
      within(seo()).getByRole("button", {
        name: "Remove This Page's Search Overrides",
      }),
    );
    expect(status()).toContain("overrides of");
    expect(
      within(seo())
        .getByRole("button", { name: "Remove This Page's Search Overrides" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
  });

  it("is one undo step per edit and the undo brings it back", () => {
    shell();
    type(
      within(nav()).getByRole("textbox", { name: "Header link 1 text" }),
      "Changed",
    );
    fireEvent.click(screen.getByRole("button", { name: "Undo Last Change" }));
    expect(
      within(nav()).getByRole("textbox", { name: "Header link 1 text" }),
    ).toHaveProperty("value", studio.navigation.header[0].label);
  });
});
