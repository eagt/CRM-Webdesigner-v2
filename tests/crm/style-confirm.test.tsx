import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StyleConfirm } from "@/crm/site-import/StyleConfirm";
import { UI } from "@/crm/site-import/strings";
import {
  CURATED_FONTS,
  DEFAULT_TEMPLATE,
  scrapedStyleTokens,
  templateTokens,
  type ScrapedStyleInput,
} from "@/spec";
import oldStyles from "@/crm/site-import/style-confirm.module.css";
import { expectNoA11yViolations } from "../helpers/axe";
import { choose, expectNoOldClasses, isChecked, slot } from "../helpers/shadcn";

// P7.5: the confirm step. The person sees the colours and fonts read from the
// source (snapped to tokens and contrast-checked), changes them, and accepts.
// No server: the choice goes to `onAccept` (P7.8 wires it to generation).

const SITE: ScrapedStyleInput = {
  colours: {
    themeColor: "#ffffff",
    background: [
      { hex: "#ffffff", count: 40 },
      { hex: "#facc15", count: 9 },
    ],
    text: [{ hex: "#1f2937", count: 30 }],
    accent: [{ hex: "#7c3aed", count: 4 }],
  },
  fonts: [
    { family: "Open Sans", count: 30, googleFonts: false },
    { family: "Playfair Display", count: 8, googleFonts: true },
  ],
};
const EMPTY: ScrapedStyleInput = {
  colours: { background: [], text: [], accent: [] },
  fonts: [],
};
const template = templateTokens(DEFAULT_TEMPLATE);

function setup(site: ScrapedStyleInput = SITE) {
  const onAccept = vi.fn();
  const view = render(
    <StyleConfirm
      site={site}
      template={DEFAULT_TEMPLATE}
      onAccept={onAccept}
    />,
  );
  return { onAccept, ...view };
}

const radio = (name: string | RegExp) => screen.getByRole("radio", { name });
const select = (name: string) => screen.getByRole("combobox", { name });
const checked = isChecked;
/** The shadcn Select shows the chosen item's text, "Family (category)". */
const valueOf = (element: HTMLElement) =>
  (element.textContent ?? "").replace(/ \([a-z-]+\)$/, "");
const palette = () => screen.getByRole("region", { name: UI.palette.heading });

