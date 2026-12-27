import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CommentThread } from "@/crm/review/comments";
import { CommentCard } from "@/editor/CommentCard";
import { CommitField } from "@/editor/CommitField";
import { ContentForm } from "@/editor/ContentForm";
import type { Field } from "@/editor/content-form";
import { MediaField } from "@/editor/MediaField";
import type { MediaEnv } from "@/editor/media-types";
import type { SectionEntry } from "@/editor/outline";
import { SectionList } from "@/editor/SectionList";
import { VariantPicker } from "@/editor/VariantPicker";
import oldStyles from "@/editor/editor.module.css";
import { expectNoA11yViolations } from "../helpers/axe";
import { choose, expectNoOldClasses, isChecked, slot } from "../helpers/shadcn";

// UI4.7b: the editor's content and media forms are shadcn parts. The old
// CSS-module classes are gone from them; the behaviour is covered by the other
// editor tests (copy-edit, section-edit, media-picker, ...).

const text = (over: Partial<Extract<Field, { kind: "text" }>> = {}): Field => ({
  kind: "text",
  key: "heading",
  label: "Heading",
  required: true,
  multiline: false,
  input: "text",
  ...over,
});

const fields: Field[] = [
  text(),
  text({ key: "body", label: "Body", required: false, multiline: true }),
  { kind: "toggle", key: "wide", label: "Wide layout", required: false },
  { kind: "page", key: "link", label: "Goes to", required: false },
  {
    kind: "group",
    key: "cta",
    label: "Call to action",
    required: false,
    fields: [text({ key: "label", label: "Label", required: false })],
  },
  {
    kind: "list",
    key: "items",
    label: "Items",
    required: false,
    min: 1,
    itemName: "Item",
    item: text({ key: "", label: "Item", required: false }),
  },
  {
    kind: "choice",
    key: "shape",
    label: "Shape",
    required: false,
    discriminator: "kind",
    options: [
      { value: "round", label: "Round", fields: [] },
      { value: "square", label: "Square", fields: [] },
    ],
  },
];

const value = {
  heading: "Hello",
  body: "",
  wide: false,
  link: "p1",
  cta: { label: "Go" },
  items: ["One"],
  shape: { kind: "round" },
};

const library = [
  {
    id: "img_a",
    kind: "image" as const,
    url: "https://x.test/a.jpg",
    alt: "A picture",
    width: 100,
    height: 50,
  },
];
const env: MediaEnv = {
  library,
  host: null,
  newId: () => "img_new",
  updateItem: () => true,
};

const context = { pages: [{ id: "p1", title: "Home" }] } as never;

const form = (over: Partial<Parameters<typeof ContentForm>[0]> = {}) =>
  render(
    <ContentForm
      fields={fields}
      value={value}
      context={context}
      errors={new Map()}
      onChange={() => {}}
      announce={() => {}}
      {...over}
    />,
  );

