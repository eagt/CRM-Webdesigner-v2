import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sectionVariants } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { build, renderSection } from "./helpers";

describe.each(sectionVariants.cta)("CTA, %s variant", (variant) => {
  it("shows the heading as h2, the body and both buttons", async () => {
    const { container } = renderSection(build("cta", variant));
    const region = screen.getByRole("region", { name: "Order for tomorrow" });
    expect(region.id).toBe("cta");
    expect(region.className).toContain(`cta--${variant}`);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      "Order for tomorrow",
    );
    expect(screen.getByText("Pre-order before 6pm.")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Order now" }).getAttribute("href"),
    ).toBe("/");
    expect(
      screen.getByRole("link", { name: "Read more" }).getAttribute("href"),
    ).toBe("https://example.com/more");
    await expectNoA11yViolations(container);
  });

  it("renders with the primary button only, no body and no visual", async () => {
    const { container } = renderSection(
      build("cta", variant, {
        content: (c) => {
          delete c.body;
          delete c.secondaryButton;
          delete c.visual;
        },
      }),
    );
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.queryByRole("img")).toBeNull();
    expect(container.querySelectorAll("p")).toHaveLength(0);
    await expectNoA11yViolations(container);
  });
});

describe("CTA visual", () => {
  it("the card shows the visual with its alt text", () => {
    renderSection(build("cta", "card"));
    expect(screen.getByRole("img").getAttribute("alt")).toBe(
      "A tray of fresh loaves on a wooden counter",
    );
  });

  it("the banner is text and buttons only (the visual is not shown)", () => {
    renderSection(build("cta", "banner"));
    expect(screen.queryByRole("img")).toBeNull();
  });
});
