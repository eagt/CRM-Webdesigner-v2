import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SectionStylePanel } from "@/editor/SectionStylePanel";
import { CURATED_FONTS, type SectionStyle } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";

// P3.16: the box in a section's panel that changes that section's own look.

const site = fixtureSpec("valid-studio").design.tokens.colors;

function setup(
  style: SectionStyle | undefined = undefined,
  label = "Top banner",
) {
  const onStyle = vi.fn();
  const view = render(
    <SectionStylePanel
      sectionLabel={label}
      style={style}
      siteColors={site}
      onStyle={onStyle}
    />,
  );
  return { ...view, onStyle };
}

const box = () => screen.getByRole("group", { name: /Style of this section/ });
const colour = (name: string) =>
  within(box()).getByRole("textbox", { name }) as HTMLInputElement;
const type = (name: string, value: string) =>
  fireEvent.change(colour(name), { target: { value } });

describe("SectionStylePanel", () => {
  it("names the section, and starts with every part as the site's", () => {
    setup();
    expect(box().textContent).toContain("Top banner");
    for (const name of ["Background colour", "Text colour", "Button colour"]) {
      expect(colour(name).value).toBe("");
    }
    for (const name of [
      "Heading font",
      "Text font",
      "Heading size",
      "Text size",
    ]) {
      const select = within(box()).getByLabelText(name) as HTMLSelectElement;
      expect(select.value).toBe("");
      expect(select.options[0]?.textContent).toMatch(/^Site /);
    }
    expect(
      within(box()).queryByRole("button", { name: "Reset to Site Style" }),
    ).toBeNull();
  });

  it("shows what the section has, and offers Reset to Site Style", () => {
    setup({
      textColor: "#112233",
      headingSize: "3xl",
      headingFont: { family: "Lora", source: "google" },
    });
    expect(colour("Text colour").value).toBe("#112233");
    expect(
      (within(box()).getByLabelText("Heading size") as HTMLSelectElement).value,
    ).toBe("3xl");
    expect(
      (within(box()).getByLabelText("Heading font") as HTMLSelectElement).value,
    ).toBe("Lora");
    expect(
      within(box()).getByRole("button", { name: "Reset to Site Style" }),
    ).toBeTruthy();
  });

  it("sends a valid colour as a part, lower-cased, and waits for a finished one", () => {
    const { onStyle } = setup();
    type("Background colour", "#0B1F2A");
    expect(onStyle).toHaveBeenLastCalledWith({ backgroundColor: "#0b1f2a" });
    onStyle.mockClear();
    type("Background colour", "#0b1f");
    expect(onStyle).not.toHaveBeenCalled();
    expect(within(box()).getByRole("alert").textContent).toMatch(
      /6-digit hex colour/,
    );
  });

  it("keeps what was typed in a field while it is not finished", () => {
    setup();
    type("Text colour", "#12");
    expect(colour("Text colour").value).toBe("#12");
  });

  it("sends a colour from the picker", () => {
    const { onStyle } = setup();
    fireEvent.change(within(box()).getByLabelText("Pick Button colour"), {
      target: { value: "#ffb703" },
    });
    expect(onStyle).toHaveBeenCalledWith({ buttonColor: "#ffb703" });
  });

  it("takes a colour back to the site's with Use Site Colour", () => {
    const { onStyle } = setup({ textColor: "#112233", buttonColor: "#ffb703" });
    const textField = colour("Text colour").closest("div")!.parentElement!;
    fireEvent.click(
      within(textField).getByRole("button", { name: "Use Site Colour" }),
    );
    expect(onStyle).toHaveBeenCalledWith({ textColor: undefined });
  });

  it("offers only the curated fonts, and sends the choice as a listed Google font", () => {
    const { onStyle } = setup();
    const select = within(box()).getByLabelText(
      "Heading font",
    ) as HTMLSelectElement;
    const offered = [...select.options].map((o) => o.value).filter(Boolean);
    // Only fonts that suit a heading are offered for headings (and text for text).
    expect(offered.sort()).toEqual(
      CURATED_FONTS.filter((f) => f.roles.includes("heading"))
        .map((f) => f.family)
        .sort(),
    );
    const text = within(box()).getByLabelText("Text font") as HTMLSelectElement;
    expect(
      [...text.options]
        .map((o) => o.value)
        .filter(Boolean)
        .sort(),
    ).toEqual(
      CURATED_FONTS.filter((f) => f.roles.includes("body"))
        .map((f) => f.family)
        .sort(),
    );
    fireEvent.change(select, { target: { value: "Lora" } });
    expect(onStyle).toHaveBeenCalledWith({
      headingFont: { family: "Lora", source: "google" },
    });
    fireEvent.change(select, { target: { value: "" } });
    expect(onStyle).toHaveBeenLastCalledWith({ headingFont: undefined });
  });

  it("offers the steps of the type scale, and sends the chosen one", () => {
    const { onStyle } = setup();
    const heading = within(box()).getByLabelText(
      "Heading size",
    ) as HTMLSelectElement;
    expect([...heading.options].map((o) => o.value)).toEqual([
      "",
      "lg",
      "xl",
      "2xl",
      "3xl",
      "4xl",
    ]);
    fireEvent.change(heading, { target: { value: "4xl" } });
    expect(onStyle).toHaveBeenCalledWith({ headingSize: "4xl" });
    const text = within(box()).getByLabelText("Text size") as HTMLSelectElement;
    expect([...text.options].map((o) => o.value)).toEqual([
      "",
      "sm",
      "base",
      "lg",
      "xl",
    ]);
    fireEvent.change(text, { target: { value: "" } });
    expect(onStyle).toHaveBeenLastCalledWith({ bodySize: undefined });
  });

  it("takes every part away with Reset to Site Style", () => {
    const { onStyle } = setup({ textColor: "#112233", headingSize: "3xl" });
    fireEvent.click(
      within(box()).getByRole("button", { name: "Reset to Site Style" }),
    );
    expect(onStyle).toHaveBeenCalledWith({
      backgroundColor: undefined,
      textColor: undefined,
      buttonColor: undefined,
      headingFont: undefined,
      bodyFont: undefined,
      headingSize: undefined,
      bodySize: undefined,
    });
  });
});