describe("UI4.7b: editor content and media forms on the shadcn components", () => {
  it("ContentForm: Inputs, a Textarea, a Checkbox and a Select, with Labels", async () => {
    const onChange = vi.fn();
    const { container } = form({ onChange });
    const heading = screen.getByLabelText(/Heading/);
    expect(slot(heading)).toBe("input");
    expect(heading.getAttribute("aria-required")).toBe("true");
    expect(slot(screen.getByLabelText("Body"))).toBe("textarea");
    const wide = screen.getByRole("checkbox", { name: "Wide layout" });
    expect(slot(wide)).toBe("checkbox");
    expect(isChecked(wide)).toBe(false);
    fireEvent.click(wide);
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ wide: true }),
    );
    const link = screen.getByRole("combobox", { name: "Goes to" });
    expect(slot(link)).toBe("select-trigger");
    await choose("Goes to", "Home");
    expect(onChange).toHaveBeenCalled();
    // Groups are field sets with a legend.
    const group = screen.getByRole("group", { name: "Call to action" });
    expect(slot(group)).toBe("field-set");
    expect(slot(group.querySelector("legend"))).toBe("field-legend");
    // Add and Remove are Buttons.
    expect(slot(screen.getByRole("button", { name: /Add Another Item/ }))).toBe(
      "button",
    );
    expect(slot(screen.getByRole("button", { name: /^Remove Item 1/ }))).toBe(
      "button",
    );
    expectNoOldClasses(container, oldStyles);
    await expectNoA11yViolations(container);
  });

  it("ContentForm: a choice is a Select; the problem is tied to the field without a role", async () => {
    const onChange = vi.fn();
    const { container } = form({
      onChange,
      errors: new Map([["heading", ["Write a heading."]]]),
    });
    const heading = screen.getByLabelText(/Heading/);
    expect(heading.getAttribute("aria-invalid")).toBe("true");
    const problem = screen.getByText("Write a heading.");
    expect(heading.getAttribute("aria-describedby")).toContain(problem.id);
    expect(problem.getAttribute("role")).toBeNull();
    expect(slot(problem)).toBe("field-error");
    expect(slot(screen.getByRole("combobox", { name: "Link to" }))).toBe(
      "select-trigger",
    );
    await choose("Link to", "Square");
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        shape: expect.objectContaining({ kind: "square" }),
      }),
    );
    expectNoOldClasses(container, oldStyles);
  });

  it("ContentForm: the blocks kind is a controlled Select that Add Block reads", async () => {
    const onChange = vi.fn();
    const blocks: Field[] = [
      {
        kind: "blocks",
        key: "blocks",
        label: "Blocks",
        required: false,
        discriminator: "kind",
        min: 0,
        options: [
          { value: "text", label: "Text", fields: [] },
          { value: "image", label: "Image", fields: [] },
        ],
      },
    ];
    const { container } = form({
      fields: blocks,
      value: { blocks: [] },
      onChange,
    });
    await choose("Kind of block to add", "Image");
    fireEvent.click(screen.getByRole("button", { name: "Add Block" }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        blocks: [expect.objectContaining({ kind: "image" })],
      }),
    );
    expectNoOldClasses(container, oldStyles);
  });

  it("ContentForm: the summary of problems is a destructive Alert that is not live", () => {
    form({ errors: new Map([["heading", ["Write a heading."]]]) });
    const alert = document.querySelector('[data-slot="alert"]');
    expect(alert).not.toBeNull();
    expect(alert!.getAttribute("role")).toBeNull();
  });

  it("CommitField: an Input or a Textarea with its Label; a refusal is a field error", () => {
    const { container, rerender } = render(
      <CommitField label="Title" value="A" onCommit={() => "Too short."} />,
    );
    const box = screen.getByLabelText("Title");
    expect(slot(box)).toBe("input");
    fireEvent.change(box, { target: { value: "AB" } });
    const problem = screen.getByText("Too short.");
    expect(slot(problem)).toBe("field-error");
    expect(problem.getAttribute("role")).toBeNull();
    expect(box.getAttribute("aria-describedby")).toContain(problem.id);
    rerender(
      <CommitField
        label="Notes"
        value="A"
        multiline
        help="Say more."
        onCommit={() => null}
      />,
    );
    expect(slot(screen.getByLabelText("Notes"))).toBe("textarea");
    expect(slot(screen.getByText("Say more."))).toBe("field-description");
    expectNoOldClasses(container, oldStyles);
  });

  it("VariantPicker: a Select named by its label", async () => {
    const section = {
      id: "s1",
      type: "hero",
      label: "Top banner",
      hint: null,
      visible: true,
      drawn: true,
    } as SectionEntry;
    const onChange = vi.fn();
    const { container } = render(
      <VariantPicker section={section} variant="split" onChange={onChange} />,
    );
    expect(
      slot(screen.getByRole("combobox", { name: "Layout of Top banner" })),
    ).toBe("select-trigger");
    await act(async () => {
      fireEvent.click(
        screen.getByRole("combobox", { name: "Layout of Top banner" }),
      );
    });
    const options = screen.getAllByRole("option", { hidden: true });
    const other = options.find(
      (o) => o.getAttribute("aria-selected") !== "true",
    );
    await act(async () => {
      fireEvent.click(other!);
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expectNoOldClasses(container, oldStyles);
  });

  it("SectionList: a Button each, Badges, and Buttons that keep focus when unavailable", () => {
    const sections: SectionEntry[] = [
      {
        id: "a",
        type: "hero",
        label: "Top banner",
        hint: "Hi",
        visible: false,
        drawn: true,
      },
      {
        id: "b",
        type: "about",
        label: "About",
        hint: null,
        visible: true,
        drawn: false,
      },
    ];
    const onMove = vi.fn();
    const { container } = render(
      <SectionList
        sections={sections}
        selectedSectionId="a"
        onSelect={() => {}}
        canMove={(id, step) => !(id === "a" && step === -1)}
        onMove={onMove}
        onDrop={() => {}}
      />,
    );
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    const choose1 = within(rows[0]!).getAllByRole("button")[0]!;
    expect(slot(choose1)).toBe("button");
    expect(choose1.getAttribute("aria-current")).toBe("true");
    expect(slot(screen.getByText("Hidden on the live site"))).toBe("badge");
    expect(slot(screen.getByText("Not drawn yet"))).toBe("badge");
    const up = screen.getByRole("button", { name: /^Move up: Top banner/ });
    expect(slot(up)).toBe("button");
    expect(up.getAttribute("aria-disabled")).toBe("true");
    expect((up as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(up);
    expect(onMove).not.toHaveBeenCalled();
    expectNoOldClasses(container, oldStyles);
  });

  it("MediaField: Buttons, a Card picker with a Radio Group and an Input", async () => {
    const onPick = vi.fn();
    const { container } = render(
      <MediaField
        label="Visual"
        name="Visual"
        accepts="any"
        required={false}
        currentId="img_a"
        env={env}
        onPick={onPick}
        onClear={() => {}}
        announce={() => {}}
        problems={["Pick one."]}
        errorId="e"
      />,
    );
    const problem = screen.getByText("Pick one.");
    expect(slot(problem)).toBe("field-error");
    expect(problem.getAttribute("role")).toBeNull();
    const replace = screen.getByRole("button", { name: /Replace/ });
    expect(slot(replace)).toBe("button");
    fireEvent.click(replace);
    const picker = screen.getByRole("group", { name: /Visual/ });
    expect(slot(picker)).toBe("card");
    const radio = within(picker).getByRole("radio", { name: /A picture/ });
    expect(slot(radio)).toBe("radio");
    expect(isChecked(radio)).toBe(true);
    expect(slot(screen.getByRole("textbox", { name: /Video address/ }))).toBe(
      "input",
    );
    expectNoOldClasses(container, oldStyles);
    await expectNoA11yViolations(container);
  });

  it("CommentCard: a Card dialog with Buttons; a failure is an Alert", async () => {
    const thread = {
      id: "c1",
      body: "Fix this",
      createdAt: "2026-12-01T10:00:00Z",
      authorRole: "client",
      sectionId: "s1",
      quote: "some words",
      replies: [],
    } as unknown as CommentThread;
    const actions = {
      reply: vi.fn(async () => ({ ok: false })),
      resolve: vi.fn(async () => ({ ok: false })),
    };
    const { container } = render(
      <CommentCard
        thread={thread}
        number={1}
        companyId="co"
        actions={actions}
        sectionGone={false}
        sentReplies={[]}
        onReplied={() => {}}
        onResolved={() => {}}
        onClose={() => {}}
      />,
    );
    const card = screen.getByRole("dialog");
    expect(slot(card)).toBe("card");
    for (const name of ["Resolve", "Reply", "Cancel"]) {
      expect(slot(screen.getByRole("button", { name }))).toBe("button");
    }
    fireEvent.click(screen.getByRole("button", { name: "Reply" }));
    expect(slot(screen.getByLabelText(/Reply/))).toBe("textarea");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
    });
    const alert = screen.getByRole("alert");
    expect(slot(alert)).toBe("alert");
    expectNoOldClasses(container, oldStyles);
  });
});
