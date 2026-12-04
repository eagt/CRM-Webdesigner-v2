import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sectionVariants } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { build, renderSection } from "./helpers";

describe.each(sectionVariants.testimonials)(
  "Testimonials, %s variant",
  (variant) => {
    it("shows the heading and each quote as a figure with its author and role", async () => {
      const { container } = renderSection(build("testimonials", variant));
      const region = screen.getByRole("region", { name: "Kind words" });
      expect(region.id).toBe("testimonials");
      expect(region.className).toContain(`testimonials--${variant}`);
      const figures = screen.getAllByRole("figure");
      expect(figures).toHaveLength(2);
      expect(
        within(figures[0])
          .getByText("The best loaf in town.")
          .closest("blockquote"),
      ).not.toBeNull();
      expect(within(figures[0]).getByText("Sam Jones")).toBeTruthy();
      expect(within(figures[0]).getByText("Regular")).toBeTruthy();
      expect(within(figures[1]).getByText("Priya Patel")).toBeTruthy();
      expect(container.querySelectorAll("h1,h3")).toHaveLength(0);
      await expectNoA11yViolations(container);
    });

    it("shows the avatar as decoration (the name is beside it) and the video with controls", () => {
      const { container } = renderSection(build("testimonials", variant));
      const [first, second] = screen.getAllByRole("figure");
      expect(first.querySelector("img")?.getAttribute("alt")).toBe("");
      const video = first.querySelector("video");
      expect(video?.hasAttribute("controls")).toBe(true);
      expect(video?.hasAttribute("autoplay")).toBe(false);
      expect(second.querySelector("img, video")).toBeNull();
      expect(container.querySelectorAll("figure")).toHaveLength(2);
    });

    it("without a heading is still a named region", async () => {
      const { container } = renderSection(
        build("testimonials", variant, {
          content: (c) => {
            delete c.heading;
          },
        }),
      );
      expect(screen.getByRole("region", { name: "Testimonials" })).toBeTruthy();
      expect(container.querySelectorAll("h2")).toHaveLength(0);
      await expectNoA11yViolations(container);
    });

    it("renders many long quotes", async () => {
      const { container } = renderSection(
        build("testimonials", variant, {
          content: (c) => {
            c.items = Array.from({ length: 12 }, (_, i) => ({
              quote: `${"Wonderful ".repeat(40)}${i}`,
              author: `Person ${"Longname".repeat(6)} ${i}`,
            }));
          },
        }),
      );
      expect(screen.getAllByRole("figure")).toHaveLength(12);
      await expectNoA11yViolations(container);
    });
  },
);
