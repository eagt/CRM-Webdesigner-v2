import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AddPagePanel } from "@/editor/AddPagePanel";
import { BlogPanel } from "@/editor/BlogPanel";
import { DesignMdPanel } from "@/editor/DesignMdPanel";
import { EditorShell } from "@/editor/EditorShell";
import { FontUploadPanel } from "@/editor/FontUploadPanel";
import { GalleryPanel } from "@/editor/GalleryPanel";
import { HeaderStylePanel } from "@/editor/HeaderStylePanel";
import { LogoPanel } from "@/editor/LogoPanel";
import type { MediaEnv } from "@/editor/media-types";
import {
  NavigationPanel,
  OnePageToggle,
  StickyHeaderToggle,
} from "@/editor/NavigationPanel";
import { SectionStylePanel } from "@/editor/SectionStylePanel";
import { SeoPanel } from "@/editor/SeoPanel";
import { SiteLinks } from "@/editor/SiteLinks";
import { TemplatePanel } from "@/editor/TemplatePanel";
import { TextBoxPanel } from "@/editor/TextBoxPanel";
import { TextStylePanel } from "@/editor/TextStylePanel";
import { TokenPanel } from "@/editor/TokenPanel";
import oldStyles from "@/editor/editor.module.css";
import { readSectionCss } from "@/renderer/section-css";
import type { SiteSpec } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";
import { choose, expectNoOldClasses, isChecked, slot } from "../helpers/shadcn";

// UI4.7c: the editor's style panels, navigation, SEO, blog, gallery, logo,
// template, DESIGN.md, font upload, header style, text style and box, token
// panel, Add a Page, the site links and the preview pane are shadcn parts. The
// old CSS-module classes are gone from them; the behaviour is covered by each
// panel's own tests (token-panel, navigation-seo, blog-panel, ...).

const studio = fixtureSpec("valid-studio");
const restaurant = fixtureSpec("valid-restaurant");
const noop = () => {};
const media = (spec: SiteSpec): MediaEnv => ({
  library: spec.mediaLibrary,
  host: null,
  newId: () => "img_new",
  updateItem: () => true,
});

/** Every select is a shadcn Select; no native control is left but the listed kinds. */
function expectShadcnControls(container: HTMLElement) {
  expect(container.querySelectorAll("select")).toHaveLength(0);
  for (const trigger of container.querySelectorAll("[role=combobox]"))
    expect(slot(trigger)).toBe("select-trigger");
  for (const box of container.querySelectorAll("[role=checkbox]"))
    expect(slot(box)).toBe("checkbox");
  for (const button of container.querySelectorAll("button:not([role])"))
    expect(slot(button), button.textContent ?? "").toBe("button");
  // Left native on purpose: the width slider, the colour swatch, the hidden
  // file input behind an upload button, and the shadcn parts' own form fields.
  const own = (node: Element) =>
    ["range", "color"].includes(node.getAttribute("type") ?? "") ||
    node.getAttribute("aria-hidden") === "true" ||
    node.classList.contains("sr-only") ||
    (slot(node) ?? "").startsWith("select-");
  for (const field of container.querySelectorAll("input, textarea"))
    if (!own(field)) expect(["input", "textarea"]).toContain(slot(field));
  for (const set of container.querySelectorAll("fieldset"))
    expect(slot(set)).toBe("field-set");
}

async function expectMigrated(container: HTMLElement) {
  expectShadcnControls(container);
  expectNoOldClasses(container, oldStyles);
  await expectNoA11yViolations(container);
}

