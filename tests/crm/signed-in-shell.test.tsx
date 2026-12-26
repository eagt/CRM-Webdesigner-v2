import { existsSync, readFileSync } from "node:fs";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectNoA11yViolations } from "../helpers/axe";

// The signed-in header no longer carries "New site": it lives on the
// Companies page. Role by role, the links are the ones below.

let role: "admin" | "client" | "editor" = "admin";

let pathname = "/companies";
vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  usePathname: () => pathname,
}));
vi.mock("@/crm/auth/actions", () => ({ signOutAction: vi.fn() }));
import { signOutAction } from "@/crm/auth/actions";
vi.mock("@/crm/auth/session", () => ({
  getSignedInUser: async () => ({ id: "u1", email: "a@local.test" }),
}));
vi.mock("@/crm/auth/service-client", () => ({
  createServiceClient: () => ({}),
}));
vi.mock("@/crm/auth/membership", () => ({
  findMembership: async () => ({ role }),
}));

import { EditorAccountBar } from "@/crm/auth/EditorAccountBar";
import { SignedInShell } from "@/crm/auth/SignedInShell";

beforeEach(() => {
  // jsdom has no scrollIntoView; the menu calls it when it focuses an item.
  Element.prototype.scrollIntoView = () => {};
  pathname = "/companies";
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: 1280,
  });
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function openMenu() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Account Menu" }));
  });
}

async function header(r: typeof role) {
  role = r;
  render(await SignedInShell({ children: <p>body</p> }));
  return screen.getByRole("navigation", { name: "Account" });
}

