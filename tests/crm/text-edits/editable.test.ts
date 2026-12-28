import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  MAX_TEXT_EDIT_LENGTH,
  applyTextEdit,
  checkTextEdit,
  listEditableTexts,
} from "@/crm/text-edits/editable";
import { siteSpecSchema, type SiteSpec } from "@/spec";

// P11.5: which texts a client may change, and what a change may do. A client
// edits words only: never a link, an address, a media item, a toggle, a hidden
// section or the structure. The check is the wall; the screen only lists.

const studio = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
    "utf8",
  ),
) as SiteSpec;
const fresh = () => structuredClone(studio);

const texts = listEditableTexts(studio);
const find = (sectionId: string, path: string) =>
  texts.find((t) => t.sectionId === sectionId && t.path === path);

describe("listEditableTexts", () => {
  it("lists the words of a visible section, with their page, path and current text", () => {
    expect(find("sec_home_hero", "heading")).toMatchObject({
      pageId: "page_home",
      sectionType: "hero",
      text: "Design that gets remembered",
      multiline: false,
    });
    expect(find("sec_home_hero", "subheading")?.text).toBe(
      "Identity, web and packaging for ambitious teams.",
    );
  });

  it("reaches texts inside groups and lists, by the path the spec uses", () => {
    expect(find("sec_home_hero", "primaryButton.label")?.text).toBe(
      "See our services",
    );
    expect(find("sec_services_list", "items.0.title")?.text).toBe(
      "Brand identity",
    );
    expect(find("sec_services_list", "items.1.description")?.text).toBe(
      "Fast, accessible, easy to edit.",
    );
    expect(find("sec_contact_form", "hours.1.time")?.text).toBe("9am to 1pm");
  });

  it("marks long texts as multiline", () => {
    expect(find("sec_services_faq", "items.1.answer")?.multiline).toBe(true);
    expect(find("sec_contact_form", "address")?.multiline).toBe(true);
  });

  it("never lists a link, an email, a phone number, a media or form reference or a button target", () => {
    const paths = texts.map((t) => `${t.sectionId}:${t.path}`);
    expect(paths).not.toContain("sec_contact_form:email");
    expect(paths).not.toContain("sec_contact_form:phone");
    expect(paths).not.toContain("sec_contact_form:formId");
    expect(paths).not.toContain("sec_home_hero:visual");
    expect(paths).not.toContain("sec_home_footer:logo");
    expect(texts.some((t) => /target|pageId|anchorId|href/.test(t.path))).toBe(
      false,
    );
  });

  it("leaves out a section that is not visible", () => {
    expect(texts.some((t) => t.sectionId === "sec_contact_footer")).toBe(false);
  });

  it("leaves out a text whose words carry their own styling", () => {
    const spec = fresh();
    const hero = spec.pages[0]!.sections[0]!;
    hero.textStyles = { heading: [{ start: 0, end: 6, bold: true }] };
    const list = listEditableTexts(spec);
    expect(
      list.some((t) => t.sectionId === hero.id && t.path === "heading"),
    ).toBe(false);
    expect(
      list.some((t) => t.sectionId === hero.id && t.path === "subheading"),
    ).toBe(true);
  });

  it("gives each text a label a person can read", () => {
    expect(find("sec_home_hero", "heading")?.label).toBe("Heading");
    expect(find("sec_services_list", "items.1.title")?.label).toBe(
      "Service 2 › Title",
    );
  });
});

