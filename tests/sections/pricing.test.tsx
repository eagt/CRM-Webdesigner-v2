import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sectionVariants } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { build, renderSection } from "./helpers";

describe.each(sectionVariants.pricing)("Pricing, %s variant", (variant) => {
  it("shows the heading, intro, every plan with its price, period and note", async () => {
    const { container } = renderSection(build("pricing", variant));
    const region = screen.getByRole("region", { name: "Subscriptions" });
    expect(region.id).toBe("pricing");
    expect(region.className).toContain(`pricing--${variant}`);
    expect(screen.getByText("Bread, delivered.")).toBeTruthy();
    expect(screen.getByText("£12")).toBeTruthy();
    expect(screen.getByText("per week")).toBeTruthy();
    expect(screen.getByText("From £60")).toBeTruthy();
    expect(screen.getByText("One loaf a week.")).toBeTruthy();
    expect(screen.getByText("Free delivery")).toBeTruthy();
    expect(screen.getByText("Prices include VAT.")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Subscribe" }).getAttribute("href"),
    ).toBe("/");
    await expectNoA11yViolations(container);
  });

  it("says in words which plan is recommended, not by colour alone", () => {
    renderSection(build("pricing", variant));
    expect(screen.getAllByText("Recommended")).toHaveLength(1);
  });

  it("renders one plan with no features, button, period or note", async () => {
    const { container } = renderSection(
      build("pricing", variant, {
        content: (c) => {
          delete c.intro;
          delete c.note;
          c.plans = [{ name: "Only", price: "Free", features: [] }];
        },
      }),
    );
    expect(screen.getByText("Free")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByText("Recommended")).toBeNull();
    await expectNoA11yViolations(container);
  });

  it("renders many plans with long text", async () => {
    const { container } = renderSection(
      build("pricing", variant, {
        content: (c) => {
          c.plans = Array.from({ length: 6 }, (_, i) => ({
            name: `Plan ${"Long".repeat(10)} ${i}`,
            price: `£${i}9`,
            features: Array.from({ length: 5 }, (_, j) => `Feature ${j}`),
          }));
        },
      }),
    );
    expect(screen.getByText("£59")).toBeTruthy();
    await expectNoA11yViolations(container);
  });
});

describe("Pricing cards", () => {
  it("makes each plan a list item with its name as h3 and its features as a list", () => {
    renderSection(build("pricing", "cards"));
    expect(
      screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
    ).toEqual(["Weekly", "Daily"]);
    const weekly = screen
      .getByRole("heading", { name: "Weekly" })
      .closest("li")!;
    expect(within(weekly).getAllByRole("listitem")).toHaveLength(2);
  });
});

describe("Pricing table", () => {
  it("is a table with a header row and one row per plan, named by the plan", async () => {
    const { container } = renderSection(build("pricing", "table"));
    const table = screen.getByRole("table");
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(headers).toEqual(["Plan", "Price", "What is included", "Choose"]);
    expect(
      within(table)
        .getAllByRole("rowheader")
        .map((h) => h.querySelector("strong")?.textContent),
    ).toEqual(["Weekly", "Daily"]);
    await expectNoA11yViolations(container);
  });

  it("keeps table roles explicit and labels each cell, for the stacked layout on a phone", () => {
    const { container } = renderSection(build("pricing", "table"));
    // Below 768px the rows are stacked with CSS `display`, which can drop
    // the implicit table roles in some browsers; explicit roles keep them.
    expect(container.querySelector("table")?.getAttribute("role")).toBe(
      "table",
    );
    for (const cell of container.querySelectorAll("tbody td"))
      expect(cell.getAttribute("role")).toBe("cell");
    const first = container.querySelector("tbody tr")!;
    expect(
      [...first.querySelectorAll(".pricing__label")].map((l) => l.textContent),
    ).toEqual(["Price", "What is included", "Choose"]);
    // A cell with nothing in it shows no label either.
    const daily = container.querySelectorAll("tbody tr")[1];
    expect(
      [...daily.querySelectorAll(".pricing__label")].map((l) => l.textContent),
    ).toEqual(["Price"]);
  });

  it("has no button column when no plan has a button", () => {
    renderSection(
      build("pricing", "table", {
        content: (c) => {
          for (const plan of c.plans as { button?: unknown }[])
            delete plan.button;
        },
      }),
    );
    expect(
      screen.getAllByRole("columnheader").map((h) => h.textContent),
    ).toEqual(["Plan", "Price", "What is included"]);
  });
});
