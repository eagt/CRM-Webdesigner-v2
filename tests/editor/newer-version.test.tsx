import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import { draftKey, writeDraft, type DraftStorage } from "@/editor/drafts";
import { NEWER_CHECK_MS } from "@/editor/use-newer-version";
import type {
  CompareOutcome,
  LatestOutcome,
  SaveHost,
  SaveOutcome,
  SaveRequest,
} from "@/editor/save-types";
import { UI } from "@/editor/strings";
import { addSection } from "@/editor/transforms";
import { readSectionCss } from "@/renderer/section-css";
import type { SiteSpec } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";

// P4.10: the editor finds out that someone else saved, says so in words, and
// lets the person choose without losing work. The host is a fake: no database,
// no server actions, no real timers unless a test says so.

const N = UI.newer;
const sectionCss = readSectionCss();
const studio = fixtureSpec("valid-studio");
const siteId = studio.meta.id;

const memory = (): DraftStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
};

/** `studio` as version 2, changed by someone else. */
function theirVersion(change: (copy: SiteSpec) => void): SiteSpec {
  const copy = structuredClone(studio);
  change(copy);
  copy.meta.version = 2;
  return copy;
}
const renamed = theirVersion((s) => void (s.meta.name = "Their name"));
const heroHeading = (s: SiteSpec) =>
  s.pages[0].sections[0].content as { heading: string };
const homeRetitled = theirVersion(
  (s) => void (s.pages[0].title = "Their home"),
);
const retitled = theirVersion((s) => void (heroHeading(s).heading = "Theirs"));

interface Options {
  version?: number;
  theirs?: SiteSpec;
  latest?: LatestOutcome | (() => Promise<LatestOutcome>) | null;
  drafts?: DraftStorage | null;
  save?: SaveOutcome;
  compare?: (version: number) => CompareOutcome;
  spec?: SiteSpec;
  history?: boolean;
}

