import {
  createEvent,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import { UI } from "@/editor/strings";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { at, editedSpec, fixtureSpec } from "../renderer/helpers";

// P4.2: reorder (buttons, keyboard, drag and drop), add from the library and
// change of layout, as a person uses them. The draft is in memory: the
// preview and the lists change at once and nothing is saved.

const sectionCss = readSectionCss();
const studio = fixtureSpec("valid-studio");
const heading = (index: number) =>
  (studio.pages[0].sections[index].content as { heading: string }).heading;

const shell = (spec = studio) =>
  render(<EditorShell spec={spec} sectionCss={sectionCss} />);

const region = () => screen.getByRole("region", { name: /^Sections on/ });
const rows = () => within(region()).getAllByRole("listitem");
const status = () => screen.getByRole("status").textContent ?? "";
const srcdoc = () =>
  (screen.getByTitle(/^Preview of the/) as HTMLIFrameElement).getAttribute(
    "srcdoc",
  ) ?? "";
const order = () =>
  rows().map((row) => row.querySelector("button")!.textContent ?? "");
const move = (row: number, direction: "up" | "down") =>
  within(rows()[row]).getByRole("button", {
    name: new RegExp(`^Move ${direction}:`),
  });
const select = (row: number) => rows()[row].querySelector("button")!;
const add = (label: string) =>
  within(region()).getByRole("button", { name: UI.addName(label) });

describe("the draft", () => {
  it("says there are no changes, then that they are unsaved and cannot be saved here (a host with no repository)", () => {
    shell();
    expect(screen.getByText(UI.save.status.clean(null))).toBeTruthy();
    fireEvent.click(add("About"));
    expect(screen.getAllByText(UI.save.status.unsavedHere)[0]).toBeTruthy();
  });

  it("is replaced when the host passes another spec", () => {
    const { rerender } = shell();
    const original = order();
    fireEvent.click(move(0, "down"));
    expect(order()).not.toEqual(original);
    rerender(
      <EditorShell
        spec={fixtureSpec("valid-studio")}
        sectionCss={sectionCss}
      />,
    );
    expect(order()).toEqual(original);
  });
});

describe("reorder with the buttons", () => {
  it("has Move up and Move down on every row, named by the section", () => {
    shell();
    for (const row of rows()) {
      const names = within(row)
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label") ?? b.textContent);
      expect(names[1]).toMatch(/^Move up: /);
      expect(names[2]).toMatch(/^Move down: /);
    }
    expect(move(0, "up").getAttribute("aria-label")).toContain(heading(0));
  });

  it("moves a section down: the list, the preview and the announcement change at once", () => {
    shell();
    const before = order();
    fireEvent.click(move(0, "down"));
    expect(order()[1]).toBe(before[0]);
    expect(order()[0]).toBe(before[1]);
    expect(status()).toBe(
      UI.moved("Top banner", 2, studio.pages[0].sections.length),
    );
    const html = srcdoc();
    expect(html.indexOf(heading(1))).toBeLessThan(html.indexOf(heading(0)));
  });

  it("moves a section up", () => {
    shell();
    const before = order();
    fireEvent.click(move(1, "up"));
    expect(order()[0]).toBe(before[1]);
    expect(status()).toContain("moved to position 1 of 6.");
  });

  it("keeps focus on the button that was used, on the moved row", () => {
    shell();
    move(0, "down").focus();
    fireEvent.click(move(0, "down"));
    const used = within(rows()[1]).getByRole("button", {
      name: /^Move down: Top banner/,
    });
    expect(document.activeElement).toBe(used);
    // Again: the same section keeps moving.
    fireEvent.click(used);
    expect(status()).toContain("moved to position 3 of 6.");
    expect(document.activeElement).toBe(
      within(rows()[2]).getByRole("button", { name: /^Move down: Top banner/ }),
    );
  });

  it("keeps the selection on the moved section", () => {
    shell();
    fireEvent.click(select(0));
    fireEvent.click(move(0, "down"));
    expect(select(1).getAttribute("aria-current")).toBe("true");
    expect(select(0).getAttribute("aria-current")).toBeNull();
  });

  it("uses aria-disabled at the ends, so the button keeps focus, and does nothing", () => {
    shell();
    const first = move(0, "up");
    expect(first.getAttribute("aria-disabled")).toBe("true");
    expect(first.hasAttribute("disabled")).toBe(false);
    const before = order();
    first.focus();
    fireEvent.click(first);
    expect(order()).toEqual(before);
    expect(document.activeElement).toBe(first);
    expect(status()).toBe("");
  });

  it("keeps the footer last: nothing moves below it or above it", () => {
    shell();
    const last = rows().length - 1;
    expect(select(last).textContent).toContain("Footer");
    expect(move(last, "down").getAttribute("aria-disabled")).toBe("true");
    expect(move(last, "up").getAttribute("aria-disabled")).toBe("true");
    expect(move(last - 1, "down").getAttribute("aria-disabled")).toBe("true");
  });

  it("moves a hidden section", () => {
    const hidden = editedSpec("valid-studio", (raw) => {
      at(raw, "pages", 0, "sections", 1).visible = false;
    });
    shell(hidden);
    expect(rows()[1].textContent).toContain(UI.hidden);
    fireEvent.click(move(1, "up"));
    expect(rows()[0].textContent).toContain(UI.hidden);
    expect(status()).toBe(UI.moved("About", 1, 6));
  });

  it("reorders only the selected page", () => {
    shell();
    fireEvent.click(move(0, "down"));
    fireEvent.click(
      within(
        within(screen.getByRole("navigation", { name: "Pages" })).getByRole(
          "list",
        ),
      ).getAllByRole("button")[1],
    );
    expect(select(0).textContent).toContain(
      (studio.pages[1].sections[0].content as { heading: string }).heading,
    );
  });

  it("is still there after changing page and back", () => {
    shell();
    const nav = () =>
      within(
        within(screen.getByRole("navigation", { name: "Pages" })).getByRole(
          "list",
        ),
      ).getAllByRole("button");
    fireEvent.click(move(0, "down"));
    const after = order();
    fireEvent.click(nav()[1]);
    fireEvent.click(nav()[0]);
    expect(order()).toEqual(after);
  });
});

describe("reorder by dragging", () => {
  const drag = (from: number, to: number) => {
    const data: Record<string, string> = {};
    const dataTransfer = {
      setData: (type: string, value: string) => (data[type] = value),
      getData: (type: string) => data[type] ?? "",
      effectAllowed: "",
      dropEffect: "",
    };
    fireEvent.dragStart(rows()[from], { dataTransfer });
    fireEvent.dragOver(rows()[to], { dataTransfer });
    fireEvent.drop(rows()[to], { dataTransfer });
    fireEvent.dragEnd(rows()[from], { dataTransfer });
  };

  it("makes every row draggable, and says how in the help text", () => {
    shell();
    for (const row of rows())
      expect(row.getAttribute("draggable")).toBe("true");
    expect(screen.getByText(UI.reorderHelp)).toBeTruthy();
  });

  it("drops a section on another: it takes that place", () => {
    shell();
    const before = order();
    drag(0, 2);
    expect(order().slice(0, 3)).toEqual([before[1], before[2], before[0]]);
    expect(status()).toBe(UI.moved("Top banner", 3, 6));
  });

  it("drops a section upward", () => {
    shell();
    const before = order();
    drag(3, 0);
    expect(order()[0]).toBe(before[3]);
  });

  it("drops onto itself or without a drag: nothing changes", () => {
    shell();
    const before = order();
    drag(1, 1);
    expect(order()).toEqual(before);
    fireEvent.drop(rows()[2]);
    expect(order()).toEqual(before);
  });

  it("says why a footer cannot be dropped on another section", () => {
    shell();
    const last = rows().length - 1;
    const before = order();
    drag(last, 0);
    expect(order()).toEqual(before);
    expect(status()).toBe(UI.notMoved("Footer", UI.refusal.footerLast));
  });

  it("marks the drop target while dragging and clears it after", () => {
    shell();
    const data = {
      setData: () => undefined,
      effectAllowed: "",
      dropEffect: "",
    };
    fireEvent.dragStart(rows()[0], { dataTransfer: data });
    const over = createEvent.dragOver(rows()[1], { dataTransfer: data });
    fireEvent(rows()[1], over);
    expect(over.defaultPrevented).toBe(true);
    const marked = rows()[1].className;
    fireEvent.dragEnd(rows()[0], { dataTransfer: data });
    expect(rows()[1].className).not.toBe(marked);
  });
});

describe("add a section from the library", () => {
  it("offers a button for every type that has a design, and no other", () => {
    shell();
    const names = within(region())
      .getAllByRole("button", { name: /^Add / })
      .map((b) => b.textContent);
    expect(names).toEqual([
      "Add Top Banner",
      "Add About",
      "Add Services",
      "Add Features",
      "Add Testimonials",
      "Add Questions and Answers",
      "Add Pricing",
      "Add Team",
      "Add Gallery",
      "Add Contact",
      "Add Call to Action",
      "Add Custom Section",
      "Add Blog",
      "Add Footer",
    ]);
  });

  it("adds after the selected section, selects it and says so", () => {
    shell();
    fireEvent.click(select(1));
    const count = rows().length;
    fireEvent.click(add("Services"));
    expect(rows()).toHaveLength(count + 1);
    expect(select(2).textContent).toContain("Services");
    expect(select(2).getAttribute("aria-current")).toBe("true");
    expect(status()).toBe(UI.added("Services", 3, count + 1));
    expect(srcdoc()).toContain("Our services");
  });

  it("adds at the end of the others when nothing is selected, before the footer", () => {
    shell();
    fireEvent.click(add("Contact"));
    const last = rows().length - 1;
    expect(select(last).textContent).toContain("Footer");
    expect(select(last - 1).textContent).toContain("Contact");
  });

  it("keeps focus on the Add button that was used", () => {
    shell();
    const button = add("About");
    button.focus();
    fireEvent.click(button);
    expect(document.activeElement).toBe(button);
  });

  it("allows one footer: the button says so, keeps focus and adds nothing", () => {
    shell();
    const footer = add("Footer");
    expect(footer.getAttribute("aria-disabled")).toBe("true");
    expect(footer.hasAttribute("disabled")).toBe(false);
    expect(footer.getAttribute("aria-describedby")).toBeTruthy();
    expect(
      document.getElementById(footer.getAttribute("aria-describedby")!)
        ?.textContent,
    ).toBe(UI.addFooterTaken);
    const count = rows().length;
    footer.focus();
    fireEvent.click(footer);
    expect(rows()).toHaveLength(count);
    expect(document.activeElement).toBe(footer);
  });

  it("offers the footer on a page that has none, and puts it last", () => {
    const noFooter = editedSpec("valid-studio", (raw) => {
      const page = at(raw, "pages", 1) as { sections: { type: string }[] };
      page.sections = page.sections.filter((x) => x.type !== "footer");
    });
    shell(noFooter);
    fireEvent.click(
      within(
        within(screen.getByRole("navigation", { name: "Pages" })).getByRole(
          "list",
        ),
      ).getAllByRole("button")[1],
    );
    const footer = add("Footer");
    expect(footer.getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(footer);
    expect(select(rows().length - 1).textContent).toContain("Footer");
  });

  it("adds to a page with no sections", () => {
    const empty = editedSpec("valid-studio", (raw) => {
      at(raw, "pages", 1).sections = [];
    });
    shell(empty);
    fireEvent.click(
      within(
        within(screen.getByRole("navigation", { name: "Pages" })).getByRole(
          "list",
        ),
      ).getAllByRole("button")[1],
    );
    expect(screen.getByText(UI.noSections)).toBeTruthy();
    fireEvent.click(add("Top banner"));
    expect(rows()).toHaveLength(1);
    expect(status()).toBe(UI.added("Top banner", 1, 1));
  });

  it("gives each new section its own id, so two of a kind both work", () => {
    shell();
    fireEvent.click(add("About"));
    fireEvent.click(add("About"));
    expect(order().filter((name) => name.startsWith("About"))).toHaveLength(3);
  });

  it("can move the section that was just added", () => {
    shell();
    fireEvent.click(add("About"));
    const index = order().findIndex((name) => name.includes("About us"));
    expect(index).toBe(rows().length - 2);
    fireEvent.click(move(index, "up"));
    expect(status()).toBe(UI.moved("About", index, 7));
  });
});

describe("change the layout of a section", () => {
  const picker = () => within(region()).queryByRole("combobox");

  it("asks for a selection when none is made", () => {
    shell();
    expect(picker()).toBeNull();
    expect(screen.getByText(UI.variantNone)).toBeTruthy();
  });

  it("offers the variants of the selected type, with the current one chosen", () => {
    shell();
    fireEvent.click(select(0));
    const box = picker() as HTMLSelectElement;
    expect(box).toBeTruthy();
    expect(screen.getByLabelText("Layout of Top banner")).toBe(box);
    expect(Array.from(box.options).map((o) => o.value)).toEqual([
      "centered",
      "split",
      "background",
    ]);
    expect(box.value).toBe(studio.pages[0].sections[0].variant);
    expect(Array.from(box.options).map((o) => o.text)).toEqual([
      "Centered",
      "Split",
      "Background",
    ]);
  });

  it("changes the variant at once, keeps content and announces it", () => {
    shell();
    fireEvent.click(select(0));
    const box = picker() as HTMLSelectElement;
    const next =
      studio.pages[0].sections[0].variant === "split" ? "background" : "split";
    box.focus();
    fireEvent.change(box, { target: { value: next } });
    expect(box.value).toBe(next);
    expect(document.activeElement).toBe(box);
    expect(status()).toBe(
      UI.variantChanged(
        "Top banner",
        next.charAt(0).toUpperCase() + next.slice(1),
      ),
    );
    expect(srcdoc()).toContain(heading(0));
    expect(select(0).getAttribute("aria-current")).toBe("true");
  });

  it("follows the selection to another type", () => {
    shell();
    fireEvent.click(select(1));
    const box = picker() as HTMLSelectElement;
    expect(screen.getByLabelText("Layout of About")).toBe(box);
    expect(Array.from(box.options).map((o) => o.value)).toEqual([
      "text",
      "image-left",
      "image-right",
    ]);
    expect(Array.from(box.options).map((o) => o.text)).toContain("Image left");
  });

  it("says so for a type with one layout, and the picker is gone", () => {
    const spec = editedSpec("valid-studio", (raw) => {
      const section = at(raw, "pages", 0, "sections", 0);
      section.type = "blogPost";
      section.variant = "default";
      section.content = {};
      section.media = [];
    });
    shell(spec);
    fireEvent.click(select(0));
    expect(picker()).toBeNull();
    expect(screen.getByText(UI.variantOnly("Blog"))).toBeTruthy();
  });
});

describe("the edit controls: accessibility (axe, WCAG 2.2 AA)", () => {
  const check = async (container: Element) =>
    expectNoA11yViolations(container, { page: true, iframes: false });

  it("has no violations at rest", async () => {
    const { container } = shell();
    await check(container);
  });

  it("has no violations with a section selected (the picker)", async () => {
    const { container } = shell();
    fireEvent.click(select(0));
    await check(container);
  });

  it("has no violations after a move, an add and a layout change", async () => {
    const { container } = shell();
    fireEvent.click(move(0, "down"));
    fireEvent.click(add("About"));
    fireEvent.change(picker2()!, { target: { value: "image-left" } });
    await check(container);
  });

  it("has no violations on a page with no sections", async () => {
    const empty = editedSpec("valid-studio", (raw) => {
      at(raw, "pages", 1).sections = [];
    });
    const { container } = shell(empty);
    fireEvent.click(
      within(
        within(screen.getByRole("navigation", { name: "Pages" })).getByRole(
          "list",
        ),
      ).getAllByRole("button")[1],
    );
    await check(container);
  });

  it("has no violations while a row is being dragged", async () => {
    const { container } = shell();
    const data = {
      setData: () => undefined,
      effectAllowed: "",
      dropEffect: "",
    };
    fireEvent.dragStart(rows()[0], { dataTransfer: data });
    fireEvent.dragOver(rows()[2], { dataTransfer: data });
    await check(container);
  });
});

function picker2() {
  return within(region()).queryByRole("combobox");
}