describe("UI4.7c: the editor's other panels on the shadcn components", () => {
  it("TokenPanel: Selects, a Checkbox, colour fields and Buttons", async () => {
    const onSpec = vi.fn();
    const { container } = render(
      <TokenPanel spec={studio} onSpec={onSpec} announce={noop} />,
    );
    expect(slot(screen.getByRole("combobox", { name: "Corners" }))).toBe(
      "select-trigger",
    );
    await choose("Corners", "Pill");
    expect(onSpec).toHaveBeenCalled();
    expect(
      slot(screen.getByRole("checkbox", { name: /grow with the screen/ })),
    ).toBe("checkbox");
    await expectMigrated(container);
  });

  it("SectionStylePanel and HeaderStylePanel: fonts and sizes are Selects", async () => {
    const onStyle = vi.fn();
    const section = render(
      <SectionStylePanel
        sectionLabel="Top banner"
        style={undefined}
        siteColors={studio.design.tokens.colors}
        onStyle={onStyle}
      />,
    );
    await choose("Heading font", "Lora");
    expect(onStyle).toHaveBeenLastCalledWith({
      headingFont: { family: "Lora", source: "google" },
    });
    await choose("Heading size", "4xl");
    expect(onStyle).toHaveBeenLastCalledWith({ headingSize: "4xl" });
    await expectMigrated(section.container);
    section.unmount();

    const onHeader = vi.fn();
    const header = render(
      <HeaderStylePanel spec={studio} onStyle={onHeader} />,
    );
    await choose("Navbar height", "Tall");
    expect(onHeader).toHaveBeenLastCalledWith({ height: "tall" });
    await expectMigrated(header.container);
  });

  it("TextStylePanel and TextBoxPanel: a Checkbox and Selects", async () => {
    const onPatch = vi.fn();
    const style = render(
      <TextStylePanel
        target={{
          sectionId: "s",
          path: "heading",
          start: 0,
          end: 5,
          text: "Hello",
        }}
        runs={[]}
        textLength={5}
        siteColors={studio.design.tokens.colors}
        onPatch={onPatch}
      />,
    );
    const bold = screen.getByRole("checkbox", { name: "Bold" });
    expect(isChecked(bold)).toBe(false);
    fireEvent.click(bold);
    expect(onPatch).toHaveBeenLastCalledWith({ bold: true });
    await expectMigrated(style.container);
    style.unmount();

    const onBox = vi.fn();
    const box = render(<TextBoxPanel box={undefined} onPatch={onBox} />);
    await choose("Space above the selected text", "32 px");
    expect(onBox).toHaveBeenLastCalledWith({ above: 32 });
    await expectMigrated(box.container);
  });

  it("NavigationPanel and its two boxes: Inputs, Selects, Checkboxes and Buttons", async () => {
    const nav = render(
      <NavigationPanel spec={studio} onSpec={noop} announce={noop} />,
    );
    const header = screen.getByRole("group", { name: "Navbar links" });
    expect(slot(header)).toBe("field-set");
    expect(
      slot(within(header).getAllByRole("combobox", { name: /goes to/i })[0]!),
    ).toBe("select-trigger");
    await expectMigrated(nav.container);
    nav.unmount();

    const toggles = render(
      <>
        <OnePageToggle spec={studio} onSpec={noop} announce={noop} />
        <StickyHeaderToggle spec={studio} onSpec={noop} announce={noop} />
      </>,
    );
    expect(screen.getAllByRole("checkbox").map(slot)).toEqual([
      "checkbox",
      "checkbox",
    ]);
    await expectMigrated(toggles.container);
  });

  it("SeoPanel, GalleryPanel and BlogPanel with an open post", async () => {
    const seo = render(
      <SeoPanel
        spec={studio}
        pageId={studio.pages[0]!.id}
        onSpec={noop}
        announce={noop}
        media={media(studio)}
      />,
    );
    expect(
      slot(screen.getByRole("checkbox", { name: /search engines/i })),
    ).toBe("checkbox");
    await expectMigrated(seo.container);
    seo.unmount();

    const gallery = render(
      <GalleryPanel
        spec={studio}
        galleryId={studio.galleries[0]!.id}
        canRemove
        media={media(studio)}
        onSpec={noop}
        announce={noop}
      />,
    );
    await expectMigrated(gallery.container);
    gallery.unmount();

    const post = restaurant.blog.posts[0]!;
    const blog = render(
      <BlogPanel
        spec={restaurant}
        canRemove
        media={media(restaurant)}
        onSpec={noop}
        announce={noop}
        openId={post.id}
        onOpen={noop}
      />,
    );
    expect(slot(screen.getByRole("combobox", { name: "Status" }))).toBe(
      "select-trigger",
    );
    expect(slot(screen.getByRole("combobox", { name: "Category" }))).toBe(
      "select-trigger",
    );
    await expectMigrated(blog.container);
  });

  it("LogoPanel, TemplatePanel, DesignMdPanel and FontUploadPanel", async () => {
    const withLogo: SiteSpec = {
      ...studio,
      meta: { ...studio.meta, logo: studio.mediaLibrary[0]!.id },
    };
    const logo = render(
      <LogoPanel
        spec={withLogo}
        onSpec={noop}
        announce={noop}
        media={media(withLogo)}
      />,
    );
    expect(slot(screen.getByRole("combobox", { name: "Logo size" }))).toBe(
      "select-trigger",
    );
    await expectMigrated(logo.container);
    logo.unmount();

    const template = render(
      <TemplatePanel spec={restaurant} onSpec={noop} announce={noop} />,
    );
    const radios = screen.getAllByRole("radio");
    expect(radios.length).toBeGreaterThan(1);
    for (const radio of radios) expect(slot(radio)).toBe("radio");
    await expectMigrated(template.container);
    template.unmount();

    const designMd = render(
      <DesignMdPanel spec={restaurant} onSpec={noop} announce={noop} />,
    );
    await expectMigrated(designMd.container);
    designMd.unmount();

    const font = render(
      <FontUploadPanel
        spec={restaurant}
        upload={null}
        onSpec={noop}
        announce={noop}
      />,
    );
    expect(slot(screen.getByRole("combobox", { name: "Use for" }))).toBe(
      "select-trigger",
    );
    await expectMigrated(font.container);
  });

  it("AddPagePanel and SiteLinks", async () => {
    const add = render(<AddPagePanel spec={studio} onAdd={noop} />);
    fireEvent.click(screen.getByRole("button", { name: "Add a Page" }));
    await expectMigrated(add.container);
    add.unmount();

    const links = render(
      <main>
        <SiteLinks
          host={{ answersHref: "/answers" }}
          unsaved
          keepDraft={() => true}
          problem={null}
          onProblem={noop}
        />
      </main>,
    );
    const answers = screen.getByRole("link", { name: "Edit Answers" });
    expect(slot(answers)).toBe("button");
    await expectMigrated(links.container);
  });

  it("PreviewPane: the frame and its box are drawn without the old classes", () => {
    render(<EditorShell spec={studio} sectionCss={readSectionCss()} />);
    const frame = screen.getByTitle(/^Preview of the/);
    expectNoOldClasses(frame.parentElement!, oldStyles);
  });
});
