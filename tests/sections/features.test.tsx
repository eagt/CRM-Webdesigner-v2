import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sectionVariants } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { build, renderSection } from "./helpers";

describe.each(sectionVariants.features)("Features, %s variant", (variant) => {
  it("shows the heading, intro and one list item per feature with an h3", async () => {
    const { container } = renderSection(build("features", variant));
    const region = screen.getByRole("region", { name: "Why Acme" });
    expect(region.id).toBe("features");
    expect(region.className).toContain(`features--${variant}`);
    expect(screen.getByText("Three reasons.")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(
      screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
    ).toEqual(["Local flour", "Slow dough"]);
    expect(screen.getByText("Proved for 24 hours.")).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("shows a feature's image with the spec's alt text, and none when it has no image", () => {
    renderSection(build("features", variant));
    const [first, second] = screen.getAllByRole("listitem");
    expect(within(first).getByRole("img").getAttribute("alt")).toBe(
      "A tray of fresh loaves on a wooden counter",
    );
    expect(within(second).queryByRole("img")).toBeNull();
  });

  it("renders a single feature without intro, and an unknown image as nothing", async () => {
    const { container } = renderSection(
      build("features", variant, {
        content: (c) => {
          delete c.intro;
          c.items = [{ title: "Only one", description: "The only feature." }];
        },
      }),
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByRole("img")).toBeNull();
    await expectNoA11yViolations(container);
  });

  it("renders many features with long text", async () => {
    const { container } = renderSection(
      build("features", variant, {
        content: (c) => {
          c.items = Array.from({ length: 20 }, (_, i) => ({
            title: `Feature ${i} ${"Long".repeat(20)}`,
            description: `${"Description ".repeat(40)}${i}`,
          }));
        },
      }),
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(20);
    await expectNoA11yViolations(container);
  });
});
