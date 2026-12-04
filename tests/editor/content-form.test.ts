import { describe, expect, it } from "vitest";
import {
  blankValue,
  blockBlank,
  choiceBlank,
  fieldsFor,
  getAt,
  issueText,
  pathKey,
  pruneContent,
  setAt,
  type Field,
} from "@/editor/content-form";
import { implementedSectionTypes } from "@/sections";
import { sectionRefs, sectionTypes, type Section } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";

// P4.3: the form of a section type is read from its Zod content schema.

const find = (fields: Field[], key: string) =>
  fields.find((field) => field.key === key);
const kinds = (fields: Field[]) =>
  Object.fromEntries(fields.map((f) => [f.key, f.kind]));
const context = { pages: [{ id: "page_home", title: "Home" }] };

describe("fieldsFor", () => {
  it.each(implementedSectionTypes)(
    "%s (a type with a component) has a form",
    (type) => {
      expect(fieldsFor(type).length).toBeGreaterThan(0);
    },
  );

  it("custom: the blocks are a list of blocks, each of a fixed kind (P8.3b)", () => {
    const [blocks, ...rest] = fieldsFor("custom");
    expect(rest).toEqual([]);
    if (blocks?.kind !== "blocks") throw new Error("not blocks");
    expect(blocks.key).toBe("blocks");
    expect(blocks.options.map((o) => [o.value, o.label])).toEqual([
      ["heading", "Heading"],
      ["text", "Text"],
      ["image", "Image"],
      ["button", "Button"],
      ["columns", "Columns"],
    ]);
    const option = (value: string) =>
      blocks.options.find((o) => o.value === value)!.fields;
    expect(kinds(option("heading"))).toEqual({ heading: "text" });
    expect(find(option("text"), "body")).toMatchObject({ multiline: true });
    expect(find(option("image"), "image")).toMatchObject({
      kind: "reference",
      refers: "media",
      accepts: "image",
      required: true,
    });
    expect(kinds(option("button"))).toEqual({
      label: "text",
      target: "choice",
    });
    const columns = find(option("columns"), "columns");
    if (columns?.kind !== "list") throw new Error("not a list");
    expect([columns.min, columns.max, columns.itemName]).toEqual([
      2,
      3,
      "Column",
    ]);
    if (columns.item.kind !== "group") throw new Error("not a group");
    const inner = find(columns.item.fields, "blocks");
    if (inner?.kind !== "blocks") throw new Error("not blocks");
    // One level of columns: a column holds every kind but columns.
    expect(inner.options.map((o) => o.value)).toEqual([
      "heading",
      "text",
      "image",
      "button",
    ]);
  });

  it("a new block has its kind and its required fields", () => {
    const [blocks] = fieldsFor("custom");
    if (blocks?.kind !== "blocks") throw new Error("not blocks");
    expect(blockBlank(blocks, "heading", context)).toEqual({
      kind: "heading",
      heading: "",
    });
    expect(blockBlank(blocks, "image", context)).toEqual({ kind: "image" });
    expect(blockBlank(blocks, "button", context)).toEqual({
      kind: "button",
      label: "",
      target: { kind: "page", pageId: "page_home" },
    });
    expect(blockBlank(blocks, "columns", context)).toEqual({
      kind: "columns",
      columns: [
        { blocks: [{ kind: "heading", heading: "" }] },
        { blocks: [{ kind: "heading", heading: "" }] },
      ],
    });
  });

  it("prunes inside blocks and keeps their kind", () => {
    const fields = fieldsFor("custom");
    const content = {
      blocks: [
        { kind: "text", body: "Hi" },
        {
          kind: "button",
          label: "Go",
          target: { kind: "external", url: "https://example.com", pageId: "x" },
        },
      ],
    };
    expect(pruneContent(fields, content)).toEqual({
      blocks: [
        { kind: "text", body: "Hi" },
        {
          kind: "button",
          label: "Go",
          target: { kind: "external", url: "https://example.com", pageId: "x" },
        },
      ],
    });
  });

  it("is read for every type of the spec, and none is empty", () => {
    // The blog's post list was a placeholder with no content until P8.4a.
    const empty = sectionTypes.filter((type) => fieldsFor(type).length === 0);
    expect(empty).toEqual([]);
    expect(fieldsFor("blogPost").map((f) => f.key)).toEqual([
      "heading",
      "intro",
    ]);
  });

  it("hero: text, long text, two optional buttons and a media reference, in schema order", () => {
    const fields = fieldsFor("hero");
    expect(fields.map((f) => f.key)).toEqual([
      "heading",
      "subheading",
      "primaryButton",
      "secondaryButton",
      "visual",
    ]);
    expect(kinds(fields)).toEqual({
      heading: "text",
      subheading: "text",
      primaryButton: "group",
      secondaryButton: "group",
      visual: "reference",
    });
    expect(find(fields, "heading")).toMatchObject({
      required: true,
      multiline: false,
      label: "Heading",
    });
    expect(find(fields, "subheading")).toMatchObject({ required: false });
    expect(find(fields, "primaryButton")).toMatchObject({ required: false });
    expect(find(fields, "visual")).toMatchObject({ refers: "media" });
  });

  it("a button is a label and a choice of three targets", () => {
    const button = find(fieldsFor("hero"), "primaryButton");
    if (button?.kind !== "group") throw new Error("not a group");
    expect(button.fields.map((f) => f.key)).toEqual(["label", "target"]);
    const target = find(button.fields, "target");
    if (target?.kind !== "choice") throw new Error("not a choice");
    expect(target.discriminator).toBe("kind");
    expect(target.options.map((o) => o.value)).toEqual([
      "page",
      "external",
      "anchor",
    ]);
    expect(kinds(target.options[0].fields)).toEqual({ pageId: "page" });
    expect(target.options[1].fields[0]).toMatchObject({
      key: "url",
      input: "url",
    });
    expect(kinds(target.options[2].fields)).toEqual({ anchorId: "text" });
  });

  it("the call to action's main button is required", () => {
    expect(find(fieldsFor("cta"), "primaryButton")).toMatchObject({
      required: true,
    });
    expect(find(fieldsFor("cta"), "secondaryButton")).toMatchObject({
      required: false,
    });
  });

  it("a list takes its minimum and the name of an entry", () => {
    const items = find(fieldsFor("services"), "items");
    expect(items).toMatchObject({
      kind: "list",
      required: true,
      min: 1,
      itemName: "Service",
    });
    const hours = find(fieldsFor("contact"), "hours");
    expect(hours).toMatchObject({
      kind: "list",
      required: false,
      min: 0,
      itemName: "Opening hours",
    });
  });

  it("a list of plain texts has a text entry (the plan's features)", () => {
    const plans = find(fieldsFor("pricing"), "plans");
    if (plans?.kind !== "list" || plans.item.kind !== "group") {
      throw new Error("plans is a list of groups");
    }
    const features = find(plans.item.fields, "features");
    expect(features).toMatchObject({ kind: "list", min: 0, required: true });
    if (features?.kind !== "list") throw new Error("not a list");
    expect(features.item.kind).toBe("text");
    expect(find(plans.item.fields, "highlighted")).toMatchObject({
      kind: "toggle",
      required: false,
    });
  });

  it("the contact section: input types from the schema, long address, references", () => {
    const fields = fieldsFor("contact");
    expect(find(fields, "email")).toMatchObject({ input: "email" });
    expect(find(fields, "phone")).toMatchObject({ input: "tel" });
    expect(find(fields, "address")).toMatchObject({ multiline: true });
    expect(find(fields, "formId")).toMatchObject({
      kind: "reference",
      refers: "form",
    });
  });

  it("is the same list each time (cached) and is never changed by a caller's reading", () => {
    expect(fieldsFor("about")).toBe(fieldsFor("about"));
  });

  // Every media, form and gallery field in every real section must come out as
  // a reference (never as a text box where someone could type an id).
  it("makes a reference of every field `sectionRefs` says holds an id", () => {
    /** The field at the end of a path of keys (list positions are skipped). */
    const leaf = (type: Section["type"], keys: string[]): Field | undefined => {
      let fields = fieldsFor(type);
      let field: Field | undefined;
      for (const key of keys) {
        field = find(fields, key);
        if (field?.kind === "list") field = field.item;
        fields = field?.kind === "group" ? field.fields : [];
      }
      return field;
    };
    const seen = new Set<string>();
    for (const name of ["valid-studio", "valid-restaurant", "valid-small"]) {
      const spec = fixtureSpec(name);
      for (const section of spec.pages.flatMap((p) => p.sections)) {
        for (const ref of sectionRefs(section as Section)) {
          if (ref.kind === "page") continue;
          const keys = ref.path
            .slice(1)
            .filter((step): step is string => typeof step === "string");
          const where = `${section.type}.${keys.join(".")}`;
          const field = leaf(section.type, keys);
          expect(field?.kind, where).toBe("reference");
          // The slot's accepted kind matches the one the spec checks.
          if (ref.kind === "media" && field?.kind === "reference") {
            expect(field.accepts, where).toBe(ref.accepts);
          }
          seen.add(where);
        }
      }
    }
    expect(seen.size).toBeGreaterThan(4);
  });
});