describe("SignedInShell header", () => {
  it.each(["admin", "editor", "client"] as const)(
    "has no New site link for %s",
    async (r) => {
      const nav = await header(r);
      expect(nav.textContent).not.toMatch(/New site/);
    },
  );

  it.each(["admin", "editor"] as const)("links %s to Companies", async (r) => {
    await header(r);
    expect(screen.getByRole("link", { name: "Companies" })).toBeTruthy();
  });

  it("shows a client no Companies link", async () => {
    const nav = await header("client");
    expect(nav.textContent).not.toMatch(/Companies/);
  });

  it("shows the email on its own, with no 'Signed in as' before it", async () => {
    await header("admin");
    await openMenu();
    expect(screen.getByText("a@local.test").textContent).toBe("a@local.test");
    expect(document.body.textContent).not.toMatch(/signed in as/i);
  });

  it("links an administrator to the AI service settings", async () => {
    const nav = await header("admin");
    const link = Array.from(nav.querySelectorAll("a")).find(
      (a) => a.textContent === "AI service",
    );
    expect(link?.getAttribute("href")).toBe("/admin/ai");
  });

  it.each(["editor", "client"] as const)(
    "shows no AI service link to %s",
    async (r) => {
      const nav = await header(r);
      expect(nav.textContent).not.toMatch(/AI service/);
    },
  );

  it("builds the navigation on the Sidebar", async () => {
    const nav = await header("admin");
    expect(nav.closest("[data-slot=sidebar]")).toBeTruthy();
    expect(nav.querySelector("a")?.getAttribute("data-slot")).toBe(
      "sidebar-menu-button",
    );
    expect(screen.getByRole("button", { name: "Toggle Sidebar" })).toBeTruthy();
  });

  it("marks the current page and no other", async () => {
    pathname = "/admin/ai";
    const nav = await header("admin");
    const current = nav.querySelectorAll("[aria-current=page]");
    expect(Array.from(current).map((a) => a.textContent)).toEqual([
      "AI service",
    ]);
  });

  it("keeps Companies marked inside a company", async () => {
    pathname = "/companies/c1/export";
    await header("admin");
    expect(
      screen
        .getByRole("link", { name: "Companies" })
        .getAttribute("aria-current"),
    ).toBe("page");
  });

  it("puts one Account Menu button in the Sidebar footer, closed at first", async () => {
    await header("admin");
    const footer = document.querySelector("[data-slot=sidebar-footer]")!;
    const trigger = footer.querySelector("button[aria-haspopup=menu]")!;
    expect(trigger.textContent).toBe("Account Menu");
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    // No loose Sign Out button any more.
    expect(footer.querySelector("button[type=submit]")).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Sign Out" })).toBeNull();
  });

  it("holds the email, an Account link and a Title Case Sign Out in the menu", async () => {
    await header("admin");
    await openMenu();
    const menu = await screen.findByRole("menu", { hidden: true });
    expect(menu.textContent).toContain("a@local.test");
    expect(menu.getAttribute("aria-labelledby")).toBe(
      screen.getByRole("button", { name: "Account Menu" }).id,
    );
    const account = screen.getByRole("menuitem", {
      hidden: true,
      name: "Account",
    });
    expect(account.getAttribute("href")).toBe("/account");
    expect(
      screen.getByRole("menuitem", { hidden: true, name: "Sign Out" })
        .textContent,
    ).toBe("Sign Out");
  });

  it("runs the sign-out action from the menu item", async () => {
    await header("admin");
    await openMenu();
    const item = await screen.findByRole("menuitem", {
      hidden: true,
      name: "Sign Out",
    });
    await act(async () => {
      fireEvent.click(item);
    });
    expect(signOutAction).toHaveBeenCalledTimes(1);
  });

  it("opens with the keyboard, closes on Escape and gives focus back to the trigger", async () => {
    await header("admin");
    const trigger = screen.getByRole("button", { name: "Account Menu" });
    trigger.focus();
    await act(async () => {
      fireEvent.keyDown(trigger, { key: "Enter" });
      fireEvent.click(trigger);
    });
    const menu = await screen.findByRole("menu", { hidden: true });
    await act(async () => {
      fireEvent.keyDown(menu, { key: "Escape" });
    });
    expect(screen.queryByRole("menu", { hidden: true })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("passes axe with the menu open", async () => {
    await header("admin");
    await openMenu();
    await screen.findByRole("menu", { hidden: true });
    await expectNoA11yViolations(document.body);
  });

  it("has a skip link as the first stop, and draws no <main> of its own", async () => {
    await header("admin");
    const skip = screen.getByRole("link", { name: "Skip to main content" });
    expect(skip.getAttribute("href")).toBe("#main");
    const first = document.querySelector("a[href], button, input");
    expect(first).toBe(skip);
    expect(document.querySelector("main")).toBeNull();
  });

  it("writes no cookie when the Sidebar is toggled", async () => {
    await header("admin");
    fireEvent.click(screen.getByRole("button", { name: "Toggle Sidebar" }));
    expect(document.cookie).toBe("");
  });

  it("has no Control+B shortcut (the editor uses it for bold)", async () => {
    await header("admin");
    const sidebar = document.querySelector("[data-slot=sidebar]")!;
    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    expect(sidebar.getAttribute("data-state")).toBe("expanded");
  });

  it("passes axe", async () => {
    await header("admin");
    await expectNoA11yViolations(document.body);
  });
});

describe("the editor's frame", () => {
  const base = "src/app/(app)/(signed-in)";

  it("is under a layout that draws the account bar, not the Sidebar", () => {
    const layout = `${base}/(editor)/layout.tsx`;
    expect(existsSync(layout)).toBe(true);
    const source = readFileSync(layout, "utf8");
    expect(source).toContain("EditorAccountBar");
    expect(source).not.toContain("SignedInShell");
    expect(existsSync(`${base}/(editor)/sites/[siteId]/editor/page.tsx`)).toBe(
      true,
    );
  });

  it("has an account bar with the links, the email and Sign Out, and no Sidebar", async () => {
    role = "admin";
    render(await EditorAccountBar());
    const banner = screen.getByRole("banner");
    expect(banner.closest("[data-slot=sidebar]")).toBeNull();
    expect(document.querySelector("[data-slot=sidebar]")).toBeNull();
    const nav = screen.getByRole("navigation", { name: "Account" });
    expect(
      Array.from(nav.querySelectorAll("a")).map((a) => a.textContent),
    ).toEqual([
      "Account",
      "Companies",
      "People and access",
      "AI service",
      "Invite",
    ]);
    expect(banner.textContent).toContain("a@local.test");
    expect(banner.querySelector("button[type=submit]")?.textContent).toBe(
      "Sign Out",
    );
  });

  it("hides Companies from a client", async () => {
    role = "client";
    render(await EditorAccountBar());
    expect(screen.queryByRole("link", { name: "Companies" })).toBeNull();
  });
});