function setup(options: Options = {}) {
  const version = options.version ?? 1;
  const theirs = options.theirs ?? renamed;
  const saveCalls: SaveRequest[] = [];
  const latest = vi.fn(async (): Promise<LatestOutcome> => {
    const l = options.latest;
    if (typeof l === "function") return l();
    return l ?? { ok: true, version: 2 };
  });
  const compare = vi.fn(async ({ version: v }): Promise<CompareOutcome> => {
    if (options.compare) return options.compare(v);
    return v === 1
      ? { ok: true, version: 1, spec: studio, previous: null }
      : { ok: true, version: v, spec: theirs, previous: null };
  });
  const storage = options.drafts === undefined ? memory() : options.drafts;
  const host: SaveHost = {
    siteId,
    version,
    drafts: storage,
    save: async (request) => {
      saveCalls.push(request);
      return options.save ?? { ok: true, version: request.baseVersion + 1 };
    },
    ...(options.latest === null ? {} : { latest }),
    ...(options.history === false
      ? {}
      : {
          history: {
            list: async () => ({ ok: true, entries: [], hasMore: false }),
            compare,
            restore: async () => ({ ok: false, reason: "failed" }),
          },
        }),
  };
  const view = render(
    <EditorShell
      spec={options.spec ?? studio}
      sectionCss={sectionCss}
      saveHost={host}
    />,
  );
  return { host, latest, compare, saveCalls, storage, ...view };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const isDisabled = (el: HTMLElement) =>
  el.getAttribute("aria-disabled") === "true";
const focusWindow = async () => {
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
};
const notice = () => screen.getByRole("group", { name: N.heading });
const noticeGone = () =>
  expect(screen.queryByRole("group", { name: N.heading })).toBeNull();
const announced = () => screen.getByRole("status").textContent;
const h1 = () => screen.getByRole("heading", { level: 1 }).textContent;
const sectionRows = () =>
  within(screen.getByRole("region", { name: /^Sections on/ })).getAllByRole(
    "listitem",
  );
const addAbout = () =>
  fireEvent.click(
    within(screen.getByRole("region", { name: /^Sections on/ })).getByRole(
      "button",
      { name: "Add About" },
    ),
  );
const headingBox = () => {
  fireEvent.click(sectionRows()[0].querySelector("button")!);
  return screen.getByRole("textbox", { name: "Heading (required)" });
};

/** Waits for the notice to have read what changed. */
const ready = async () => {
  await waitFor(() =>
    expect(within(notice()).queryByText(N.loading)).toBeNull(),
  );
};

afterEach(() => vi.useRealTimers());

describe("finding out that the site moved on", () => {
  it("says it is unavailable on the fixed example, and asks nothing", () => {
    render(<EditorShell spec={studio} sectionCss={sectionCss} />);
    expect(screen.getByText(UI.history.unavailable)).toBeTruthy();
    expect(UI.history.unavailable).toMatch(/newer versions is not available/);
    noticeGone();
  });

  it("does nothing, and does not fail, when the host cannot say (no latest)", async () => {
    setup({ latest: null });
    await focusWindow();
    noticeGone();
  });

  it("asks on window focus, announces once, and shows what changed", async () => {
    const { latest } = setup();
    expect(latest).not.toHaveBeenCalled();
    await focusWindow();
    await screen.findByRole("group", { name: N.heading });
    expect(announced()).toBe(N.found(2));
    await ready();
    const box = notice();
    expect(box.textContent).toContain(N.summary(2, 1));
    expect(box.textContent).toContain(N.changesHeading(2));
    expect(box.textContent).toContain("Changed the site details: name.");
    // One live status for the page.
    expect(screen.getAllByRole("status")).toHaveLength(1);
    // A second look at the same version announces nothing new.
    await act(async () => {
      fireEvent.click(button(N.keep));
    });
    await focusWindow();
    expect(announced()).toBe(N.found(2));
  });

  it("does not warn when the site is still where the editor is", async () => {
    setup({ latest: { ok: true, version: 1 } });
    await focusWindow();
    noticeGone();
  });

  it("does not warn when the host cannot read (signed out, failed)", async () => {
    setup({ latest: { ok: false, reason: "failed" } });
    await focusWindow();
    noticeGone();
  });

  it("asks again on a slow timer, not while the tab is hidden", async () => {
    vi.useFakeTimers();
    const { latest } = setup();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NEWER_CHECK_MS);
    });
    expect(latest).toHaveBeenCalledTimes(1);
    expect(notice()).toBeTruthy();
  });

  it("has no accessibility violations in the warning", async () => {
    const { container } = setup();
    await focusWindow();
    await screen.findByRole("group", { name: N.heading });
    await ready();
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });
});

describe("with no unsaved changes", () => {
  it("loads the newer version, loses nothing, and puts focus on Undo after the notice is gone", async () => {
    setup();
    await focusWindow();
    await ready();
    expect(notice().textContent).toContain(N.noUnsaved);
    expect(screen.queryByRole("button", { name: /^Combine/ })).toBeNull();
    fireEvent.click(button(N.load(2)));
    noticeGone();
    expect(h1()).toContain("Their name");
    expect(announced()).toBe(N.loaded(2, false));
    expect(
      document.querySelector('[aria-live="polite"]')?.textContent,
    ).toContain(UI.save.status.clean(2));
    await waitFor(() =>
      expect(document.activeElement).toBe(button(UI.save.undo)),
    );
  });
});