describe("paths", () => {
  const value = { items: [{ title: "a" }, { title: "b" }], heading: "h" };

  it("reads a path and gives undefined for a missing one", () => {
    expect(getAt(value, ["items", 1, "title"])).toBe("b");
    expect(getAt(value, ["items", 5, "title"])).toBeUndefined();
    expect(getAt(undefined, ["x"])).toBeUndefined();
  });

  it("sets a path on a copy and never changes the input", () => {
    const frozen = structuredClone(value);
    const next = setAt(value, ["items", 0, "title"], "z") as typeof value;
    expect(next.items[0].title).toBe("z");
    expect(next.items[1]).toBe(value.items[1]);
    expect(value).toEqual(frozen);
  });

  it("removes a key when set to undefined", () => {
    expect(setAt(value, ["heading"], undefined)).toEqual({
      items: value.items,
    });
  });

  it("writes a path key", () => {
    expect(pathKey(["items", 0, "title"])).toBe("items.0.title");
    expect(pathKey([])).toBe("");
  });
});

describe("blank values and pruning", () => {
  it("a new service has empty required texts only", () => {
    const items = find(fieldsFor("services"), "items")!;
    if (items.kind !== "list") throw new Error();
    expect(blankValue(items.item, context)).toEqual({
      title: "",
      description: "",
    });
  });

  it("a new button points at the first page", () => {
    const button = find(fieldsFor("hero"), "primaryButton")!;
    expect(blankValue(button, context)).toEqual({
      label: "",
      target: { kind: "page", pageId: "page_home" },
    });
  });

  it("a choice set to another option has that option's required fields", () => {
    const button = find(fieldsFor("hero"), "primaryButton")!;
    if (button.kind !== "group") throw new Error();
    const target = find(button.fields, "target")!;
    if (target.kind !== "choice") throw new Error();
    expect(choiceBlank(target, "external", context)).toEqual({
      kind: "external",
      url: "",
    });
  });

  it("leaves out a blank optional text and an empty optional list, keeps a blank required one", () => {
    const fields = fieldsFor("contact");
    expect(
      pruneContent(fields, {
        heading: "  ",
        intro: "",
        email: "a@b.co",
        hours: [],
      }),
    ).toEqual({ heading: "", email: "a@b.co" });
  });

  it("prunes inside entries and keeps text as typed", () => {
    const fields = fieldsFor("services");
    expect(
      pruneContent(fields, {
        heading: " Hi ",
        intro: "",
        items: [{ title: "a", description: "b", button: undefined }],
      }),
    ).toEqual({ heading: " Hi ", items: [{ title: "a", description: "b" }] });
  });

  it("does not change its input", () => {
    const input = { heading: "x", intro: "" };
    pruneContent(fieldsFor("services"), input);
    expect(input).toEqual({ heading: "x", intro: "" });
  });
});

describe("issueText", () => {
  it("says Required for a missing or empty text", () => {
    const base = { path: ["heading"], message: "x" };
    expect(issueText({ ...base, code: "invalid_type" })).toBe("Required");
    expect(
      issueText({ ...base, code: "too_small", origin: "string", minimum: 1 }),
    ).toBe("Required");
  });

  it("says how many entries a list needs", () => {
    expect(
      issueText({
        path: ["items"],
        message: "x",
        code: "too_small",
        origin: "array",
        minimum: 1,
      }),
    ).toBe("Add at least one.");
  });

  it("explains an email or a web address that does not fit", () => {
    expect(
      issueText({
        path: ["email"],
        message: "Invalid email address",
        code: "invalid_format",
        format: "email",
      }),
    ).toMatch(/email address such as/);
    expect(
      issueText({
        path: ["url"],
        message: "Invalid URL",
        code: "invalid_format",
        format: "url",
      }),
    ).toMatch(/http/);
  });

  it("keeps the schema's own message for a rule written for people", () => {
    expect(
      issueText({
        path: [],
        message:
          "Give a form, email, phone or address so people can get in touch",
        code: "custom",
      }),
    ).toMatch(/^Give a form/);
  });
});
