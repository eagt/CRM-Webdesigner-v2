import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AddPagePanel } from "@/editor/AddPagePanel";
import { EditorShell } from "@/editor/EditorShell";
import { addPage, suggestedSlug } from "@/editor/page-transforms";
import { readSectionCss } from "@/renderer/section-css";
import { isAddedPage, siteSpecSchema } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";
import { isChecked } from "../helpers/shadcn";

/** X.13: a page added by hand in the editor, such as a privacy notice. */

const studio = fixtureSpec("valid-studio");
const input = {
  title: "Privacy Notice",
  slug: "privacy-notice",
  text: "We keep your name.\n\nWe do not sell it.",
  footerLink: true,
  navbarLink: false,
};
const added = (over: Partial<typeof input> = {}, spec = studio) =>
  addPage(spec, { ...input, ...over });

describe("suggestedSlug", () => {
  it.each([
    ["Privacy Notice", "privacy-notice"],
    ["  Terms & Conditions ", "terms-conditions"],
    ["Política de Privacidad", "politica-de-privacidad"],
    ["!!!", ""],
  ])("%s -> %s", (title, slug) => {
    expect(suggestedSlug(title)).toBe(slug);
  });
});

describe("addPage", () => {
  it("adds a valid page with the title as heading and the text as typed", () => {
    const result = added();
    if (!result.ok) throw new Error(result.reason);
    expect(siteSpecSchema.safeParse(result.spec).success).toBe(true);
    const page = result.spec.pages.at(-1)!;
    expect(page).toMatchObject({
      id: result.pageId,
      slug: "privacy-notice",
      title: "Privacy Notice",
    });
    expect(isAddedPage(page)).toBe(true);
    expect(page.sections[0]).toMatchObject({
      type: "custom",
      content: {
        blocks: [
          { kind: "heading", heading: "Privacy Notice" },
          { kind: "text", body: "We keep your name.\n\nWe do not sell it." },
        ],
      },
    });
  });

  it("keeps every line on its own line, since a site draws paragraphs", () => {
    const result = added({ text: "1. Your name\n2. Your email\r\n\r\nEnd." });
    if (!result.ok) throw new Error(result.reason);
    expect(result.spec.pages.at(-1)!.sections[0]).toMatchObject({
      content: {
        blocks: [{}, { body: "1. Your name\n\n2. Your email\n\nEnd." }],
      },
    });
  });

  it("gives the page a copy of the home page's footer, with its own id", () => {
    const result = added();
    if (!result.ok) throw new Error(result.reason);
    const home = studio.pages
      .find((page) => page.slug === "")!
      .sections.find((section) => section.type === "footer");
    const footer = result.spec.pages.at(-1)!.sections[1];
    expect(footer?.content).toEqual(home?.content);
    expect(footer?.id).not.toBe(home?.id);
  });

  it("links the page from the footer menu only when asked", () => {
    const yes = added();
    const no = added({ footerLink: false });
    if (!yes.ok || !no.ok) throw new Error("refused");
    expect(yes.spec.navigation.footer.at(-1)).toEqual({
      label: "Privacy Notice",
      target: { kind: "page", pageId: yes.pageId },
    });
    expect(no.spec.navigation).toEqual(studio.navigation);
  });

  it("links the page from the navbar only when asked, after the links there", () => {
    const yes = added({ navbarLink: true, footerLink: false });
    if (!yes.ok) throw new Error(yes.reason);
    expect(yes.spec.navigation).toEqual({
      ...studio.navigation,
      header: [
        ...studio.navigation.header,
        {
          label: "Privacy Notice",
          target: { kind: "page", pageId: yes.pageId },
        },
      ],
    });
  });

  it("leaves the other pages as they were", () => {
    const result = added();
    if (!result.ok) throw new Error(result.reason);
    expect(result.spec.pages.slice(0, -1)).toEqual(studio.pages);
  });

  it.each([
    ["no-title", { title: "  " }],
    ["no-text", { text: " \n " }],
    ["bad-address", { slug: "" }],
    ["bad-address", { slug: "Privacy Notice" }],
  ])("refuses with %s for %j", (reason, over) => {
    expect(added(over)).toEqual({ ok: false, reason });
  });

  it("refuses an address a page already has", () => {
    const first = added();
    if (!first.ok) throw new Error(first.reason);
    expect(added({}, first.spec)).toEqual({ ok: false, reason: "taken" });
  });

  it("refuses an address that a redirect sends elsewhere", () => {
    const spec = siteSpecSchema.parse({
      ...studio,
      redirects: [{ from: "/privacy-notice", to: "/" }],
    });
    expect(added({}, spec)).toEqual({ ok: false, reason: "redirected" });
  });
});

