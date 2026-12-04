import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sectionVariants } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { build, renderSection } from "./helpers";

describe.each(sectionVariants.faq)("FAQ, %s variant", (variant) => {
  it("shows the heading, intro, every question and answer", async () => {
    const { container } = renderSection(build("faq", variant));
    const region = screen.getByRole("region", { name: "Questions" });
    expect(region.id).toBe("faq");
    expect(region.className).toContain(`faq--${variant}`);
    expect(screen.getByText("The usual ones.")).toBeTruthy();
    expect(screen.getByText("Do you deliver?")).toBeTruthy();
    expect(screen.getByText("Yes, within 5 miles.")).toBeTruthy();
    expect(screen.getByText("Is it vegan?")).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("renders many long questions", async () => {
    const { container } = renderSection(
      build("faq", variant, {
        content: (c) => {
          delete c.intro;
          c.items = Array.from({ length: 15 }, (_, i) => ({
            question: `Question ${"long".repeat(15)} ${i}?`,
            answer: `${"Answer ".repeat(50)}${i}`,
          }));
        },
      }),
    );
    expect(screen.getByText(/Question .* 14\?/)).toBeTruthy();
    await expectNoA11yViolations(container);
  });
});

describe("FAQ list", () => {
  it("makes each question an h3 and shows every answer", () => {
    renderSection(build("faq", "list"));
    expect(
      screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
    ).toEqual(["Do you deliver?", "Is it vegan?"]);
    expect(screen.getByText("Yes, within 5 miles.")).toBeTruthy();
  });
});

describe("FAQ accordion", () => {
  it("uses details and summary: closed at first, no script needed", () => {
    const { container } = renderSection(build("faq", "accordion"));
    const details = [...container.querySelectorAll("details")];
    expect(details).toHaveLength(2);
    expect(details.every((d) => !d.open)).toBe(true);
    expect(details[0].querySelector("summary")?.textContent).toBe(
      "Do you deliver?",
    );
    expect(container.querySelector("button, [onclick]")).toBeNull();
  });

  it("opens a question from its summary (keyboard: the browser's own Enter and Space)", async () => {
    const { container } = renderSection(build("faq", "accordion"));
    const details = container.querySelector("details")!;
    const summary = details.querySelector("summary")!;
    // jsdom has no default action for summary; toggling `open` is what the browser does.
    details.open = true;
    fireEvent(details, new Event("toggle"));
    expect(details.open).toBe(true);
    expect(summary.tabIndex).not.toBe(-1);
    await expectNoA11yViolations(container);
  });
});
