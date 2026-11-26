import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sectionVariants } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { build, renderSection } from "./helpers";

describe.each(sectionVariants.services)("Services, %s variant", (variant) => {
  it("shows the heading, intro and one list item per service with an h3", async () => {
    const { container } = renderSection(build("services", variant));
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      "What we bake",
    );
    expect(screen.getByText("Something for every table.")).toBeTruthy();
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(
      screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
    ).toEqual(["Bread", "Pastries"]);
    expect(screen.getByText("Croissants and danishes.")).toBeTruthy();
    expect(screen.getByRole("region", { name: "What we bake" }).id).toBe(
      "services",
    );
    await expectNoA11yViolations(container);
  });

  it("shows an item's image with the spec's alt text and its button", async () => {
    const { container } = renderSection(build("services", variant));
    const [first, second] = screen.getAllByRole("listitem");
    expect(within(first).getByRole("img").getAttribute("alt")).toBe(
      "A tray of fresh loaves on a wooden counter",
    );
    expect(
      within(first).getByRole("link", { name: "Order" }).getAttribute("href"),
    ).toBe("/");
    expect(within(second).queryByRole("img")).toBeNull();
    expect(within(second).queryByRole("link")).toBeNull();
    await expectNoA11yViolations(container);
  });

  it("renders a single service without intro", async () => {
    const { container } = renderSection(
      build("services", variant, {
        content: (c) => {
          delete c.intro;
          c.items = [{ title: "Only one", description: "The only service." }];
        },
      }),
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    await expectNoA11yViolations(container);
  });

  it("renders many services with long text", async () => {
    const { container } = renderSection(
      build("services", variant, {
        content: (c) => {
          c.items = Array.from({ length: 30 }, (_, i) => ({
            title: `Service ${i} ${"Long".repeat(20)}`,
            description: `${"Description ".repeat(40)}${i}`,
          }));
        },
      }),
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(30);
    await expectNoA11yViolations(container);
  });
});
