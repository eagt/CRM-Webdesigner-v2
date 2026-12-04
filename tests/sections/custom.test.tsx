import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { uiText } from "@/sections/shared/strings";
import { expectNoA11yViolations } from "../helpers/axe";
import { build, renderSection } from "./helpers";

const ALT = "A tray of fresh loaves on a wooden counter";

const text = (body: string) => ({ kind: "text", body });
const heading = (h: string) => ({ kind: "heading", heading: h });
const button = (label: string) => ({
  kind: "button",
  label,
  target: { kind: "external", url: "https://example.com/" },
});

describe("custom section (P8.3)", () => {
  it("draws every block in order, named by its first heading", async () => {
    const { container } = renderSection(build("custom", "default"));
    const region = screen.getByRole("region", { name: "Our kitchen" });
    expect(region.id).toBe("custom");
    expect(region.className.split(" ")).toContain("custom");
    const h2 = screen.getByRole("heading", { level: 2, name: "Our kitchen" });
    expect(h2).toBeTruthy();
    expect(screen.getByText("Everything is baked here.").tagName).toBe("P");
    expect(screen.getByText("Nothing is frozen.").tagName).toBe("P");
    expect(screen.getAllByRole("img", { name: ALT })).toHaveLength(2);
    expect(
      screen.getByRole("link", { name: "See the menu" }).getAttribute("href"),
    ).toBe("/");
    await expectNoA11yViolations(container);
  });

  it("lays the columns block out as columns, headings in a column as h3", () => {
    const { container } = renderSection(build("custom", "default"));
    const columns = container.querySelector(".custom__columns");
    expect(columns?.className).toContain("custom__columns--2");
    const cells = columns?.querySelectorAll(":scope > .custom__column") ?? [];
    expect(cells).toHaveLength(2);
    const first = cells[0] as HTMLElement;
    expect(
      within(first).getByRole("heading", { level: 3, name: "Mornings" }),
    ).toBeTruthy();
    expect(within(first).getByText("Bread from 7am.")).toBeTruthy();
    const second = cells[1] as HTMLElement;
    expect(within(second).getByRole("img", { name: ALT })).toBeTruthy();
    expect(
      within(second).getByRole("link", { name: "Book a table" }),
    ).toBeTruthy();
  });

  it("takes three columns", async () => {
    const { container } = renderSection(
      build("custom", "default", {
        replaceContent: {
          blocks: [
            heading("Three steps"),
            {
              kind: "columns",
              columns: [
                { blocks: [heading("Order"), text("Online or by phone.")] },
                { blocks: [heading("Collect"), text("From 7am.")] },
                { blocks: [heading("Enjoy"), text("Still warm.")] },
              ],
            },
          ],
        },
      }),
    );
    expect(container.querySelector(".custom__columns--3")).not.toBeNull();
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(3);
    await expectNoA11yViolations(container);
  });

  it("with no heading at all, is named in words and starts column headings at h2", async () => {
    const { container } = renderSection(
      build("custom", "default", {
        replaceContent: {
          blocks: [
            text("Opening times change in winter."),
            {
              kind: "columns",
              columns: [
                { blocks: [heading("Weekdays"), text("7am to 6pm.")] },
                { blocks: [heading("Weekends"), text("8am to 2pm.")] },
              ],
            },
          ],
        },
      }),
    );
    // The first heading names the region even inside a column.
    expect(screen.getByRole("region", { name: "Weekdays" })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(2);
    await expectNoA11yViolations(container);
  });

  it("with no heading block, is named in words", async () => {
    const { container } = renderSection(
      build("custom", "default", {
        replaceContent: { blocks: [text("Just a few words.")] },
      }),
    );
    expect(screen.getByRole("region", { name: uiText.custom })).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("puts buttons that follow each other in one row: the first primary, the rest outline", () => {
    const { container } = renderSection(
      build("custom", "default", {
        replaceContent: {
          blocks: [
            heading("Visit"),
            button("Book a Table"),
            button("Call Us"),
            text("Or just walk in."),
            button("Directions"),
          ],
        },
      }),
    );
    const rows = container.querySelectorAll(".section-actions");
    expect(rows).toHaveLength(2);
    const links = [...rows[0].querySelectorAll("a")];
    expect(links.map((a) => a.textContent)).toEqual([
      "Book a Table",
      "Call Us",
    ]);
    expect(links[0].className).toContain("section-button--primary");
    expect(links[1].className).toContain("section-button--secondary");
    expect(rows[1].querySelector("a")?.className).toContain(
      "section-button--primary",
    );
  });

  it("leaves out an image whose media is missing, never an error", () => {
    const built = build("custom", "default");
    const media = { ...built.context.media };
    delete media.media_hero;
    renderSection({ ...built, context: { ...built.context, media } });
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByRole("heading", { name: "Our kitchen" })).toBeTruthy();
  });

  it("draws nothing when it has no blocks (a section saved before P8.3)", () => {
    const { container } = renderSection(
      build("custom", "default", {
        replaceContent: { blocks: [] },
        envelope: (s) => (s.media = []),
      }),
    );
    expect(container.innerHTML).toBe("");
  });
});