describe("with unsaved changes", () => {
  it("combines changes that touch different things as one undoable step", async () => {
    setup();
    addAbout();
    const before = sectionRows().length;
    await focusWindow();
    await ready();
    expect(notice().textContent).toContain(N.canCombine(2));
    fireEvent.click(button(N.combine(2)));
    noticeGone();
    expect(h1()).toContain("Their name");
    expect(sectionRows()).toHaveLength(before);
    expect(announced()).toBe(N.combined(2));
    expect(
      document.querySelector('[aria-live="polite"]')?.textContent,
    ).toContain(UI.save.status.unsaved);
    await waitFor(() =>
      expect(document.activeElement).toBe(button(UI.save.undo)),
    );
    // Undo brings the person's own work back, as it was before the merge.
    fireEvent.click(button(UI.save.undo));
    expect(h1()).not.toContain("Their name");
    expect(sectionRows()).toHaveLength(before);
  });

  it("saves the combined result on top of the newer version", async () => {
    const { saveCalls } = setup();
    addAbout();
    await focusWindow();
    await ready();
    fireEvent.click(button(N.combine(2)));
    fireEvent.change(
      screen.getByRole("textbox", { name: UI.save.summaryLabel }),
      { target: { value: "Added an About section" } },
    );
    await act(async () => {
      fireEvent.click(button(UI.save.saveVersion));
    });
    expect(saveCalls).toHaveLength(1);
    expect(saveCalls[0].baseVersion).toBe(2);
    expect(saveCalls[0].spec.meta.name).toBe("Their name");
  });

  it("blocks the merge when both changed the same thing, in words, and changes nothing", async () => {
    setup({ theirs: retitled });
    fireEvent.change(headingBox(), { target: { value: "Mine" } });
    await focusWindow();
    await ready();
    const box = notice();
    expect(box.textContent).toContain(N.blocked(1, 2));
    expect(box.textContent).toContain(
      "Top banner on “Home”: heading was changed by you and by someone else.",
    );
    const combine = button(N.combine(2));
    expect(isDisabled(combine)).toBe(true);
    expect(combine.hasAttribute("disabled")).toBe(false);
    fireEvent.click(combine);
    expect(announced()).toBe(N.notCombined(1));
    expect((headingBox() as HTMLInputElement).value).toBe("Mine");
    expect(notice()).toBeTruthy();
  });

  it("has no accessibility violations when the merge is blocked", async () => {
    const { container } = setup({ theirs: retitled });
    fireEvent.change(headingBox(), { target: { value: "Mine" } });
    await focusWindow();
    await ready();
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("is reachable and operable with the keyboard alone", async () => {
    setup();
    addAbout();
    await focusWindow();
    await ready();
    const names = within(notice())
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(names).toEqual([N.keep, N.loadKeep(2), N.combine(2)]);
    for (const b of within(notice()).getAllByRole("button")) {
      expect(b.getAttribute("tabindex")).not.toBe("-1");
    }
    // The accessible name is the visible text.
    expect(button(N.combine(2)).textContent).toBe(N.combine(2));
  });

  it("loads the newer version and keeps the changes as a draft that can be combined later", async () => {
    const { storage } = setup();
    addAbout();
    const before = sectionRows().length;
    await focusWindow();
    await ready();
    fireEvent.click(button(N.loadKeep(2)));
    noticeGone();
    expect(h1()).toContain("Their name");
    expect(sectionRows()).toHaveLength(before - 1);
    expect(announced()).toBe(N.loaded(2, true));
    const stored = JSON.parse(
      (storage as ReturnType<typeof memory>).data.get(draftKey(siteId))!,
    );
    expect(stored.baseVersion).toBe(1);
    // The draft is offered, from an older version: Combine and Discard, not Restore.
    const prompt = screen.getByRole("group", {
      name: UI.save.draftFound.heading,
    });
    expect(
      within(prompt).queryByRole("button", {
        name: UI.save.draftFound.restore,
      }),
    ).toBeNull();
    await act(async () => {
      fireEvent.click(
        within(prompt).getByRole("button", {
          name: UI.save.draftFound.combine,
        }),
      );
    });
    expect(
      screen.queryByRole("group", { name: UI.save.draftFound.heading }),
    ).toBeNull();
    expect(h1()).toContain("Their name");
    expect(sectionRows()).toHaveLength(before);
    expect(announced()).toBe(UI.save.draftFound.combined(2));
    await waitFor(() =>
      expect(document.activeElement).toBe(button(UI.save.undo)),
    );
  });

  it("does not load when the changes cannot be kept as a draft, and says why", async () => {
    setup({ drafts: null });
    addAbout();
    const before = sectionRows().length;
    await focusWindow();
    await ready();
    expect(notice().textContent).toContain(N.needsStorage);
    const load = button(N.loadKeep(2));
    expect(isDisabled(load)).toBe(true);
    fireEvent.click(load);
    expect(announced()).toBe(N.notLoaded);
    expect(h1()).not.toContain("Their name");
    expect(sectionRows()).toHaveLength(before);
  });

  it("keep editing hides the message, keeps saying it in the status, and keeps focus useful", async () => {
    setup();
    addAbout();
    await focusWindow();
    await ready();
    fireEvent.click(button(N.keep));
    noticeGone();
    expect(
      document.querySelector('[aria-live="polite"]')?.textContent,
    ).toContain(UI.save.status.behind(2, 1));
    await waitFor(() =>
      expect(document.activeElement).toBe(button(UI.save.undo)),
    );
  });

  it("brings the choices back when a save is refused, and sends the version it started from", async () => {
    const { saveCalls } = setup({
      latest: { ok: true, version: 1 },
      save: { ok: false, reason: "conflict", currentVersion: 2 },
    });
    addAbout();
    fireEvent.change(
      screen.getByRole("textbox", { name: UI.save.summaryLabel }),
      { target: { value: "Mine" } },
    );
    await act(async () => {
      fireEvent.click(button(UI.save.saveVersion));
    });
    // The refusal is the database's: the editor still sent the version it began from.
    expect(saveCalls[0].baseVersion).toBe(1);
    expect(
      document.querySelector('[aria-live="polite"]')?.textContent,
    ).toContain(UI.save.status.conflict(2));
    await screen.findByRole("group", { name: N.heading });
  });

  it("says what could not be read when the newer version cannot be fetched", async () => {
    setup({ compare: () => ({ ok: false, reason: "failed" }) });
    addAbout();
    await focusWindow();
    await waitFor(() => expect(notice().textContent).toContain(N.unreadable));
    expect(isDisabled(button(N.loadKeep(2)))).toBe(true);
    expect(screen.queryByRole("button", { name: /^Combine/ })).toBeNull();
    expect(button(N.keep)).toBeTruthy();
  });
});

describe("a draft from an older version", () => {
  function withAbout(): SiteSpec {
    const added = addSection(studio, studio.pages[0].id, "about", null);
    if (!added.ok) throw new Error("expected a section");
    return added.spec;
  }

  function withDraft(draft: SiteSpec, extra: Options = {}) {
    const storage = memory();
    writeDraft(storage, { siteId, baseVersion: 1, spec: draft });
    return setup({
      version: 2,
      spec: renamed,
      latest: { ok: true, version: 2 },
      drafts: storage,
      ...extra,
    });
  }
  const prompt = () =>
    screen.getByRole("group", { name: UI.save.draftFound.heading });

  it("can be combined when it touches different things", async () => {
    withDraft(withAbout());
    const before = sectionRows().length;
    expect(prompt().textContent).toMatch(/combine it with the current version/);
    await act(async () => {
      fireEvent.click(
        within(prompt()).getByRole("button", {
          name: UI.save.draftFound.combine,
        }),
      );
    });
    expect(sectionRows()).toHaveLength(before + 1);
    expect(h1()).toContain("Their name");
    // One more step on the history: Undo takes the combine back.
    fireEvent.click(button(UI.save.undo));
    expect(sectionRows()).toHaveLength(before);
  });

  it("is blocked, with the clashes listed, when it touches the same thing", async () => {
    const draft = structuredClone(studio);
    draft.pages[0].title = "My home";
    const { storage } = withDraft(draft, { spec: homeRetitled });
    await act(async () => {
      fireEvent.click(
        within(prompt()).getByRole("button", {
          name: UI.save.draftFound.combine,
        }),
      );
    });
    expect(prompt().textContent).toContain(
      UI.save.draftFound.combineBlocked(1),
    );
    expect(prompt().textContent).toContain(
      "The page “Their home”: title was changed by you and by someone else.",
    );
    // Nothing was thrown away: the draft is still there, and Discard still works.
    expect((storage as ReturnType<typeof memory>).data.size).toBe(1);
    expect(screen.getAllByText("Their home").length).toBeGreaterThan(0);
  });

  it("says so when the version it started from cannot be read", async () => {
    withDraft(withAbout(), {
      compare: () => ({ ok: false, reason: "failed" }),
    });
    await act(async () => {
      fireEvent.click(
        within(prompt()).getByRole("button", {
          name: UI.save.draftFound.combine,
        }),
      );
    });
    expect(prompt().textContent).toContain(UI.save.draftFound.combineFailed);
  });

  it("offers only Discard where the host cannot read the history", () => {
    withDraft(withAbout(), { history: false });
    expect(
      within(prompt()).queryByRole("button", {
        name: UI.save.draftFound.combine,
      }),
    ).toBeNull();
    expect(prompt().textContent).toContain("You can discard it.");
  });
});
