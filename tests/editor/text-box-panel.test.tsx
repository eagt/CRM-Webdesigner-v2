import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TextBoxPanel } from "@/editor/TextBoxPanel";
import { expectNoA11yViolations } from "../helpers/axe";

// X.17: the same values a drag on the preview changes, as controls that need
// no dragging (WCAG 2.2, 2.5.7).

describe("TextBoxPanel", () => {
  it("shows full width and no space when the text has no box", () => {
    render(<TextBoxPanel box={undefined} onPatch={() => {}} />);
    expect(
      (screen.getByLabelText("Width of the selected text") as HTMLInputElement)
        .value,
    ).toBe("100");
    expect(
      (
        screen.getByLabelText(
          "Space above the selected text",
        ) as HTMLSelectElement
      ).value,
    ).toBe("");
    expect(screen.queryByRole("button", { name: "Reset Box" })).toBeNull();
  });

  it("sends a width, and a space from the scale, as a patch", () => {
    const onPatch = vi.fn();
    render(<TextBoxPanel box={{ width: 60 }} onPatch={onPatch} />);
    fireEvent.change(screen.getByLabelText("Width of the selected text"), {
      target: { value: "45" },
    });
    expect(onPatch).toHaveBeenLastCalledWith({ width: 45 });
    fireEvent.change(screen.getByLabelText("Space above the selected text"), {
      target: { value: "24" },
    });
    expect(onPatch).toHaveBeenLastCalledWith({ above: 24 });
    fireEvent.change(screen.getByLabelText("Space below the selected text"), {
      target: { value: "" },
    });
    expect(onPatch).toHaveBeenLastCalledWith({ below: undefined });
  });

  it("lists the negative steps, and sends one as a patch", () => {
    const onPatch = vi.fn();
    render(<TextBoxPanel box={{ above: -16 }} onPatch={onPatch} />);
    const above = screen.getByLabelText(
      "Space above the selected text",
    ) as HTMLSelectElement;
    expect(above.value).toBe("-16");
    expect([...above.options].map((o) => o.value)).toEqual([
      "",
      "-48",
      "-32",
      "-24",
      "-16",
      "-8",
      "-4",
      "4",
      "8",
      "16",
      "24",
      "32",
      "48",
      "64",
      "96",
    ]);
    fireEvent.change(above, { target: { value: "-32" } });
    expect(onPatch).toHaveBeenLastCalledWith({ above: -32 });
  });

  it("reads the box it is given, and Reset Box takes every part away", () => {
    const onPatch = vi.fn();
    render(
      <TextBoxPanel
        box={{ width: 60, above: 16, below: 48 }}
        onPatch={onPatch}
      />,
    );
    expect(
      (screen.getByLabelText("Width of the selected text") as HTMLInputElement)
        .value,
    ).toBe("60");
    expect(screen.getByText("60%")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reset Box" }));
    expect(onPatch).toHaveBeenCalledWith({
      width: undefined,
      above: undefined,
      below: undefined,
    });
  });

  it("has no accessibility violations", async () => {
    const { container } = render(
      <TextBoxPanel box={{ width: 60, above: 16 }} onPatch={() => {}} />,
    );
    await expectNoA11yViolations(container);
  });
});