describe("checkTextEdit", () => {
  const edit = (over: Partial<Parameters<typeof checkTextEdit>[1]> = {}) => ({
    sectionId: "sec_home_hero",
    path: "heading",
    text: "A new heading",
    ...over,
  });

  it("accepts new words for an editable text and returns the words it replaces", () => {
    expect(checkTextEdit(studio, edit())).toEqual({
      ok: true,
      before: "Design that gets remembered",
      after: "A new heading",
    });
  });

  it("trims the ends and keeps a paragraph break in a long text", () => {
    expect(checkTextEdit(studio, edit({ text: "  Hello  " }))).toMatchObject({
      ok: true,
      after: "Hello",
    });
    expect(
      checkTextEdit(
        studio,
        edit({
          sectionId: "sec_services_faq",
          path: "items.1.answer",
          text: "One.\n\nTwo.",
        }),
      ),
    ).toMatchObject({ ok: true, after: "One.\n\nTwo." });
  });

  it("refuses a line break in a one-line text and control characters anywhere", () => {
    expect(checkTextEdit(studio, edit({ text: "a\nb" }))).toEqual({
      ok: false,
      code: "invalid_text",
    });
    expect(checkTextEdit(studio, edit({ text: "a\u0000b" }))).toEqual({
      ok: false,
      code: "invalid_text",
    });
  });

  it("refuses an empty text (that would delete content) and a text that is too long", () => {
    expect(checkTextEdit(studio, edit({ text: "   " }))).toEqual({
      ok: false,
      code: "empty",
    });
    expect(
      checkTextEdit(
        studio,
        edit({ text: "x".repeat(MAX_TEXT_EDIT_LENGTH + 1) }),
      ),
    ).toEqual({ ok: false, code: "too_long" });
  });

  it("refuses words that are the same as now", () => {
    expect(
      checkTextEdit(studio, edit({ text: "Design that gets remembered" })),
    ).toEqual({ ok: false, code: "unchanged" });
  });

  it("refuses everything that is not an editable text", () => {
    const refused = (sectionId: string, path: string) =>
      checkTextEdit(studio, edit({ sectionId, path }));
    expect(refused("sec_contact_form", "email")).toEqual({
      ok: false,
      code: "not_editable",
    });
    expect(refused("sec_home_hero", "visual")).toEqual({
      ok: false,
      code: "not_editable",
    });
    expect(refused("sec_home_hero", "primaryButton.target.pageId")).toEqual({
      ok: false,
      code: "not_editable",
    });
    expect(refused("sec_home_hero", "style.background")).toEqual({
      ok: false,
      code: "not_editable",
    });
    expect(refused("sec_home_hero", "items.0.title")).toEqual({
      ok: false,
      code: "not_editable",
    });
    expect(refused("sec_home_hero", "__proto__")).toEqual({
      ok: false,
      code: "not_editable",
    });
  });

  it("refuses a hidden section and a section that does not exist", () => {
    expect(
      checkTextEdit(
        studio,
        edit({ sectionId: "sec_contact_footer", path: "copyright" }),
      ),
    ).toEqual({ ok: false, code: "not_editable" });
    expect(checkTextEdit(studio, edit({ sectionId: "nope" }))).toEqual({
      ok: false,
      code: "not_editable",
    });
  });
});

describe("applyTextEdit", () => {
  it("changes that one string and nothing else, and the result is still a valid spec", () => {
    const next = applyTextEdit(studio, {
      sectionId: "sec_services_list",
      path: "items.1.title",
      text: "Web sites",
    });
    expect(siteSpecSchema.safeParse(next).success).toBe(true);
    const expected = fresh();
    const section = expected.pages[1]!.sections[0]!;
    (section.content as { items: { title: string }[] }).items[1]!.title =
      "Web sites";
    expect(next).toEqual(expected);
  });

  it("does not change the spec it was given", () => {
    const spec = fresh();
    applyTextEdit(spec, {
      sectionId: "sec_home_hero",
      path: "heading",
      text: "Changed",
    });
    expect(spec).toEqual(studio);
  });

  it("throws for an edit that checkTextEdit refuses", () => {
    expect(() =>
      applyTextEdit(studio, {
        sectionId: "sec_contact_form",
        path: "email",
        text: "x@y.example",
      }),
    ).toThrow();
  });
});
