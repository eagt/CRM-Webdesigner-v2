import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTOSAVE_DELAY_MS,
  EditorShell,
  type EditorShellProps,
} from "@/editor/EditorShell";
import { draftKey, writeDraft, type DraftStorage } from "@/editor/drafts";
import type { SaveHost, SaveOutcome, SaveRequest } from "@/editor/save-types";
import { UI } from "@/editor/strings";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";

// P4.7: undo, redo, drafts and "Save Version", as a person uses them. The host
// is a fake: no database, no storage, no timers of the real kind.

const sectionCss = readSectionCss();
const studio = fixtureSpec("valid-studio");
const siteId = studio.meta.id;

function memory(): DraftStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

function fakeHost(
  options: {
    version?: number;
    drafts?: DraftStorage | null;
    outcome?: SaveOutcome | (() => Promise<SaveOutcome>);
  } = {},
) {
  const calls: SaveRequest[] = [];
  const host: SaveHost = {
    siteId,
    version: options.version ?? 1,
    drafts: options.drafts === undefined ? memory() : options.drafts,
    save: async (request) => {
      calls.push(request);
      const outcome = options.outcome;
      if (typeof outcome === "function") return outcome();
      return outcome ?? { ok: true, version: request.baseVersion + 1 };
    },
  };
  return { host, calls };
}

const shell = (props: Partial<EditorShellProps> = {}) =>
  render(<EditorShell spec={studio} sectionCss={sectionCss} {...props} />);

const sections = () => screen.getByRole("region", { name: /^Sections on/ });
const rows = () => within(sections()).getAllByRole("listitem");
const select = (row: number) => rows()[row].querySelector("button")!;
const order = () =>
  rows().map((row) => row.querySelector("button")!.textContent);
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const undoButton = () => button(UI.save.undo);
const redoButton = () => button(UI.save.redo);
const addAbout = () =>
  fireEvent.click(
    within(sections()).getByRole("button", { name: "Add About" }),
  );
const hiddenStatus = () => screen.getByRole("status").textContent ?? "";
const liveStatus = () =>
  document.querySelector('[aria-live="polite"]')?.textContent ?? "";
const summaryBox = () =>
  screen.getByRole("textbox", {
    name: UI.save.summaryLabel,
  }) as HTMLInputElement;
const heading = () =>
  screen.getByRole("textbox", {
    name: "Heading (required)",
  }) as HTMLInputElement;
const type = (el: HTMLElement, text: string) =>
  fireEvent.change(el, { target: { value: text } });
const isDisabled = (el: HTMLElement) =>
  el.getAttribute("aria-disabled") === "true";

