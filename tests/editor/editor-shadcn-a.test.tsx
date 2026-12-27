import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CommentThread } from "@/crm/review/comments";
import { CommentsStrip } from "@/editor/CommentsStrip";
import { DevicePicker } from "@/editor/DevicePicker";
import { FoldPanel } from "@/editor/FoldPanel";
import { Gate } from "@/editor/Gate";
import { NewerVersionNotice } from "@/editor/NewerVersionNotice";
import { PageList } from "@/editor/PageList";
import {
  DraftPrompt,
  SavePanel,
  UndoRedo,
  type SavePanelProps,
} from "@/editor/SavePanel";
import { SectionLibrary } from "@/editor/SectionLibrary";
import oldStyles from "@/editor/editor.module.css";
import { expectNoA11yViolations } from "../helpers/axe";
import { expectNoOldClasses, slot } from "../helpers/shadcn";

// UI4.7a: the editor's frame pieces (panel fold, gate, device picker, undo and
// redo, save, draft and newer-version notices, comments strip, page list and
// section library) are shadcn parts. The old CSS-module classes are gone from
// them; the behaviour is covered by the other editor tests.

const status = { kind: "clean", version: 3 } as const;
const saveProps = (over: Partial<SavePanelProps> = {}): SavePanelProps => ({
  status,
  draftNote: "none",
  canSave: true,
  summary: "",
  onSummary: () => {},
  summaryProblem: null,
  onSave: () => {},
  showForm: true,
  ...over,
});

