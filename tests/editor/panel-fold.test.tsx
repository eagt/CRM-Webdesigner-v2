import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";

// Every editor panel can be closed with the chevron by its heading, so a
// person who is done with one sees the others, and opened again the same way.

const studio = fixtureSpec("valid-studio");
const shell = () =>
  render(<EditorShell spec={studio} sectionCss={readSectionCss()} />);

const chevron = (panel: HTMLElement) =>
  within(panel).getAllByRole("button", { expanded: true })[0]!;
const isHidden = (node: Element) => node.closest("[hidden]") !== null;

const panels = () => [
  screen.getByRole("region", { name: "Logo" }),
  screen.getByRole("navigation", { name: "Pages" }),
  screen.getByRole("region", { name: /^Sections on/ }),
  screen.getByRole("region", { name: "Edit text" }),
  screen.getByRole("region", { name: "Design" }),
  screen.getByRole("region", { name: "Navigation" }),
  screen.getByRole("region", { name: "Search and sharing" }),
  screen.getByRole("region", { name: "Version history" }),
];

describe("folding editor panels", () => {
  it("gives every panel an open chevron named by its heading", () => {
    shell();
    for (const panel of panels()) {
      const heading = within(panel).getAllByRole("heading", { level: 2 })[0]!;
      const button = chevron(panel);
      expect(button.getAttribute("aria-expanded")).toBe("true");
      expect(button.getAttribute("aria-labelledby")).toBe(heading.id);
    }
  });

  it("closes a panel to its heading and opens it again", () => {
    shell();
    const logo = screen.getByRole("region", { name: "Logo" });
    const help = within(logo).getByText(/^The picture in the site/);
    const button = chevron(logo);

    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(isHidden(help)).toBe(true);
    expect(isHidden(within(logo).getByRole("heading", { name: "Logo" }))).toBe(
      false,
    );
    // The other panels stay as they were.
    expect(
      isHidden(screen.getByRole("heading", { level: 2, name: "Design" })),
    ).toBe(false);

    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(isHidden(help)).toBe(false);
  });

  it("opens the section panel again when another section is chosen", () => {
    shell();
    const edit = screen.getByRole("region", { name: "Edit text" });
    fireEvent.click(chevron(edit));
    const sections = screen.getByRole("region", { name: /^Sections on/ });
    fireEvent.click(
      within(sections).getAllByRole("listitem")[0]!.querySelector("button")!,
    );
    const panel = screen.getByRole("region", { name: /^Edit / });
    expect(
      within(panel)
        .getAllByRole("button", { expanded: true })[0]!
        .getAttribute("aria-labelledby"),
    ).toBeTruthy();
  });

  it("has no accessibility violations with a panel closed", async () => {
    const { container } = shell();
    fireEvent.click(chevron(screen.getByRole("region", { name: "Design" })));
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });
});
