import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FULL_RIGHTS, type EditorRights } from "@/crm/save-permission";
import { EditorShell } from "@/editor/EditorShell";
import { UI } from "@/editor/strings";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { chooseOn, optionTexts } from "../helpers/shadcn";
import { at, editedSpec } from "../renderer/helpers";

// P8.3b: a custom section's blocks, edited in the section's form: add a
// block of a chosen kind, edit it, move it, remove it (a delete: only with
// that right), and the same for the blocks and columns of a columns block.

const sectionCss = readSectionCss();

/** Studio with a custom section of a heading and a text first on Home. */
const spec = editedSpec("valid-studio", (raw) => {
  (at(raw, "pages", 0).sections as unknown[]).splice(1, 0, {
    id: "sec_custom",
    type: "custom",
    variant: "default",
    content: {
      blocks: [
        { kind: "heading", heading: "Our way of working" },
        { kind: "text", body: "Slowly, then all at once." },
      ],
    },
    media: [],
    visible: true,
  });
});

const shell = (rights: EditorRights = FULL_RIGHTS) =>
  render(<EditorShell spec={spec} sectionCss={sectionCss} rights={rights} />);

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

function selectCustom() {
  const rows = within(
    screen.getByRole("region", { name: /^Sections on/ }),
  ).getAllByRole("listitem");
  fireEvent.click(
    rows
      .find((row) => /Custom section/.test(row.textContent ?? ""))!
      .querySelector("button")!,
  );
}
const form = () => screen.getByRole("region", { name: /^Edit Custom section/ });
/** The section's own Blocks group (each column has a Blocks group too). */
const blocksBox = () =>
  within(form()).getAllByRole("group", { name: "Blocks" })[0];
/** The legends of the top-level blocks, in order. */
const blockNames = () =>
  [...blocksBox().querySelectorAll(":scope > fieldset > legend")].map(
    (legend) => legend.textContent,
  );
const block = (name: string) =>
  within(blocksBox()).getByRole("group", { name });

/** Choose the kind (by the text of its option) in the kind Select, then press Add Block. */
async function addBlock(kind: string, where: HTMLElement = blocksBox()) {
  await chooseOn(
    within(where)
      .getAllByRole("combobox", { name: UI.blocks.kindLabel })
      .at(-1)!,
    kind.charAt(0).toUpperCase() + kind.slice(1),
  );
  fireEvent.click(
    within(where).getAllByRole("button", { name: UI.blocks.add }).at(-1)!,
  );
}

describe("editing a custom section's blocks", () => {
  it("lists each block by position and kind, with its own fields", async () => {
    const { container } = shell();
    selectCustom();
    expect(blockNames()).toEqual(["Block 1: Heading", "Block 2: Text"]);
    const heading = within(block("Block 1: Heading")).getByLabelText(
      /^Heading/,
    ) as HTMLInputElement;
    expect(heading.value).toBe("Our way of working");
    // A block's kind is fixed: there is no control to change it.
    expect(
      within(block("Block 1: Heading")).queryByRole("combobox"),
    ).toBeNull();
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("edits a block and the preview follows", () => {
    shell();
    selectCustom();
    fireEvent.change(within(block("Block 2: Text")).getByLabelText(/^Text/), {
      target: { value: "Quickly, and with care." },
    });
    expect(shown()).toContain("Quickly, and with care.");
  });

  it("adds a block of the chosen kind at the end, and puts focus in it", async () => {
    shell();
    selectCustom();
    await addBlock("button");
    expect(blockNames()).toEqual([
      "Block 1: Heading",
      "Block 2: Text",
      "Block 3: Button",
    ]);
    const label = within(block("Block 3: Button")).getByLabelText(
      /^Button text/,
    );
    expect(document.activeElement).toBe(label);
    expect(status()).toContain("Block 3: Button added.");
    fireEvent.change(label, { target: { value: "Start a Company" } });
    expect(shown()).toContain("Start a Company");
  });

  it("moves a block up and down; focus stays on the moved block's button", () => {
    shell();
    selectCustom();
    const down = within(blocksBox()).getByRole("button", {
      name: `${UI.moveDown}: Block 1: Heading`,
    });
    expect(
      within(blocksBox())
        .getByRole("button", { name: `${UI.moveUp}: Block 1: Heading` })
        .getAttribute("aria-disabled"),
    ).toBe("true");
    fireEvent.click(down);
    expect(blockNames()).toEqual(["Block 1: Text", "Block 2: Heading"]);
    expect(status()).toContain("moved to position 2 of 2");
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      `${UI.moveDown}: Block 2: Heading`,
    );
    const text = shown();
    expect(text.indexOf("Slowly")).toBeLessThan(
      text.indexOf("Our way of working"),
    );
  });

  it("removes a block with the delete right, and focus goes to Add Block", () => {
    shell();
    selectCustom();
    fireEvent.click(
      within(blocksBox()).getByRole("button", {
        name: `${UI.blocks.remove}: Block 2: Text`,
      }),
    );
    expect(blockNames()).toEqual(["Block 1: Heading"]);
    expect(shown()).not.toContain("Slowly");
    expect(status()).toContain("Block 2: Text removed.");
    expect(document.activeElement?.textContent).toBe(UI.blocks.add);
  });

  it("offers no Remove without the delete right, and says why", async () => {
    shell({ ...FULL_RIGHTS, delete: false });
    selectCustom();
    expect(
      within(blocksBox()).queryByRole("button", { name: /^Remove/ }),
    ).toBeNull();
    expect(within(blocksBox()).getByText(UI.blocks.noRemove)).toBeTruthy();
    // Adding and moving are still there.
    await addBlock("text");
    expect(blockNames()).toHaveLength(3);
  });

  it("a columns block: two columns to start, a third can be added, no fourth", async () => {
    const { container } = shell();
    selectCustom();
    await addBlock("columns");
    const columns = block("Block 3: Columns");
    const cells = () =>
      [...columns.querySelectorAll("fieldset")].filter((f) =>
        /^Column \d$/.test(f.querySelector("legend")?.textContent ?? ""),
      );
    expect(cells()).toHaveLength(2);
    fireEvent.click(
      within(columns).getByRole("button", { name: "Add Another Column" }),
    );
    expect(cells()).toHaveLength(3);
    expect(
      within(columns).queryByRole("button", { name: "Add Another Column" }),
    ).toBeNull();
    // A column holds blocks of its own, with every kind but columns.
    const first = cells()[0];
    const kinds = within(first).getByRole("combobox", {
      name: UI.blocks.kindLabel,
    });
    expect(await optionTexts(kinds)).toEqual([
      "Heading",
      "Text",
      "Image",
      "Button",
    ]);
    await addBlock("text", first);
    expect(
      within(first).getByRole("group", { name: "Block 2: Text" }),
    ).toBeTruthy();
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("without the delete right, a column and its blocks cannot be removed either", async () => {
    shell({ ...FULL_RIGHTS, delete: false });
    selectCustom();
    await addBlock("columns");
    const columns = block("Block 3: Columns");
    fireEvent.click(
      within(columns).getByRole("button", { name: "Add Another Column" }),
    );
    expect(
      within(columns).queryByRole("button", { name: /^Remove/ }),
    ).toBeNull();
  });
});
