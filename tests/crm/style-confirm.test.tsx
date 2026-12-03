import { fireEvent, render, screen, within } from "@testing-library/react";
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
import { expectNoA11yViolations } from "../helpers/axe";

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
const checked = (element: HTMLElement) => (element as HTMLInputElement).checked;
const valueOf = (element: HTMLElement) => (element as HTMLSelectElement).value;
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

  it("offers only listed fonts, each in the roles it suits", () => {
    setup();
    const headings = within(select(UI.fonts.heading))
      .getAllByRole("option")
      .map((o) => o.getAttribute("value"));
    const bodies = within(select(UI.fonts.body))
      .getAllByRole("option")
      .map((o) => o.getAttribute("value"));
    expect(headings).toEqual(
      CURATED_FONTS.filter((f) => f.roles.includes("heading")).map(
        (f) => f.family,
      ),
    );
    expect(bodies).toEqual(
      CURATED_FONTS.filter((f) => f.roles.includes("body")).map(
        (f) => f.family,
      ),
    );
  });

  it("sends the changed choice when accepted", () => {
    const { onAccept } = setup();
    fireEvent.click(radio(/#7c3aed/));
    fireEvent.change(select(UI.fonts.body), { target: { value: "Lora" } });
    fireEvent.click(screen.getByRole("button", { name: UI.accept }));
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onAccept).toHaveBeenCalledWith({
      brandColor: "#7c3aed",
      headingFont: "Playfair Display",
      bodyFont: "Lora",
    });
  });

  it("goes back to the suggestion", () => {
    setup();
    fireEvent.click(radio(UI.colours.template));
    fireEvent.change(select(UI.fonts.heading), { target: { value: "Inter" } });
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
