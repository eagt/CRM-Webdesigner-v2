import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EditorShell, type EditorShellProps } from "@/editor/EditorShell";
import { draftKey, type DraftStorage } from "@/editor/drafts";
import type { SaveHost } from "@/editor/save-types";
import type { SiteLinksHost } from "@/editor/SiteLinks";
import { UI } from "@/editor/strings";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";

// P5.1a: links from the editor to the answers screen and the account, and
// Sign out. They come from the host; the editor knows no routes.

const studio = fixtureSpec("valid-studio");
const siteId = studio.meta.id;

function memory(failing = false): DraftStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      if (failing) throw new Error("full");
      data.set(key, value);
    },
    removeItem: (key) => void data.delete(key),
  };
}

function setup(
  options: { links?: boolean; storage?: ReturnType<typeof memory> | null } = {},
) {
  const signOut = vi.fn();
  const siteLinks: SiteLinksHost = {
    answersHref: `/sites/${siteId}/answers`,
    accountHref: "/account",
    signOut,
  };
  const drafts = options.storage === undefined ? memory() : options.storage;
  const host: SaveHost = {
    siteId,
    version: 1,
    drafts,
    save: async (r) => ({ ok: true, version: r.baseVersion + 1 }),
  };
  const props: EditorShellProps = {
    spec: studio,
    sectionCss: readSectionCss(),
    saveHost: host,
    siteLinks: options.links === false ? null : siteLinks,
  };
  const view = render(<EditorShell {...props} />);
  return { signOut, drafts, ...view };
}

const edit = () =>
  fireEvent.click(
    within(screen.getByRole("region", { name: /^Sections on/ })).getByRole(
      "button",
      { name: "Add About" },
    ),
  );
const nav = () => screen.getByRole("navigation", { name: UI.site.nav });

describe("links in the editor", () => {
  it("shows the answers link, the account link and Sign out when the host gives links", async () => {
    const { container } = setup();
    expect(
      within(nav())
        .getByRole("link", { name: UI.site.answers })
        .getAttribute("href"),
    ).toBe(`/sites/${siteId}/answers`);
    expect(
      within(nav())
        .getByRole("link", { name: UI.site.account })
        .getAttribute("href"),
    ).toBe("/account");
    expect(
      within(nav()).getByRole("button", { name: UI.site.signOut }),
    ).toBeTruthy();
    await expectNoA11yViolations(container, { page: true, iframes: false });
    // Also with unsaved changes (the note) and with the warning showing.
    edit();
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("shows nothing without links (the fixed example)", () => {
    setup({ links: false });
    expect(screen.queryByRole("navigation", { name: UI.site.nav })).toBeNull();
    expect(screen.queryByText(UI.site.signOut)).toBeNull();
  });

  it("keeps the skip link first in the page, before the links", () => {
    const { container } = setup();
    const focusable = container.querySelectorAll("a, button");
    expect(focusable[0].textContent).toBe(UI.skipToPreview);
    expect(focusable[1].textContent).toBe(UI.site.answers);
  });

  it("says nothing about a draft while nothing is unsaved", () => {
    setup();
    expect(screen.queryByText(UI.site.keptOnLeave)).toBeNull();
  });

  it("writes the draft at once when a link is used with unsaved changes, and says it is kept", () => {
    const { drafts } = setup();
    edit();
    expect(screen.getByText(UI.site.keptOnLeave)).toBeTruthy();
    // The autosave pause has not passed: nothing is in storage yet.
    expect(drafts!.getItem(draftKey(siteId))).toBeNull();
    const link = screen.getByRole("link", { name: UI.site.answers });
    // jsdom does not navigate; what matters is that the click was not stopped.
    const notStopped = fireEvent.click(link);
    expect(notStopped).toBe(true);
    expect(drafts!.getItem(draftKey(siteId))).not.toBeNull();
  });

  it("stays on the page, with a warning, when the draft cannot be kept", () => {
    setup({ storage: memory(true) });
    edit();
    const notStopped = fireEvent.click(
      screen.getByRole("link", { name: UI.site.account }),
    );
    expect(notStopped).toBe(false);
    expect(screen.getByRole("alert").textContent).toBe(UI.site.notKept);
  });

  it("passes axe with the warning showing", async () => {
    const { container } = setup({ storage: memory(true) });
    edit();
    fireEvent.click(screen.getByRole("link", { name: UI.site.account }));
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("stays on the page when there is no storage for a draft", () => {
    setup({ storage: null });
    edit();
    expect(
      fireEvent.click(screen.getByRole("link", { name: UI.site.answers })),
    ).toBe(false);
  });

  it("signs out without a warning when nothing is unsaved", async () => {
    const { signOut } = setup();
    fireEvent.click(screen.getByRole("button", { name: UI.site.signOut }));
    await vi.waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));
  });

  it("keeps the draft before signing out, and does not sign out when it cannot", async () => {
    const ok = setup();
    edit();
    fireEvent.click(screen.getByRole("button", { name: UI.site.signOut }));
    await vi.waitFor(() => expect(ok.signOut).toHaveBeenCalledTimes(1));
    expect(ok.drafts!.getItem(draftKey(siteId))).not.toBeNull();
    ok.unmount();

    const bad = setup({ storage: memory(true) });
    edit();
    fireEvent.click(screen.getByRole("button", { name: UI.site.signOut }));
    await vi.waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(UI.site.notKept),
    );
    expect(bad.signOut).not.toHaveBeenCalled();
  });
});