describe("AddPagePanel", () => {
  const panel = () => {
    const onAdd = vi.fn();
    const view = render(<AddPagePanel spec={studio} onAdd={onAdd} />);
    fireEvent.click(screen.getByRole("button", { name: "Add a Page" }));
    return { onAdd, ...view };
  };
  const type = (name: RegExp, value: string) =>
    fireEvent.change(screen.getByRole("textbox", { name }), {
      target: { value },
    });

  it("is closed until Add a Page is pressed", () => {
    render(<AddPagePanel spec={studio} onAdd={() => {}} />);
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("fills the address from the title until the address is edited", () => {
    panel();
    const address = screen.getByRole("textbox", { name: /Address/ });
    type(/Title/, "Privacy Notice");
    expect((address as HTMLInputElement).value).toBe("privacy-notice");
    type(/Address/, "privacy");
    type(/Title/, "Privacy Policy");
    expect((address as HTMLInputElement).value).toBe("privacy");
  });

  it("hands over the new site and closes", () => {
    const { onAdd } = panel();
    type(/Title/, "Terms");
    type(/Text/, "Our terms.");
    fireEvent.click(screen.getByRole("button", { name: "Add Page" }));
    expect(onAdd).toHaveBeenCalledTimes(1);
    const { spec, pageId, title } = onAdd.mock.calls[0]![0];
    expect(title).toBe("Terms");
    expect(spec.pages.at(-1)).toMatchObject({ id: pageId, slug: "terms" });
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("shows the navbar box first and ticked, then the footer box unticked", () => {
    panel();
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes).toEqual([
      screen.getByRole("checkbox", { name: "Link it from the navbar" }),
      screen.getByRole("checkbox", { name: "Link it from the footer menu" }),
    ]);
    expect(boxes.map(isChecked)).toEqual([true, false]);
  });

  it("links the page from the navbar unless that is unticked", () => {
    const { onAdd } = panel();
    type(/Title/, "Terms");
    type(/Text/, "Our terms.");
    fireEvent.click(screen.getByRole("button", { name: "Add Page" }));
    const { spec, pageId } = onAdd.mock.calls[0]![0];
    expect(spec.navigation.header.at(-1)).toEqual({
      label: "Terms",
      target: { kind: "page", pageId },
    });
  });

  it("says what is wrong and keeps what was typed", () => {
    const { onAdd } = panel();
    type(/Title/, "Terms");
    fireEvent.click(screen.getByRole("button", { name: "Add Page" }));
    expect(screen.getByRole("alert").textContent).toBe(
      "Paste or type the page's text.",
    );
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("can be cancelled", () => {
    panel();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("has no axe violations when open", async () => {
    const { container } = panel();
    await expectNoA11yViolations(container);
  });
});

describe("Add a Page in the editor", () => {
  it("adds the page to the page list and opens it", () => {
    render(<EditorShell spec={studio} sectionCss={readSectionCss()} />);
    const pages = screen.getByRole("navigation", { name: /Pages/ });
    fireEvent.click(within(pages).getByRole("button", { name: "Add a Page" }));
    fireEvent.change(within(pages).getByRole("textbox", { name: /Title/ }), {
      target: { value: "Cookie Policy" },
    });
    fireEvent.change(within(pages).getByRole("textbox", { name: /Text/ }), {
      target: { value: "We use none." },
    });
    fireEvent.click(within(pages).getByRole("button", { name: "Add Page" }));
    expect(
      within(pages)
        .getByRole("button", { name: /Cookie Policy.*cookie-policy/ })
        .getAttribute("aria-current"),
    ).toBe("page");
  });
});
