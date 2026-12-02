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

// P5.1a: the link from the editor to the answers screen. It comes from the
// host; the editor knows no routes. The account link and Sign out are in the
// host's header, outside the editor, and leaving through them keeps the draft
// the same way.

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
  const signOut = vi.fn((event: React.FormEvent) => event.preventDefault());
  const siteLinks: SiteLinksHost = {
    answersHref: `/sites/${siteId}/answers`,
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
  // The host's own header (the CRM's account header) sits outside the editor.
  const view = render(
    <>
      <header>
        <nav aria-label="Account">
          <a href="/account">Account</a>
        </nav>
        <form onSubmit={signOut}>
          <button type="submit">Sign Out</button>
        </form>
      </header>
      <EditorShell {...props} />
    </>,
  );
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

const accountLink = () => screen.getByRole("link", { name: "Account" });
const signOutButton = () => screen.getByRole("button", { name: "Sign Out" });

describe("links in the editor", () => {
  it("shows only the answers link: the account and Sign out are in the host's header", async () => {
    const { container } = setup();
    expect(
      within(nav())
        .getByRole("link", { name: UI.site.answers })
        .getAttribute("href"),
    ).toBe(`/sites/${siteId}/answers`);
    expect(within(nav()).queryByRole("link", { name: "Account" })).toBeNull();
    expect(
      within(nav()).queryByRole("button", { name: "Sign Out" }),
    ).toBeNull();
    await expectNoA11yViolations(container, { page: true, iframes: false });
    // Also with unsaved changes (the note) and with the warning showing.
    edit();
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("shows nothing without links (the fixed example)", () => {
    setup({ links: false });
    expect(screen.queryByRole("navigation", { name: UI.site.nav })).toBeNull();
  });

  it("keeps the skip link the first stop in the editor, before its links", () => {
    setup();
    const focusable = screen.getByRole("main").querySelectorAll("a, button");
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

  it("writes the draft at once when a link in the host's header is used", () => {
    const { drafts } = setup();
    edit();
    expect(drafts!.getItem(draftKey(siteId))).toBeNull();
    expect(fireEvent.click(accountLink())).toBe(true);
    expect(drafts!.getItem(draftKey(siteId))).not.toBeNull();
  });

  it("stays on the page, with a warning, when the draft cannot be kept", () => {
    setup({ storage: memory(true) });
    edit();
    expect(
      fireEvent.click(screen.getByRole("link", { name: UI.site.answers })),
    ).toBe(false);
    expect(screen.getByRole("alert").textContent).toBe(UI.site.notKept);
  });

  it("stops a link in the host's header too when the draft cannot be kept", () => {
    setup({ storage: memory(true) });
    edit();
    expect(fireEvent.click(accountLink())).toBe(false);
    expect(screen.getByRole("alert").textContent).toBe(UI.site.notKept);
  });

  it("does not stop a header link when nothing is unsaved", () => {
    setup({ storage: memory(true) });
    expect(fireEvent.click(accountLink())).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("passes axe with the warning showing", async () => {
    const { container } = setup({ storage: memory(true) });
    edit();
    fireEvent.click(accountLink());
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("stays on the page when there is no storage for a draft", () => {
    setup({ storage: null });
    edit();
    expect(
      fireEvent.click(screen.getByRole("link", { name: UI.site.answers })),
    ).toBe(false);
  });

  it("keeps the draft before Sign out in the header, and does not sign out when it cannot", () => {
    const ok = setup();
    edit();
    expect(fireEvent.click(signOutButton())).toBe(true);
    expect(ok.signOut).toHaveBeenCalledTimes(1);
    expect(ok.drafts!.getItem(draftKey(siteId))).not.toBeNull();
    ok.unmount();

    const bad = setup({ storage: memory(true) });
    edit();
    expect(fireEvent.click(signOutButton())).toBe(false);
    expect(screen.getByRole("alert").textContent).toBe(UI.site.notKept);
    expect(bad.signOut).not.toHaveBeenCalled();
  });

  it("leaves the editor's own buttons alone when the draft cannot be kept", () => {
    setup({ storage: memory(true) });
    edit();
    expect(
      fireEvent.click(screen.getByRole("button", { name: "Undo Last Change" })),
    ).toBe(true);
    expect(screen.queryByText(UI.site.notKept)).toBeNull();
  });
});
