import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import type { SaveHost, SaveRequest } from "@/editor/save-types";
import { UI } from "@/editor/strings";
import { setColor, setRadius } from "@/editor/token-transforms";
import { readSectionCss } from "@/renderer/section-css";
import {
  findTemplate,
  siteSpecSchema,
  TEMPLATES,
  templateTokens,
  type SiteSpec,
} from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";

// P10.2: the template picker in the editor.

const sectionCss = readSectionCss();

function following(id: string): SiteSpec {
  const template = findTemplate(id)!;
  const spec = structuredClone(fixtureSpec("valid-restaurant"));
  spec.design.template = id;
  spec.design.tokens = templateTokens(template);
  for (const section of spec.pages.flatMap((page) => page.sections)) {
    const variant =
      template.variants[section.type as keyof typeof template.variants];
    if (variant) section.variant = variant;
  }
  return siteSpecSchema.parse(spec);
}

const shell = (spec: SiteSpec) =>
  render(<EditorShell spec={spec} sectionCss={sectionCss} />);
const panel = () => screen.getByRole("region", { name: "Template" });
const status = () => screen.getByRole("status").textContent ?? "";
const srcdoc = () =>
  (screen.getByTitle(/^Preview of the/) as HTMLIFrameElement).getAttribute(
    "srcdoc",
  ) ?? "";
const pick = (name: string) =>
  fireEvent.click(within(panel()).getByRole("radio", { name }));
const apply = () =>
  fireEvent.click(
    within(panel()).getByRole("button", { name: "Apply Template" }),
  );

describe("the template panel", () => {
  it("lists every template with its description and names the current one", () => {
    shell(following("essential"));
    for (const template of TEMPLATES) {
      const radio = within(panel()).getByRole("radio", {
        name: template.name,
      });
      expect(radio.getAttribute("aria-describedby")).toBeTruthy();
      expect(within(panel()).getByText(template.description)).toBeTruthy();
    }
    expect(
      within(panel()).getByText("Current template: Essential."),
    ).toBeTruthy();
  });

  it("says custom for a site edited by hand", () => {
    shell(following("essential"));
    const edited = setRadius(following("essential"), "none");
    if (!edited.ok) throw new Error(edited.reason);
    document.body.innerHTML = "";
    shell(edited.spec);
    expect(within(panel()).getByText(/Current template: custom/)).toBeTruthy();
  });

  it("switches at once when nothing was changed by hand, and the preview follows", () => {
    shell(following("essential"));
    const before = srcdoc();
    pick("Heritage");
    apply();
    expect(status()).toContain("Template Heritage applied");
    expect(
      within(panel()).getByText("Current template: Heritage."),
    ).toBeTruthy();
    expect(srcdoc()).not.toBe(before);
    expect(srcdoc()).toContain(findTemplate("heritage")!.tokens.colors.primary);
  });

  it("does nothing until a template is chosen", () => {
    shell(following("essential"));
    const before = srcdoc();
    apply();
    expect(srcdoc()).toBe(before);
    expect(status()).not.toContain("applied");
  });

  it("says so when the site already uses the template", () => {
    shell(following("essential"));
    pick("Essential");
    apply();
    expect(status()).toBe(UI.template.already("Essential"));
  });

  it("offers to keep colours and fonts only when they are the person's", () => {
    shell(following("essential"));
    expect(within(panel()).queryByRole("checkbox")).toBeNull();
    document.body.innerHTML = "";
    const own = setColor(following("essential"), "primary", "#7c3aed");
    if (!own.ok) throw new Error(own.reason);
    shell(own.spec);
    expect(
      within(panel()).getByRole("checkbox", { name: /Keep my colours/ }),
    ).toBeTruthy();
  });

  it("asks before replacing a setting changed by hand, and Cancel changes nothing", () => {
    const edited = setRadius(following("essential"), "none");
    if (!edited.ok) throw new Error(edited.reason);
    shell(edited.spec);
    const before = srcdoc();
    pick("Heritage");
    apply();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("corner radius");
    expect(alert.textContent).toContain("Your content stays");
    expect(srcdoc()).toBe(before);
    fireEvent.click(within(panel()).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(srcdoc()).toBe(before);
    expect(status()).toBe(UI.template.cancelled);
  });

  it("applies after Replace My Settings", () => {
    const edited = setRadius(following("essential"), "none");
    if (!edited.ok) throw new Error(edited.reason);
    shell(edited.spec);
    pick("Heritage");
    apply();
    fireEvent.click(
      within(panel()).getByRole("button", { name: "Replace My Settings" }),
    );
    expect(
      within(panel()).getByText("Current template: Heritage."),
    ).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("asks again after another template is picked", () => {
    const edited = setRadius(following("essential"), "none");
    if (!edited.ok) throw new Error(edited.reason);
    shell(edited.spec);
    pick("Heritage");
    apply();
    pick("Friendly");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      within(panel()).getByRole("button", { name: "Apply Template" }),
    ).toBeTruthy();
  });

  it("writes every button in Title Case", () => {
    for (const label of [
      UI.template.apply,
      UI.template.confirmYes,
      UI.template.confirmNo,
    ]) {
      expect(label).toBe(
        label
          .split(" ")
          .map((word, i) =>
            i > 0 && /^(in|on|of|to|for|and|a|the|with|at|by|from)$/.test(word)
              ? word
              : word[0]!.toUpperCase() + word.slice(1),
          )
          .join(" "),
      );
    }
  });

  it("has no accessibility violations, with and without the question", async () => {
    const edited = setRadius(following("essential"), "none");
    if (!edited.ok) throw new Error(edited.reason);
    shell(edited.spec);
    await expectNoA11yViolations(panel());
    pick("Heritage");
    apply();
    await expectNoA11yViolations(panel());
  });
});

describe("a switch is a version", () => {
  it("is saved as a new version with the template in the spec, content unchanged", async () => {
    const calls: SaveRequest[] = [];
    const host: SaveHost = {
      siteId: following("essential").meta.id,
      version: 3,
      drafts: null,
      save: async (request) => {
        calls.push(request);
        return { ok: true, version: request.baseVersion + 1 };
      },
    };
    const start = following("essential");
    render(
      <EditorShell spec={start} sectionCss={sectionCss} saveHost={host} />,
    );
    pick("Heritage");
    apply();
    fireEvent.change(
      screen.getByRole("textbox", { name: UI.save.summaryLabel }),
      { target: { value: "Switched to Heritage" } },
    );
    fireEvent.click(screen.getByRole("button", { name: UI.save.saveVersion }));
    await waitFor(() => expect(calls).toHaveLength(1));
    const saved = calls[0]!;
    expect(saved.baseVersion).toBe(3);
    expect(saved.spec.design.template).toBe("heritage");
    expect(
      saved.spec.pages.map((page) => page.sections.map((s) => s.content)),
    ).toEqual(start.pages.map((page) => page.sections.map((s) => s.content)));
  });

  it("can be undone", () => {
    shell(following("essential"));
    pick("Heritage");
    apply();
    fireEvent.click(screen.getByRole("button", { name: UI.save.undo }));
    expect(
      within(panel()).getByText("Current template: Essential."),
    ).toBeTruthy();
  });
});
