import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FULL_RIGHTS, type EditorRights } from "@/crm/save-permission";
import { EditorShell } from "@/editor/EditorShell";
import { UI } from "@/editor/strings";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";

// P8.2b: the items of the selected gallery section's gallery, edited in the
// editor: caption, move, remove, add from the library. Site-wide content:
// closed without site-wide rights; Remove only with `delete`.

const sectionCss = readSectionCss();
const shell = (rights: EditorRights = FULL_RIGHTS) =>
  render(
    <EditorShell
      spec={fixtureSpec("valid-studio")}
      sectionCss={sectionCss}
      rights={rights}
    />,
  );
const shown = () => {
  const frame = screen.getByTitle(/^Preview of the/) as HTMLIFrameElement;
  return (
    new DOMParser().parseFromString(
      frame.getAttribute("srcdoc") ?? "",
      "text/html",
    ).body.textContent ?? ""
  );
};
const status = () => screen.getByRole("status").textContent ?? "";

/** Open the Contact page and select its gallery section. */
function selectGallery() {
  fireEvent.click(
    within(screen.getByRole("navigation", { name: "Pages" })).getByRole(
      "button",
      { name: /^Contact/ },
    ),
  );
  const rows = within(
    screen.getByRole("region", { name: /^Sections on/ }),
  ).getAllByRole("listitem");
  fireEvent.click(
    rows
      .find((row) => /Gallery/.test(row.textContent ?? ""))!
      .querySelector("button")!,
  );
}
const panel = () => screen.getByRole("region", { name: "Gallery Items" });
const items = () => within(panel()).getAllByRole("listitem");

describe("the gallery items panel", () => {
  it("is there only for a gallery section, and lists the gallery's items", async () => {
    const { container } = shell();
    expect(screen.queryByRole("region", { name: "Gallery Items" })).toBeNull();
    selectGallery();
    expect(items()).toHaveLength(4);
    expect(
      within(items()[0]).getByRole("textbox", { name: "Caption of item 1" }),
    ).toHaveProperty("value", "Book cover, 2025");
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("changes a caption into the preview", () => {
    shell();
    selectGallery();
    fireEvent.change(
      within(items()[0]).getByRole("textbox", { name: "Caption of item 1" }),
      { target: { value: "Cover for a novel" } },
    );
    expect(shown()).toContain("Cover for a novel");
  });

  it("moves an item down, says so, and keeps focus on the button", () => {
    shell();
    selectGallery();
    const down = within(items()[0]).getByRole("button", {
      name: /^Move Down: item 1/,
    });
    down.focus();
    fireEvent.click(down);
    expect(status()).toMatch(/moved to position 2 of 4/);
    expect(
      within(items()[1]).getByRole("textbox", { name: "Caption of item 2" }),
    ).toHaveProperty("value", "Book cover, 2025");
    expect(document.activeElement?.textContent).toBe("Move Down");
  });

  it("removes an item with delete rights, and offers no Remove without them", () => {
    shell();
    selectGallery();
    fireEvent.click(
      within(items()[3]).getByRole("button", { name: /^Remove: item 4/ }),
    );
    expect(items()).toHaveLength(3);
    expect(shown()).not.toContain("Coffee box");
  });

  it("offers no Remove without the delete right", () => {
    shell({ ...FULL_RIGHTS, delete: false });
    selectGallery();
    expect(
      within(panel()).queryAllByRole("button", { name: /^Remove/ }),
    ).toEqual([]);
  });

  it("adds an item from the library at the end", () => {
    shell();
    selectGallery();
    fireEvent.click(
      within(panel()).getByRole("button", { name: "Choose Image or Video" }),
    );
    fireEvent.click(
      screen.getByRole("radio", { name: /^Use The six members/ }),
    );
    expect(items()).toHaveLength(5);
    // The picker announces the choice, as for any media slot.
    expect(status()).toMatch(
      /^The six members .* chosen for Add to the gallery/,
    );
  });

  it("is closed, with the reason, to someone without site-wide rights", () => {
    shell({ ...FULL_RIGHTS, siteWide: false });
    selectGallery();
    // Closed like every gated panel: shown, disabled, with the reason in words.
    expect(
      (
        screen
          .getByRole("textbox", { name: "Caption of item 1" })
          .closest("fieldset") as HTMLFieldSetElement
      ).disabled,
    ).toBe(true);
    expect(
      within(panel().closest("fieldset")!).getByText(UI.rights.siteWide),
    ).toBeTruthy();
  });
});
