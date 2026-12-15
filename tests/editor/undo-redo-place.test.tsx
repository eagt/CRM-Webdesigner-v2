import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import { UI } from "@/editor/strings";
import { readSectionCss } from "@/renderer/section-css";
import { fixtureSpec } from "../renderer/helpers";

// Undo and Redo sit beside the preview size buttons, where the person looks
// at the result, not in the save bar at the top.

function shell() {
  render(
    <EditorShell
      spec={fixtureSpec("valid-studio")}
      sectionCss={readSectionCss()}
    />,
  );
}

describe("Undo and Redo", () => {
  it("are in the row of the preview size buttons", () => {
    shell();
    const row = screen
      .getByRole("button", { name: /^Phone/ })
      .closest("div")!.parentElement!;
    const undo = screen.getByRole("button", { name: UI.save.undo });
    const redo = screen.getByRole("button", { name: UI.save.redo });
    expect(row.contains(undo)).toBe(true);
    expect(row.contains(redo)).toBe(true);
  });

  it("are not in the save bar any more", () => {
    shell();
    fireEvent.click(screen.getByRole("button", { name: "Add About" }));
    const bar = screen.getByRole("group", { name: UI.save.region });
    expect(
      bar.contains(screen.getByRole("button", { name: UI.save.undo })),
    ).toBe(false);
  });

  it("still undo a change", () => {
    shell();
    const undo = screen.getByRole("button", { name: UI.save.undo });
    expect(undo.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(screen.getByRole("checkbox", { name: /One-page site/ }));
    expect(undo.getAttribute("aria-disabled")).toBe("false");
  });
});