describe("contrast inside the section", () => {
  it("says nothing while the section's colours read well", () => {
    setup({ backgroundColor: "#ffffff", textColor: "#202124" });
    expect(box().querySelector("[aria-live]")?.textContent ?? "").not.toMatch(
      /hard to read/i,
    );
    expect(
      within(box()).queryByRole("button", { name: "Fix Colours" }),
    ).toBeNull();
  });

  it("warns when the text cannot be read on the section's background, and Fix Colours moves it", () => {
    const { onStyle } = setup({ backgroundColor: "#101820" });
    // The site's text is dark: on this background it is hard to read.
    expect(box().querySelector("[aria-live]")!.textContent).toMatch(
      /Text colour is hard to read on this background/,
    );
    fireEvent.click(within(box()).getByRole("button", { name: "Fix Colours" }));
    const patch = onStyle.mock.calls[0]?.[0] as SectionStyle;
    expect(patch.textColor).toMatch(/^#[0-9a-f]{6}$/);
    expect(patch.backgroundColor).toBeUndefined();
  });

  it("judges the button colour against the section's background too", () => {
    setup({ backgroundColor: "#ffffff", buttonColor: "#ffeb3b" });
    expect(box().querySelector("[aria-live]")!.textContent).toMatch(
      /Button colour is hard to read on this background/,
    );
  });
});

describe("accessibility", () => {
  it("has no violations, empty, with a style, and with a warning", async () => {
    const empty = setup();
    await expectNoA11yViolations(empty.container);
    empty.unmount();
    const styled = setup({ textColor: "#112233", headingSize: "3xl" });
    await expectNoA11yViolations(styled.container);
    styled.unmount();
    const warned = setup({ backgroundColor: "#101820" });
    await expectNoA11yViolations(warned.container);
  });
});