describe("undo and redo", () => {
  it("are two named buttons that start unavailable but still focusable", () => {
    shell();
    expect(isDisabled(undoButton())).toBe(true);
    expect(isDisabled(redoButton())).toBe(true);
    expect(undoButton().hasAttribute("disabled")).toBe(false);
    // The names do not collide with the media picker's "Use ..." or "Save Details".
    expect(screen.queryAllByRole("button", { name: /^Use / })).toHaveLength(0);
  });

  it("undo and redo an added section, keeping focus on the button used and announcing", () => {
    shell();
    const before = order();
    addAbout();
    expect(rows()).toHaveLength(before.length + 1);
    expect(isDisabled(undoButton())).toBe(false);

    undoButton().focus();
    fireEvent.click(undoButton());
    expect(order()).toEqual(before);
    expect(document.activeElement).toBe(undoButton());
    expect(hiddenStatus()).toBe(UI.save.undone(0));
    expect(isDisabled(undoButton())).toBe(true);
    expect(isDisabled(redoButton())).toBe(false);

    redoButton().focus();
    fireEvent.click(redoButton());
    expect(rows()).toHaveLength(before.length + 1);
    expect(document.activeElement).toBe(redoButton());
    expect(hiddenStatus()).toBe(UI.save.redone(0));
    expect(isDisabled(redoButton())).toBe(true);
  });

  it("says when there is nothing to undo or redo, and does nothing", () => {
    shell();
    fireEvent.click(undoButton());
    expect(hiddenStatus()).toBe(UI.save.nothingToUndo);
    fireEvent.click(redoButton());
    expect(hiddenStatus()).toBe(UI.save.nothingToRedo);
    expect(order()).toHaveLength(rows().length);
  });

  it("counts what is left in the announcement", () => {
    shell();
    addAbout();
    addAbout();
    fireEvent.click(undoButton());
    expect(hiddenStatus()).toBe(UI.save.undone(1));
    expect(hiddenStatus()).toMatch(/^Undone\. 1 more change can be undone\.$/);
  });

  it("a new edit after an undo drops redo", () => {
    shell();
    addAbout();
    fireEvent.click(undoButton());
    expect(isDisabled(redoButton())).toBe(false);
    addAbout();
    expect(isDisabled(redoButton())).toBe(true);
  });

  it("never changes the device, and a device change is not a step", () => {
    shell();
    const group = screen.getByRole("group", { name: "Preview size" });
    fireEvent.click(within(group).getByRole("button", { name: /^Phone/ }));
    expect(isDisabled(undoButton())).toBe(true);
    addAbout();
    fireEvent.click(undoButton());
    expect(
      within(group)
        .getByRole("button", { name: /^Phone/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("is not a step itself: undo, undo goes two edits back", () => {
    shell();
    const before = order();
    addAbout();
    const one = order();
    addAbout();
    fireEvent.click(undoButton());
    expect(order()).toEqual(one);
    fireEvent.click(undoButton());
    expect(order()).toEqual(before);
  });

  it("repairs a selection that the undo removed", () => {
    shell();
    addAbout(); // selects the new section
    fireEvent.click(undoButton());
    // No selected section is left, and nothing broke.
    expect(
      within(sections()).queryAllByRole("button", { pressed: true }),
    ).toHaveLength(0);
    expect(screen.getByText("Select a section to edit its text.")).toBeTruthy();
  });

  it("makes a run of typing in one section a single step", () => {
    shell();
    fireEvent.click(select(0));
    const original = heading().value;
    type(heading(), "A");
    type(heading(), "AB");
    type(heading(), "ABC");
    expect(isDisabled(undoButton())).toBe(false);
    fireEvent.click(undoButton());
    expect(heading().value).toBe(original);
    expect(isDisabled(undoButton())).toBe(true);
    fireEvent.click(redoButton());
    expect(heading().value).toBe("ABC");
  });

  it("selecting another section ends the run", () => {
    shell();
    fireEvent.click(select(0));
    type(heading(), "First");
    fireEvent.click(select(1));
    fireEvent.click(select(0));
    type(heading(), "Second");
    fireEvent.click(undoButton());
    expect(heading().value).toBe("First");
  });
});

describe("the keyboard", () => {
  it("Ctrl+Z and Ctrl+Shift+Z undo and redo from a button", () => {
    shell();
    addAbout();
    const count = rows().length;
    const target = select(0);
    target.focus();
    fireEvent.keyDown(target, { key: "z", ctrlKey: true });
    expect(rows()).toHaveLength(count - 1);
    fireEvent.keyDown(target, { key: "z", ctrlKey: true, shiftKey: true });
    expect(rows()).toHaveLength(count);
    fireEvent.keyDown(target, { key: "z", metaKey: true });
    fireEvent.keyDown(target, { key: "y", ctrlKey: true });
    expect(rows()).toHaveLength(count);
  });

  it("leaves the browser's own undo alone inside a field", () => {
    shell();
    addAbout();
    const count = rows().length;
    fireEvent.click(select(0));
    const field = heading();
    field.focus();
    const proceeded = fireEvent.keyDown(field, { key: "z", ctrlKey: true });
    // Not cancelled, and the editor's history did not move.
    expect(proceeded).toBe(true);
    expect(rows()).toHaveLength(count);
  });

  it("ignores Z without Ctrl or Cmd", () => {
    shell();
    addAbout();
    const count = rows().length;
    fireEvent.keyDown(select(0), { key: "z" });
    expect(rows()).toHaveLength(count);
  });
});

describe("a host with nothing to save to (the fixture)", () => {
  it("says changes are unsaved and cannot be saved here, and Save version is unavailable", () => {
    shell();
    expect(liveStatus()).toBe(UI.save.status.clean(null));
    addAbout();
    expect(liveStatus()).toBe(UI.save.status.unsavedHere);
    expect(isDisabled(button(UI.save.saveVersion))).toBe(true);
  });

  it("goes back to clean when undo returns to the loaded spec", () => {
    shell();
    addAbout();
    fireEvent.click(undoButton());
    expect(liveStatus()).toBe(UI.save.status.clean(null));
  });
});

describe("saving a version", () => {
  it("shows the version and no unsaved changes at rest", () => {
    const { host } = fakeHost({ version: 4 });
    shell({ saveHost: host });
    expect(liveStatus()).toBe(UI.save.status.clean(4));
    expect(
      screen.queryByRole("button", { name: UI.save.saveVersion }),
    ).toBeNull();
  });

  it("with nothing new to save, there is no save control and nothing is written", () => {
    const { host, calls } = fakeHost();
    shell({ saveHost: host });
    expect(
      screen.queryByRole("button", { name: UI.save.saveVersion }),
    ).toBeNull();
    expect(calls).toEqual([]);
  });

  it("asks what changed first: a problem tied to the field, focus on it, nothing written", () => {
    const { host, calls } = fakeHost();
    shell({ saveHost: host });
    addAbout();
    fireEvent.click(button(UI.save.saveVersion));
    expect(calls).toEqual([]);
    expect(screen.getByText(UI.save.summaryRequired)).toBeTruthy();
    expect(summaryBox().getAttribute("aria-invalid")).toBe("true");
    expect(summaryBox().getAttribute("aria-describedby")).toContain(
      screen.getByText(UI.save.summaryRequired).id,
    );
    expect(document.activeElement).toBe(summaryBox());
    type(summaryBox(), "   ");
    fireEvent.click(button(UI.save.saveVersion));
    expect(screen.getByText(UI.save.summaryRequired)).toBeTruthy();
    // Typing clears the problem.
    type(summaryBox(), "x");
    expect(screen.queryByText(UI.save.summaryRequired)).toBeNull();
  });

  it("limits the summary to 500 characters in the field", () => {
    const { host } = fakeHost();
    shell({ saveHost: host });
    addAbout();
    expect(summaryBox().maxLength).toBe(500);
  });

  it("saves the draft from the version it started at, with the summary, and says so", async () => {
    const { host, calls } = fakeHost({ version: 3 });
    shell({ saveHost: host });
    addAbout();
    type(summaryBox(), "  Added an About section ");
    const save = button(UI.save.saveVersion);
    save.focus();
    fireEvent.click(save);
    await waitFor(() => expect(liveStatus()).toBe(UI.save.status.saved(4)));
    expect(calls).toHaveLength(1);
    expect(calls[0].baseVersion).toBe(3);
    expect(calls[0].summary).toBe("Added an About section");
    expect(calls[0].spec.pages[0].sections).toHaveLength(
      studio.pages[0].sections.length + 1,
    );
    // The spent form disappears and focus returns to a stable control.
    expect(screen.queryByLabelText(UI.save.summaryLabel)).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(undoButton()));
    // Undo still works after a save, and makes the draft differ again.
    fireEvent.click(undoButton());
    expect(liveStatus()).toBe(UI.save.status.unsaved);
    // The next save starts from the new version.
    type(summaryBox(), "Removed it again");
    fireEvent.click(button(UI.save.saveVersion));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1].baseVersion).toBe(4);
  });

  it("shows 'Saving' while it waits and refuses a second click", async () => {
    let release: (outcome: SaveOutcome) => void = () => {};
    const { host, calls } = fakeHost({
      outcome: () => new Promise<SaveOutcome>((resolve) => (release = resolve)),
    });
    shell({ saveHost: host });
    addAbout();
    type(summaryBox(), "A change");
    fireEvent.click(button(UI.save.saveVersion));
    await waitFor(() => expect(liveStatus()).toBe(UI.save.status.saving));
    expect(isDisabled(button(UI.save.saving))).toBe(true);
    fireEvent.click(button(UI.save.saving));
    expect(calls).toHaveLength(1);
    await act(async () => release({ ok: true, version: 2 }));
    expect(liveStatus()).toBe(UI.save.status.saved(2));
  });

  it("does not steal focus if the person leaves the save form while saving", async () => {
    let release: (outcome: SaveOutcome) => void = () => {};
    const { host } = fakeHost({
      outcome: () => new Promise<SaveOutcome>((resolve) => (release = resolve)),
    });
    shell({ saveHost: host });
    addAbout();
    type(summaryBox(), "A change");
    fireEvent.click(button(UI.save.saveVersion));
    const other = button(UI.save.undo);
    other.focus();
    await act(async () => release({ ok: true, version: 2 }));
    await waitFor(() => expect(liveStatus()).toBe(UI.save.status.saved(2)));
    expect(document.activeElement).toBe(other);
  });

  it("saves from the keyboard: Enter in the summary", async () => {
    const { host, calls } = fakeHost();
    shell({ saveHost: host });
    addAbout();
    type(summaryBox(), "By keyboard");
    fireEvent.submit(summaryBox().closest("form")!);
    await waitFor(() => expect(calls).toHaveLength(1));
  });

  it("a newer version elsewhere: refused in words, the changes and summary stay", async () => {
    const { host } = fakeHost({
      outcome: { ok: false, reason: "conflict", currentVersion: 7 },
    });
    shell({ saveHost: host });
    addAbout();
    const count = rows().length;
    type(summaryBox(), "My change");
    fireEvent.click(button(UI.save.saveVersion));
    await waitFor(() => expect(liveStatus()).toBe(UI.save.status.conflict(7)));
    expect(rows()).toHaveLength(count);
    expect(summaryBox().value).toBe("My change");
    // A further edit goes back to plain "unsaved".
    addAbout();
    expect(liveStatus()).toBe(UI.save.status.unsaved);
  });

  it.each([
    [{ ok: false, reason: "failed" } as const, UI.save.status.failed],
    [{ ok: false, reason: "signed-out" } as const, UI.save.status.signedOut],
    [{ ok: false, reason: "invalid" } as const, UI.save.status.invalid],
  ])(
    "a refusal (%j) keeps the changes and says why",
    async (outcome, words) => {
      const { host } = fakeHost({ outcome });
      shell({ saveHost: host });
      addAbout();
      type(summaryBox(), "x");
      fireEvent.click(button(UI.save.saveVersion));
      await waitFor(() => expect(liveStatus()).toBe(words));
      expect(isDisabled(button(UI.save.saveVersion))).toBe(false);
    },
  );

  it("a host that throws is a failed save, not a crash", async () => {
    const { host } = fakeHost({
      outcome: () => Promise.reject(new Error("network")),
    });
    shell({ saveHost: host });
    addAbout();
    type(summaryBox(), "x");
    fireEvent.click(button(UI.save.saveVersion));
    await waitFor(() => expect(liveStatus()).toBe(UI.save.status.failed));
  });

  it("a new spec from the host is a new baseline: history, saved state and version restart", () => {
    const { host } = fakeHost({ version: 2 });
    const { rerender } = shell({ saveHost: host });
    addAbout();
    const next = fixtureSpec("valid-restaurant");
    const other = { ...fakeHost({ version: 9 }).host, siteId: next.meta.id };
    rerender(
      <EditorShell spec={next} sectionCss={sectionCss} saveHost={other} />,
    );
    expect(liveStatus()).toBe(UI.save.status.clean(9));
    expect(isDisabled(undoButton())).toBe(true);
  });
});

describe("the draft kept on this device", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const stored = (storage: { data: Map<string, string> }) =>
    storage.data.get(draftKey(siteId));

  it("is kept after a pause, not on every change, and the note is not live", () => {
    const storage = memory();
    const { host } = fakeHost({ drafts: storage });
    shell({ saveHost: host });
    addAbout();
    expect(stored(storage)).toBeUndefined();
    act(() => void vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1));
    expect(stored(storage)).toBeUndefined();
    act(() => void vi.advanceTimersByTime(1));
    const kept = JSON.parse(stored(storage)!);
    expect(kept.baseVersion).toBe(1);
    expect(kept.spec.pages[0].sections).toHaveLength(
      studio.pages[0].sections.length + 1,
    );
    expect(screen.getByText(UI.save.draft.kept)).toBeTruthy();
    expect(
      screen.getByText(UI.save.draft.kept).closest("[aria-live]"),
    ).toBeNull();
  });

  it("never offers back the draft it kept itself", () => {
    const storage = memory();
    const { host } = fakeHost({ drafts: storage });
    shell({ saveHost: host });
    addAbout();
    act(() => void vi.advanceTimersByTime(AUTOSAVE_DELAY_MS));
    expect(storage.data.size).toBe(1);
    addAbout();
    expect(
      screen.queryByRole("group", { name: UI.save.draftFound.heading }),
    ).toBeNull();
  });

  it("waits for the last change: typing keeps pushing it back", () => {
    const storage = memory();
    const { host } = fakeHost({ drafts: storage });
    shell({ saveHost: host });
    addAbout();
    act(() => void vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 100));
    addAbout();
    act(() => void vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 100));
    expect(stored(storage)).toBeUndefined();
    act(() => void vi.advanceTimersByTime(100));
    expect(stored(storage)).toBeDefined();
  });

  it("is forgotten when undo returns to the saved spec", () => {
    const storage = memory();
    const { host } = fakeHost({ drafts: storage });
    shell({ saveHost: host });
    addAbout();
    act(() => void vi.advanceTimersByTime(AUTOSAVE_DELAY_MS));
    expect(stored(storage)).toBeDefined();
    fireEvent.click(undoButton());
    expect(stored(storage)).toBeUndefined();
  });

  it("is forgotten when a version is saved, and a draft is not a version", async () => {
    const storage = memory();
    const { host, calls } = fakeHost({ drafts: storage });
    shell({ saveHost: host });
    addAbout();
    act(() => void vi.advanceTimersByTime(AUTOSAVE_DELAY_MS));
    // Keeping the draft wrote no version.
    expect(calls).toEqual([]);
    type(summaryBox(), "Saved");
    await act(async () => {
      fireEvent.click(button(UI.save.saveVersion));
    });
    expect(calls).toHaveLength(1);
    expect(stored(storage)).toBeUndefined();
  });

  it("says so when the browser will not keep it", () => {
    const refusing: DraftStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {},
    };
    const { host } = fakeHost({ drafts: refusing });
    shell({ saveHost: host });
    addAbout();
    act(() => void vi.advanceTimersByTime(AUTOSAVE_DELAY_MS));
    expect(screen.getByText(UI.save.draft.notKept)).toBeTruthy();
  });

  it("keeps nothing when the host has no storage", () => {
    const { host } = fakeHost({ drafts: null });
    shell({ saveHost: host });
    addAbout();
    act(() => void vi.advanceTimersByTime(AUTOSAVE_DELAY_MS * 2));
    expect(liveStatus()).toBe(UI.save.status.unsaved);
    expect(screen.queryByText(UI.save.draft.kept)).toBeNull();
  });
});