describe("UI4.7a: editor frame pieces on the shadcn components", () => {
  it("FoldPanel: the chevron is a Button, the panel keeps its heading and fold", () => {
    const { container } = render(
      <FoldPanel headingId="h" heading="Logo">
        <p>Body text</p>
      </FoldPanel>,
    );
    const chevron = screen.getByRole("button", { name: "Logo" });
    expect(slot(chevron)).toBe("button");
    expect(chevron.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(chevron);
    expect(chevron.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText("Body text").closest("[hidden]")).not.toBeNull();
    expectNoOldClasses(container, oldStyles);
  });

  it("Gate: a closed gate gives its reason as a note Alert", () => {
    const { container } = render(
      <Gate open={false} reason="You can only read.">
        <button type="button">Edit</button>
      </Gate>,
    );
    const note = screen.getByRole("note");
    expect(slot(note)).toBe("alert");
    expect(note.textContent).toBe("You can only read.");
    expect(
      screen.getByRole("button", { name: "Edit" }).matches(":disabled"),
    ).toBe(true);
    expectNoOldClasses(container, oldStyles);
  });

  it("DevicePicker: three toggle Buttons, one pressed", () => {
    const onChange = vi.fn();
    const { container } = render(
      <DevicePicker device="desktop" onChange={onChange} />,
    );
    const group = screen.getByRole("group");
    const buttons = within(group).getAllByRole("button");
    expect(buttons).toHaveLength(3);
    for (const button of buttons) expect(slot(button)).toBe("button");
    expect(
      buttons.filter((b) => b.getAttribute("aria-pressed") === "true"),
    ).toHaveLength(1);
    fireEvent.click(buttons[0]!);
    expect(onChange).toHaveBeenCalledTimes(1);
    expectNoOldClasses(container, oldStyles);
  });

  it("UndoRedo: Buttons that keep focus when unavailable", () => {
    const onUndo = vi.fn();
    const { container } = render(
      <UndoRedo canUndo canRedo={false} onUndo={onUndo} onRedo={() => {}} />,
    );
    const undo = screen.getByRole("button", { name: "Undo Last Change" });
    const redo = screen.getByRole("button", { name: "Redo Change" });
    expect(slot(undo)).toBe("button");
    expect(redo.getAttribute("aria-disabled")).toBe("true");
    expect((redo as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(undo);
    expect(onUndo).toHaveBeenCalledTimes(1);
    expectNoOldClasses(container, oldStyles);
  });

  it("SavePanel: a Textarea with its Label, the problem tied to it, a Button", () => {
    const { container } = render(
      <SavePanel
        {...saveProps({ summaryProblem: "Write a summary first." })}
      />,
    );
    const box = screen.getByLabelText(/What changed/);
    expect(slot(box)).toBe("textarea");
    expect(box.getAttribute("aria-invalid")).toBe("true");
    const problem = screen.getByText("Write a summary first.");
    expect(box.getAttribute("aria-describedby")).toContain(problem.id);
    // One alert per form: a field message has no role of its own.
    expect(problem.getAttribute("role")).toBeNull();
    expect(slot(screen.getByRole("button", { name: "Save Version" }))).toBe(
      "button",
    );
    expectNoOldClasses(container, oldStyles);
  });

  it("DraftPrompt: a card in a group with Buttons, the combine note as text", () => {
    const { container } = render(
      <DraftPrompt
        usable={false}
        when="today"
        base={1}
        current={2}
        onRestore={() => {}}
        onDiscard={() => {}}
        onCombine={() => {}}
        combineNote={{ text: "Could not combine.", lines: ["Line A"] }}
      />,
    );
    const group = screen.getByRole("group", { name: /draft/i });
    expect(slot(group)).toBe("card");
    for (const button of within(group).getAllByRole("button"))
      expect(slot(button)).toBe("button");
    expect(screen.getByText("Line A")).toBeTruthy();
    expectNoOldClasses(container, oldStyles);
  });

  it("NewerVersionNotice: a card in a group with Buttons", () => {
    const { container } = render(
      <NewerVersionNotice
        version={1}
        newer={2}
        view={{ kind: "ready", changes: ["Changed the title"], merge: null }}
        unsaved={false}
        canKeepAsDraft
        onKeep={() => {}}
        onLoad={() => {}}
        onCombine={() => {}}
      />,
    );
    const group = screen.getByRole("group");
    expect(slot(group)).toBe("card");
    for (const button of within(group).getAllByRole("button"))
      expect(slot(button)).toBe("button");
    expectNoOldClasses(container, oldStyles);
  });

  it("CommentsStrip: numbered Buttons with aria-pressed", () => {
    const thread = {
      id: "c1",
      resolvedAt: null,
      replies: [],
    } as unknown as CommentThread;
    const onPick = vi.fn();
    const { container } = render(
      <CommentsStrip
        threads={[thread]}
        numbers={new Map([["c1", 1]])}
        activeId="c1"
        onPick={onPick}
      />,
    );
    const one = screen.getByRole("button", { name: "1" });
    expect(slot(one)).toBe("button");
    expect(one.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(one);
    expect(onPick).toHaveBeenCalledWith(thread);
    expectNoOldClasses(container, oldStyles);
  });

  it("PageList: each page is a ghost Button, the chosen one aria-current", () => {
    const onSelect = vi.fn();
    const { container } = render(
      <PageList
        pages={[
          { id: "a", title: "Home", slug: "", path: "/", sectionCount: 2 },
          {
            id: "b",
            title: "About",
            slug: "about",
            path: "/about",
            sectionCount: 1,
          },
        ]}
        selectedPageId="a"
        onSelect={onSelect}
      />,
    );
    const current = screen.getByRole("button", { name: /Home/ });
    expect(slot(current)).toBe("button");
    expect(current.getAttribute("aria-current")).toBe("page");
    fireEvent.click(screen.getByRole("button", { name: /About/ }));
    expect(onSelect).toHaveBeenCalledWith("b");
    expectNoOldClasses(container, oldStyles);
  });

  it("SectionLibrary: Buttons; one that cannot be added says why and keeps focus", () => {
    const onAdd = vi.fn();
    const { container } = render(
      <SectionLibrary canAdd={(type) => type !== "footer"} onAdd={onAdd} />,
    );
    const footer = screen.getByRole("button", { name: /Footer/ });
    expect(slot(footer)).toBe("button");
    expect(footer.getAttribute("aria-disabled")).toBe("true");
    expect((footer as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(footer);
    expect(onAdd).not.toHaveBeenCalled();
    expectNoOldClasses(container, oldStyles);
  });

  it("has no axe violations", async () => {
    const { container } = render(
      <>
        <FoldPanel headingId="h" heading="Logo">
          <SavePanel {...saveProps()} />
          <UndoRedo canUndo canRedo onUndo={() => {}} onRedo={() => {}} />
          <DevicePicker device="phone" onChange={() => {}} />
        </FoldPanel>
      </>,
    );
    await expectNoA11yViolations(container);
  });
});
