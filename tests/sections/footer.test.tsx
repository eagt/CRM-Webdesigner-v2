import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sectionVariants } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { build, renderSection } from "./helpers";

describe.each(sectionVariants.footer)("Footer, %s variant", (variant) => {
  it("is the contentinfo landmark with a labelled nav, logo, tagline and copyright", async () => {
    const { container } = renderSection(build("footer", variant));
    const footer = screen.getByRole("contentinfo");
    expect(footer.id).toBe("footer");
    expect(within(footer).getByText("© 2026 Acme Bakery")).toBeTruthy();
    expect(within(footer).getByText("Bread, made properly.")).toBeTruthy();
    expect(within(footer).getByRole("img").getAttribute("alt")).toBe(
      "A tray of fresh loaves on a wooden counter",
    );
    const nav = within(footer).getByRole("navigation", { name: "Footer" });
    expect(
      within(nav).getByRole("link", { name: "Instagram" }).getAttribute("href"),
    ).toBe("https://instagram.com/acmebakery");
    expect(screen.queryAllByRole("heading")).toHaveLength(0);
    await expectNoA11yViolations(container);
  });

  it("with only a copyright line has no nav, logo or tagline", async () => {
    const { container } = renderSection(
      build("footer", variant, {
        replaceContent: { copyright: "© Acme" },
        envelope: (s) => {
          s.media = [];
        },
        spec: (spec) => {
          (spec.navigation as { footer: unknown[] }).footer = [];
        },
      }),
    );
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("© Acme")).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("lists many links, page links included", async () => {
    const { container } = renderSection(
      build("footer", variant, {
        spec: (spec) => {
          (spec.navigation as { footer: unknown[] }).footer = Array.from(
            { length: 12 },
            (_, i) => ({
              label: `Link number ${i}`,
              target:
                i % 2 === 0
                  ? { kind: "page", pageId: "page_home" }
                  : { kind: "external", url: `https://example.com/${i}` },
            }),
          );
        },
      }),
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(12);
    expect(
      screen.getByRole("link", { name: "Link number 0" }).getAttribute("href"),
    ).toBe("/");
    await expectNoA11yViolations(container);
  });
});