describe("a draft found when the editor opens", () => {
  /** The studio with its first page's first section hidden: a valid, different spec. */
  const edited = () => {
    const spec = structuredClone(studio);
    spec.pages[0].sections[0].visible = false;
    return spec;
  };
  const withDraft = (baseVersion: number, spec = edited()) => {
    const storage = memory();
    writeDraft(storage, {
      siteId,
      baseVersion,
      spec,
      keptAt: "2026-11-27T10:30:00.000Z",
    });
    return storage;
  };
  const prompt = () =>
    screen.getByRole("group", { name: UI.save.draftFound.heading });

  it("offers it, applies nothing by itself, and passes axe", async () => {
    const storage = withDraft(1);
    const { host } = fakeHost({ drafts: storage });
    const { container } = shell({ saveHost: host });
    expect(prompt()).toBeTruthy();
    expect(
      within(prompt()).getByRole("button", {
        name: UI.save.draftFound.restore,
      }),
    ).toBeTruthy();
    expect(liveStatus()).toBe(UI.save.status.clean(1));
    expect(isDisabled(undoButton())).toBe(true);
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("restore applies it as one step that undo can take back, then moves focus to Undo", () => {
    const storage = withDraft(1);
    const { host } = fakeHost({ drafts: storage });
    shell({ saveHost: host });
    fireEvent.click(button(UI.save.draftFound.restore));
    expect(
      screen.queryByRole("group", { name: UI.save.draftFound.heading }),
    ).toBeNull();
    expect(hiddenStatus()).toBe(UI.save.draftFound.restored);
    expect(liveStatus()).toBe(UI.save.status.unsaved);
    expect(document.activeElement).toBe(undoButton());
    fireEvent.click(undoButton());
    expect(liveStatus()).toBe(UI.save.status.clean(1));
  });

  it("discard forgets it and keeps the saved version", () => {
    const storage = withDraft(1);
    const { host } = fakeHost({ drafts: storage });
    shell({ saveHost: host });
    fireEvent.click(button(UI.save.draftFound.discard));
    expect(storage.data.size).toBe(0);
    expect(hiddenStatus()).toBe(UI.save.draftFound.discarded);
    expect(document.activeElement).toBe(undoButton());
    expect(liveStatus()).toBe(UI.save.status.clean(1));
  });

  it("is not overwritten by autosave while it waits for an answer", () => {
    vi.useFakeTimers();
    try {
      const storage = withDraft(1);
      const before = storage.data.get(draftKey(siteId));
      const { host } = fakeHost({ drafts: storage });
      shell({ saveHost: host });
      addAbout();
      act(() => void vi.advanceTimersByTime(AUTOSAVE_DELAY_MS * 2));
      expect(storage.data.get(draftKey(siteId))).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it("from an older version cannot be applied: only Discard, and it says why", () => {
    const storage = withDraft(1);
    const { host } = fakeHost({ drafts: storage, version: 3 });
    shell({ saveHost: host });
    expect(
      within(prompt()).queryByRole("button", {
        name: UI.save.draftFound.restore,
      }),
    ).toBeNull();
    expect(
      within(prompt()).getByText(
        /started from version 1, but the site is now at version 3/,
      ),
    ).toBeTruthy();
    fireEvent.click(button(UI.save.draftFound.discard));
    expect(storage.data.size).toBe(0);
  });

  it("is not offered when it says what the saved version says, and a clean editor never clears what waits in storage", () => {
    // The first render after a reload has not looked at storage yet (it hydrates
    // from the server's snapshot, which has no draft), so a clean editor must
    // not clear a draft: only an edit that is undone, or a save, may.
    vi.useFakeTimers();
    try {
      const storage = memory();
      writeDraft(storage, { siteId, baseVersion: 1, spec: studio });
      const { host } = fakeHost({ drafts: storage });
      shell({ saveHost: host });
      act(() => void vi.advanceTimersByTime(AUTOSAVE_DELAY_MS * 2));
      expect(
        screen.queryByRole("group", { name: UI.save.draftFound.heading }),
      ).toBeNull();
      expect(storage.data.size).toBe(1);
      // Once there is an edit and it is undone, the draft is cleared.
      addAbout();
      fireEvent.click(undoButton());
      expect(storage.data.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignores a draft that is not a valid spec", () => {
    const storage = memory();
    storage.setItem(draftKey(siteId), '{"format":1,"spec":{}}');
    const { host } = fakeHost({ drafts: storage });
    shell({ saveHost: host });
    expect(
      screen.queryByRole("group", { name: UI.save.draftFound.heading }),
    ).toBeNull();
  });
});

describe("accessibility of the save controls", () => {
  it("passes axe at rest, with a problem showing and after a save", async () => {
    const { host } = fakeHost();
    const { container } = shell({ saveHost: host });
    await expectNoA11yViolations(container, { page: true, iframes: false });
    addAbout();
    fireEvent.click(button(UI.save.saveVersion));
    expect(screen.getByText(UI.save.summaryRequired)).toBeTruthy();
    await expectNoA11yViolations(container, { page: true, iframes: false });
    type(summaryBox(), "Done");
    fireEvent.click(button(UI.save.saveVersion));
    await waitFor(() => expect(liveStatus()).toBe(UI.save.status.saved(2)));
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("labels the group and the summary, and is reachable by keyboard in reading order", () => {
    const { host } = fakeHost();
    shell({ saveHost: host });
    addAbout();
    const group = screen.getByRole("group", { name: UI.save.region });
    const controls = within(group)
      .getAllByRole("button")
      .map((b) => b.textContent);
    // Undo and Redo moved beside the preview size buttons.
    expect(controls).toEqual([UI.save.saveVersion]);
    expect(summaryBox().getAttribute("aria-required")).toBe("true");
    // Native controls only: nothing with a positive tabindex.
    expect(group.querySelector("[tabindex]:not([tabindex='0'])")).toBeNull();
  });
});

describe("save controls follow edits", () => {
  it("shows the summary only for edits and hides it after saving", async () => {
    const { host, calls } = fakeHost();
    shell({ saveHost: host });
    expect(screen.queryByLabelText(UI.save.summaryLabel)).toBeNull();
    expect(
      screen.queryByRole("button", { name: UI.save.saveVersion }),
    ).toBeNull();
    addAbout();
    const field = screen.getByLabelText(UI.save.summaryLabel);
    expect(field.tagName).toBe("TEXTAREA");
    type(field, "Added an About section");
    fireEvent.click(button(UI.save.saveVersion));
    await waitFor(() =>
      expect(screen.getAllByText(UI.save.status.saved(2))[0]).toBeTruthy(),
    );
    expect(calls).toHaveLength(1);
    expect(screen.queryByLabelText(UI.save.summaryLabel)).toBeNull();
    addAbout();
    expect(screen.getByLabelText(UI.save.summaryLabel)).toBeTruthy();
  });
});
