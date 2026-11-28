import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import type { DraftStorage } from "@/editor/drafts";
import type {
  CompareOutcome,
  HistoryHost,
  ListOutcome,
  RestoreOutcome,
  SaveHost,
} from "@/editor/save-types";
import { UI } from "@/editor/strings";
import { readSectionCss } from "@/renderer/section-css";
import type { SiteSpec } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";

// P4.8: the version history panel, as a person uses it. The host is a fake:
// no database, no server actions.

const H = UI.history;
const sectionCss = readSectionCss();
const studio = fixtureSpec("valid-studio");

const memory = (): DraftStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
};

const entry = (version: number) => ({
  version,
  summary: `Summary ${version}`,
  createdAt: "2030-05-06T10:00:00.000Z",
});

function renamed(name: string): SiteSpec {
  const copy = structuredClone(studio);
  copy.meta.name = name;
  return copy;
}

function setup(
  options: {
    version?: number;
    history?: Partial<HistoryHost>;
    withHistory?: boolean;
  } = {},
) {
  const version = options.version ?? 3;
  const restoreCalls: { version: number; baseVersion: number }[] = [];
  const history: HistoryHost = {
    list: vi.fn(
      async ({ before }: { before?: number }): Promise<ListOutcome> =>
        before === undefined
          ? { ok: true, entries: [entry(3), entry(2)], hasMore: true }
          : { ok: true, entries: [entry(1)], hasMore: false },
    ),
    compare: vi.fn(async ({ version: v }): Promise<CompareOutcome> =>
      v === 1
        ? { ok: true, version: 1, spec: studio, previous: null }
        : {
            ok: true,
            version: v,
            spec: renamed("After"),
            previous: { version: v - 1, spec: studio },
          },
    ),
    restore: async (request): Promise<RestoreOutcome> => {
      restoreCalls.push(request);
      return { ok: true, version: version + 1, spec: renamed("Restored") };
    },
    ...options.history,
  };
  const drafts = memory();
  const host: SaveHost = {
    siteId: studio.meta.id,
    version,
    drafts,
    save: async (r) => ({ ok: true, version: r.baseVersion + 1 }),
    ...(options.withHistory === false ? {} : { history }),
  };
  const { container } = render(
    <EditorShell spec={studio} sectionCss={sectionCss} saveHost={host} />,
  );
  return { history, restoreCalls, container, storage: drafts.data };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const open = async () => {
  fireEvent.click(button(H.show));
  await screen.findByRole("list", { name: H.listLabel });
};
const announced = () => screen.getByRole("status").textContent;

describe("the history panel", () => {
  it("says it is unavailable where the host has no repository", () => {
    render(<EditorShell spec={studio} sectionCss={sectionCss} />);
    expect(
      screen.getByRole("heading", { level: 2, name: H.heading }),
    ).toBeTruthy();
    expect(screen.getByText(H.unavailable)).toBeTruthy();
    expect(screen.queryByRole("button", { name: H.show })).toBeNull();
  });

  it("reads nothing until it is opened, then lists the versions newest first", async () => {
    const { history } = setup();
    expect(history.list).not.toHaveBeenCalled();
    const toggle = button(H.show);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await open();
    expect(history.list).toHaveBeenCalledTimes(1);
    const items = within(
      screen.getByRole("list", { name: H.listLabel }),
    ).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain("Version 3");
    expect(items[0].textContent).toContain(`(${H.current})`);
    expect(items[0].textContent).toContain("Summary 3");
    expect(button(H.hide).getAttribute("aria-expanded")).toBe("true");
    expect(announced()).toBe(H.loaded(2));
  });

  it("offers no restore for the current version, and one for each older version", async () => {
    setup();
    await open();
    expect(screen.queryByRole("button", { name: H.restore(3) })).toBeNull();
    expect(button(H.restore(2))).toBeTruthy();
  });

  it("pages: older versions are added to the list, and the button goes when there are no more", async () => {
    const { history } = setup();
    await open();
    fireEvent.click(button(H.more));
    await screen.findByText("Summary 1");
    expect(history.list).toHaveBeenLastCalledWith({ before: 2 });
    expect(screen.queryByRole("button", { name: H.more })).toBeNull();
    expect(announced()).toBe(H.moreLoaded(1));
  });

  it("shows what a version changed, in words, and keeps focus on the button", async () => {
    setup();
    await open();
    const show = button(H.showChanges(3));
    show.focus();
    fireEvent.click(show);
    const region = await screen.findByRole("region", {
      name: H.diffHeading(3),
    });
    expect(region.textContent).toContain(H.diffAgainst(3, 2));
    expect(region.textContent).toContain("Changed the site details: name.");
    expect(document.activeElement).toBe(show);
    expect(announced()).toBe(H.diffShown(3, 1));
    fireEvent.click(within(region).getByRole("button", { name: H.diffClose }));
    expect(screen.queryByRole("region", { name: H.diffHeading(3) })).toBeNull();
  });

  it("says version 1 is the first, with nothing to compare", async () => {
    setup({
      history: {
        list: async () => ({ ok: true, entries: [entry(1)], hasMore: false }),
      },
      version: 1,
    });
    await open();
    fireEvent.click(button(H.showChanges(1)));
    const region = await screen.findByRole("region", {
      name: H.diffHeading(1),
    });
    expect(region.textContent).toContain(H.diffFirst(1));
  });

  it("says when two versions have no content difference", async () => {
    setup({
      history: {
        compare: async () => ({
          ok: true,
          version: 3,
          spec: studio,
          previous: { version: 2, spec: studio },
        }),
      },
    });
    await open();
    fireEvent.click(button(H.showChanges(3)));
    expect(await screen.findByText(H.diffNone)).toBeTruthy();
  });

  it("tells a failed read in words, as an alert", async () => {
    setup({ history: { list: async () => ({ ok: false, reason: "failed" }) } });
    fireEvent.click(button(H.show));
    expect((await screen.findByRole("alert")).textContent).toContain(H.failed);
  });

  it("restores only after a confirmation, with focus on the question, and Cancel changes nothing", async () => {
    const { restoreCalls } = setup();
    await open();
    const restore = button(H.restore(2));
    fireEvent.click(restore);
    const group = await screen.findByRole("group", {
      name: H.confirmHeading(2),
    });
    expect(group.textContent).toContain(H.confirmText(2, 4));
    expect(group.textContent).not.toContain(H.confirmUnsaved);
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(group).getByRole("heading", { name: H.confirmHeading(2) }),
      ),
    );
    expect(restoreCalls).toEqual([]);
    fireEvent.click(
      within(group).getByRole("button", { name: H.confirmCancel }),
    );
    expect(
      screen.queryByRole("group", { name: H.confirmHeading(2) }),
    ).toBeNull();
    expect(document.activeElement).toBe(restore);
    expect(restoreCalls).toEqual([]);
  });

  it("a confirmed restore asks the host for a copy on top of the current version, adopts it, and reads the list again", async () => {
    const { restoreCalls, history } = setup();
    await open();
    fireEvent.click(button(H.restore(2)));
    fireEvent.click(
      await screen.findByRole("button", { name: H.confirmYes(2) }),
    );
    await waitFor(() =>
      expect(restoreCalls).toEqual([{ version: 2, baseVersion: 3 }]),
    );
    await waitFor(() => expect(announced()).toBe(H.restored(2, 4, false)));
    // The editor is now on version 4: its title shows the restored spec, nothing is unsaved.
    expect(
      screen.getByRole("heading", { level: 1, name: "Editing Restored" }),
    ).toBeTruthy();
    expect(screen.getByText(UI.save.status.clean(4))).toBeTruthy();
    await waitFor(() => expect(history.list).toHaveBeenCalledTimes(2));
    // The list was read again, and that did not replace the restore's message.
    await waitFor(() => expect(screen.getByText("Summary 3")).toBeTruthy());
    expect(announced()).toBe(H.restored(2, 4, false));
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 2, name: H.heading }),
    );
  });

  it("with unsaved changes it says so, keeps them, and Undo brings them back", async () => {
    const { restoreCalls } = setup();
    fireEvent.click(
      within(screen.getByRole("region", { name: /^Sections on/ })).getByRole(
        "button",
        { name: "Add About" },
      ),
    );
    expect(screen.getByText(UI.save.status.unsaved)).toBeTruthy();
    await open();
    fireEvent.click(button(H.restore(2)));
    const group = await screen.findByRole("group", {
      name: H.confirmHeading(2),
    });
    expect(group.textContent).toContain(H.confirmUnsaved);
    fireEvent.click(
      within(group).getByRole("button", { name: H.confirmYes(2) }),
    );
    await waitFor(() => expect(announced()).toBe(H.restored(2, 4, true)));
    expect(restoreCalls).toHaveLength(1);
    expect(screen.getByText(UI.save.status.clean(4))).toBeTruthy();
    fireEvent.click(button(UI.save.undo));
    // The unsaved work is back, and is unsaved again.
    expect(screen.getByText(UI.save.status.unsaved)).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 1, name: "Editing Studio North" }),
    ).toBeTruthy();
  });

  it("a draft this editor kept before the restore is not offered back as a found draft, and is cleared", async () => {
    const { storage } = setup();
    fireEvent.click(
      within(screen.getByRole("region", { name: /^Sections on/ })).getByRole(
        "button",
        { name: "Add About" },
      ),
    );
    await waitFor(() => expect(storage.size).toBe(1), { timeout: 3000 });
    await open();
    fireEvent.click(button(H.restore(2)));
    fireEvent.click(
      await screen.findByRole("button", { name: H.confirmYes(2) }),
    );
    await waitFor(() => expect(announced()).toBe(H.restored(2, 4, true)));
    expect(
      screen.queryByRole("group", { name: "Unsaved draft found" }),
    ).toBeNull();
    await waitFor(() => expect(storage.size).toBe(0));
  });

  it.each([
    [
      "the site moved on",
      { ok: false, reason: "conflict", currentVersion: 5 } as const,
      H.restoreConflict(5),
    ],
    ["it failed", { ok: false, reason: "failed" } as const, H.restoreFailed],
    [
      "nobody is signed in",
      { ok: false, reason: "signed-out" } as const,
      H.restoreSignedOut,
    ],
  ])(
    "a refused restore (%s) says so and changes nothing",
    async (_n, outcome, message) => {
      setup({ history: { restore: async () => outcome } });
      await open();
      fireEvent.click(button(H.restore(2)));
      fireEvent.click(
        await screen.findByRole("button", { name: H.confirmYes(2) }),
      );
      expect((await screen.findByRole("alert")).textContent).toContain(message);
      expect(screen.getByText(UI.save.status.clean(3))).toBeTruthy();
      expect(announced()).toBe(message);
    },
  );

  it("is reachable and usable by keyboard only (every control is a button)", async () => {
    setup();
    await open();
    for (const control of screen
      .getAllByRole("button")
      .filter((b) => /version/i.test(b.textContent ?? ""))) {
      expect(control.tabIndex).toBeGreaterThanOrEqual(0);
    }
  });

  it("meets WCAG 2.2 AA (axe) closed, open, with a diff and with the confirmation", async () => {
    const { container } = setup();
    await expectNoA11yViolations(container, { page: true, iframes: false });
    await open();
    fireEvent.click(button(H.showChanges(3)));
    await screen.findByRole("region", { name: H.diffHeading(3) });
    fireEvent.click(button(H.restore(2)));
    await screen.findByRole("group", { name: H.confirmHeading(2) });
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });
});