describe("StyleConfirm", () => {
  it("shows the suggestion: the most used colour, adjusted, and the matched fonts", async () => {
    const { container } = setup();
    expect(
      screen.getByRole("heading", { level: 2, name: UI.title }),
    ).toBeTruthy();
    expect(checked(radio(/#facc15/))).toBe(true);
    expect(checked(radio(/#7c3aed/))).toBe(false);
    // White, near-black text and greys are not offered as the brand colour.
    expect(screen.queryByRole("radio", { name: /#ffffff/ })).toBeNull();
    expect(screen.queryByRole("radio", { name: /#1f2937/ })).toBeNull();

    const used = scrapedStyleTokens({
      brandColor: "#facc15",
      headingFont: "Playfair Display",
      bodyFont: "Source Sans 3",
    });
    expect(
      within(palette()).getByText(used.tokens.colors.primary),
    ).toBeTruthy();
    expect(
      within(palette()).getByText(
        UI.palette.adjusted("#facc15", used.tokens.colors.primary),
      ),
    ).toBeTruthy();

    expect(valueOf(select(UI.fonts.heading))).toBe("Playfair Display");
    expect(valueOf(select(UI.fonts.body))).toBe("Source Sans 3");
    expect(screen.getByText(UI.fonts.source("Playfair Display"))).toBeTruthy();
    expect(
      screen.getByText(
        UI.fonts.unlisted("Open Sans", "Source Sans 3", "sans-serif"),
      ),
    ).toBeTruthy();

    await expectNoA11yViolations(container);
  });

  it("says how often each colour is used and which is the theme colour", () => {
    setup({
      ...SITE,
      colours: { ...SITE.colours, themeColor: "#1d4ed8" },
    });
    expect(checked(radio(/#1d4ed8/))).toBe(true);
    expect(radio(`#1d4ed8 ${UI.colours.theme}`)).toBeTruthy();
    expect(radio(`#facc15 ${UI.colours.used(9)}`)).toBeTruthy();
  });

  it("updates the palette when another colour is chosen", () => {
    setup();
    fireEvent.click(radio(/#7c3aed/));
    expect(within(palette()).getByText("#7c3aed")).toBeTruthy();
    expect(within(palette()).queryByText(/too light/)).toBeNull();
    expect(within(palette()).getByText(UI.palette.passes)).toBeTruthy();
  });

  it("can keep the template's colours", () => {
    setup();
    fireEvent.click(radio(UI.colours.template));
    expect(within(palette()).getByText(template.colors.primary)).toBeTruthy();
  });

  it("takes another colour typed as a code, and refuses one that is not", () => {
    const { onAccept } = setup();
    fireEvent.click(radio(UI.colours.other));
    const field = screen.getByRole("textbox", { name: UI.colours.otherField });
    fireEvent.change(field, { target: { value: "blue" } });
    expect(screen.getByText(UI.colours.invalid)).toBeTruthy();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: UI.accept }));
    expect(onAccept).not.toHaveBeenCalled();

    fireEvent.change(field, { target: { value: "#0E7490" } });
    expect(within(palette()).getByText("#0e7490")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: UI.accept }));
    expect(onAccept).toHaveBeenCalledWith({
      brandColor: "#0e7490",
      headingFont: "Playfair Display",
      bodyFont: "Source Sans 3",
    });
  });

  it("offers only listed fonts, each in the roles it suits", async () => {
    setup();
    const optionsOf = async (name: string) => {
      // A closed popup can stay in the page: read only the options this opening adds.
      const before = new Set(screen.queryAllByRole("option", { hidden: true }));
      await act(async () => {
        fireEvent.click(select(name));
      });
      const texts = screen
        .getAllByRole("option", { hidden: true })
        .filter((o) => !before.has(o))
        .map((o) => o.textContent);
      await act(async () => {
        fireEvent.keyDown(select(name), { key: "Escape" });
      });
      return texts;
    };
    const label = (f: (typeof CURATED_FONTS)[number]) =>
      UI.fonts.option(f.family, f.category);
    expect(await optionsOf(UI.fonts.heading)).toEqual(
      CURATED_FONTS.filter((f) => f.roles.includes("heading")).map(label),
    );
    expect(await optionsOf(UI.fonts.body)).toEqual(
      CURATED_FONTS.filter((f) => f.roles.includes("body")).map(label),
    );
  });

  it("sends the changed choice when accepted", async () => {
    const { onAccept } = setup();
    fireEvent.click(radio(/#7c3aed/));
    await choose(UI.fonts.body, UI.fonts.option("Lora", "serif"));
    fireEvent.click(screen.getByRole("button", { name: UI.accept }));
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onAccept).toHaveBeenCalledWith({
      brandColor: "#7c3aed",
      headingFont: "Playfair Display",
      bodyFont: "Lora",
    });
  });

  it("goes back to the suggestion", async () => {
    setup();
    fireEvent.click(radio(UI.colours.template));
    await choose(UI.fonts.heading, UI.fonts.option("Inter", "sans-serif"));
    fireEvent.click(screen.getByRole("button", { name: UI.reset }));
    expect(checked(radio(/#facc15/))).toBe(true);
    expect(valueOf(select(UI.fonts.heading))).toBe("Playfair Display");
  });

  it("falls back to the template for a site that gave no colours or fonts", async () => {
    const { container, onAccept } = setup(EMPTY);
    expect(screen.getByText(UI.colours.none)).toBeTruthy();
    expect(checked(radio(UI.colours.template))).toBe(true);
    expect(within(palette()).getByText(template.colors.primary)).toBeTruthy();
    expect(valueOf(select(UI.fonts.heading))).toBe(
      template.fonts.heading.family,
    );
    expect(
      screen.getByText(UI.fonts.template(template.fonts.body.family)),
    ).toBeTruthy();
    await expectNoA11yViolations(container);
    fireEvent.click(screen.getByRole("button", { name: UI.accept }));
    expect(onAccept).toHaveBeenCalledWith({
      brandColor: null,
      headingFont: template.fonts.heading.family,
      bodyFont: template.fonts.body.family,
    });
  });

  it("tells the person when a listed font is not offered for the role it had", () => {
    setup({
      ...SITE,
      fonts: [
        { family: "Source Sans 3", count: 30, googleFonts: true },
        { family: "Lato", count: 10, googleFonts: true },
      ],
    });
    expect(
      screen.getByText(UI.fonts.role("Lato", "Manrope", "heading")),
    ).toBeTruthy();
  });
});

describe("the confirm screen's button labels", () => {
  it("are in Title Case", () => {
    expect(UI.accept).toBe("Accept and Generate");
    expect(UI.reset).toBe("Reset to Suggestions");
  });
});

// UI4.4b: the confirm step on the shadcn components.

describe("StyleConfirm: the shadcn components", () => {
  it("draws the colours as a Radio Group in a fieldset, with no native radio or select", () => {
    const { container } = setup();
    // The Radio's own hidden input posts a value; none is a visible control.
    for (const native of container.querySelectorAll("input[type=radio]")) {
      expect(native.getAttribute("aria-hidden")).toBe("true");
    }
    expect(container.querySelector("select")).toBeNull();
    const group = screen.getByRole("radiogroup", { name: UI.colours.legend });
    expect(group.closest("fieldset")).toBeTruthy();
    expect(radio(/#facc15/).tagName).toBe("BUTTON");
    expect(within(group).getAllByRole("radio").filter(isChecked)).toHaveLength(
      1,
    );
    expectNoOldClasses(container, oldStyles);
  });

  it("draws the fonts as Selects inside Fields, with the note as their description", () => {
    const { container } = setup();
    for (const name of [UI.fonts.heading, UI.fonts.body]) {
      const trigger = select(name);
      expect(slot(trigger)).toBe("select-trigger");
      expect(slot(trigger.closest("[data-slot=field]"))).toBe("field");
      const note = document.getElementById(
        trigger.getAttribute("aria-describedby") ?? "",
      );
      expect(slot(note)).toBe("field-description");
    }
    expectNoOldClasses(container, oldStyles);
  });

  it("the other colour is an Input in a Field; a bad code is the field's message, with no role", () => {
    const { container } = setup();
    fireEvent.click(radio(UI.colours.other));
    const field = screen.getByRole("textbox", { name: UI.colours.otherField });
    expect(slot(field)).toBe("input");
    fireEvent.change(field, { target: { value: "blue" } });
    const message = screen.getByText(UI.colours.invalid);
    expect(slot(message)).toBe("field-error");
    expect(message.getAttribute("role")).toBeNull();
    expect(field.getAttribute("aria-describedby")).toContain(message.id);
    // The colour picker stays a native colour input, labelled.
    expect(screen.getByLabelText(UI.colours.pick)).toBeTruthy();
    expectNoOldClasses(container, oldStyles);
  });

  it("a refused submit focuses the code field", () => {
    setup();
    fireEvent.click(radio(UI.colours.other));
    fireEvent.click(screen.getByRole("button", { name: UI.accept }));
    expect(document.activeElement).toBe(
      screen.getByRole("textbox", { name: UI.colours.otherField }),
    );
  });

  it("the buttons are Buttons: Accept solid, Reset outline", () => {
    setup();
    const accept = screen.getByRole("button", { name: UI.accept });
    const reset = screen.getByRole("button", { name: UI.reset });
    expect(slot(accept)).toBe("button");
    expect(slot(reset)).toBe("button");
    expect(accept.className).toContain("bg-primary");
    expect(reset.className).not.toContain("bg-primary ");
  });

  it("passes axe with the other colour open and refused", async () => {
    const { container } = setup();
    fireEvent.click(radio(UI.colours.other));
    fireEvent.change(
      screen.getByRole("textbox", { name: UI.colours.otherField }),
      { target: { value: "blue" } },
    );
    await expectNoA11yViolations(container);
  });
});
