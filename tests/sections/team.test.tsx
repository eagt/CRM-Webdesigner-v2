import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sectionVariants } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { build, renderSection } from "./helpers";

describe.each(sectionVariants.team)("Team, %s variant", (variant) => {
  it("shows the heading, intro, and each member with name as h3, role and bio", async () => {
    const { container } = renderSection(build("team", variant));
    const region = screen.getByRole("region", { name: "The bakers" });
    expect(region.id).toBe("team");
    expect(region.className).toContain(`team--${variant}`);
    expect(screen.getByText("Meet the team.")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(
      screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
    ).toEqual(["Ana Silva", "Tom Reed"]);
    expect(screen.getByText("Head baker")).toBeTruthy();
    expect(screen.getByText("Twenty years at the oven.")).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("shows a photo with the spec's alt text, and none without one", () => {
    renderSection(build("team", variant));
    const [first, second] = screen.getAllByRole("listitem");
    expect(within(first).getByRole("img").getAttribute("alt")).toBe(
      "A tray of fresh loaves on a wooden counter",
    );
    expect(within(second).queryByRole("img")).toBeNull();
  });

  it("renders many members with long names and no intro", async () => {
    const { container } = renderSection(
      build("team", variant, {
        content: (c) => {
          delete c.intro;
          c.members = Array.from({ length: 12 }, (_, i) => ({
            name: `Person ${"Longname".repeat(5)} ${i}`,
            role: "Baker",
          }));
        },
      }),
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(12);
    await expectNoA11yViolations(container);
  });
});
