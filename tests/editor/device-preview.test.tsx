import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DevicePicker } from "@/editor/DevicePicker";
import { EditorShell } from "@/editor/EditorShell";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";

// P4.6: the device control and what it does to the frame: its width changes,
// the state is exposed, focus stays, the choice is announced, the draft is
// not touched.

const studio = fixtureSpec("valid-studio");
const sectionCss = readSectionCss();

const shell = () =>
  render(<EditorShell spec={studio} sectionCss={sectionCss} />);
const frame = () => screen.getByTitle(/^Preview of the/) as HTMLIFrameElement;
const group = () => screen.getByRole("group", { name: "Preview size" });
const device = (name: RegExp) => within(group()).getByRole("button", { name });

describe("the device control", () => {
  it("is a labelled group of three buttons with the pressed one exposed", () => {
    shell();
    const buttons = within(group()).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual([
      "Phone390px wide",
      "Tablet768px wide",
      "Desktopfits the pane",
    ]);
    expect(buttons.map((b) => b.getAttribute("aria-pressed"))).toEqual([
      "false",
      "false",
      "true",
    ]);
  });

  it("sets the frame's width (not a scale) for each device", () => {
    shell();
    expect(frame().style.width).toBe("");
    fireEvent.click(device(/^Phone/));
    expect(frame().style.width).toBe("390px");
    // The device's width is the page's viewport, inside the frame's border.
    expect(frame().style.boxSizing).toBe("content-box");
    expect(frame().style.transform).toBe("");
    fireEvent.click(device(/^Tablet/));
    expect(frame().style.width).toBe("768px");
    fireEvent.click(device(/^Desktop/));
    expect(frame().style.width).toBe("");
  });

  it("moves the pressed state with the choice", () => {
    shell();
    fireEvent.click(device(/^Tablet/));
    expect(device(/^Tablet/).getAttribute("aria-pressed")).toBe("true");
    expect(device(/^Desktop/).getAttribute("aria-pressed")).toBe("false");
  });

  it("is plain buttons in reading order (Enter and Space click them), keeps focus on the one used and announces", () => {
    shell();
    const buttons = within(group()).getAllByRole("button");
    for (const button of buttons) {
      expect(button.tagName).toBe("BUTTON");
      expect(button.getAttribute("type")).toBe("button");
      expect(button.tabIndex).toBe(0);
    }
    const phone = device(/^Phone/);
    phone.focus();
    fireEvent.click(phone); // what Enter or Space does on a button
    expect(document.activeElement).toBe(phone);
    expect(screen.getByRole("status").textContent).toBe(
      "Preview size: Phone, 390 pixels wide.",
    );
    fireEvent.click(device(/^Desktop/));
    expect(screen.getByRole("status").textContent).toBe(
      "Preview size: Desktop, as wide as the pane.",
    );
  });

  it("never touches the draft: the preview document is the same on every device", () => {
    shell();
    const before = frame().getAttribute("srcdoc");
    fireEvent.click(device(/^Phone/));
    expect(frame().getAttribute("srcdoc")).toBe(before);
    fireEvent.click(device(/^Tablet/));
    expect(frame().getAttribute("srcdoc")).toBe(before);
  });

  it("keeps the device when the page changes", () => {
    shell();
    fireEvent.click(device(/^Phone/));
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Pages" })).getAllByRole(
        "button",
      )[1],
    );
    expect(frame().style.width).toBe("390px");
    expect(device(/^Phone/).getAttribute("aria-pressed")).toBe("true");
  });

  it("has no accessibility violations, in every state", async () => {
    const { container, unmount } = render(
      <DevicePicker device="tablet" onChange={() => undefined} />,
    );
    await expectNoA11yViolations(container);
    unmount();
    const { container: whole } = shell();
    fireEvent.click(device(/^Phone/));
    await expectNoA11yViolations(whole, { page: true, iframes: false });
  });
});
