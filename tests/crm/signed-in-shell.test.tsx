import { existsSync, readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
afterEach(cleanup);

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

  it("puts the email and a Title Case Sign Out in the Sidebar footer", async () => {
    await header("admin");
    const footer = document.querySelector("[data-slot=sidebar-footer]")!;
    expect(footer.textContent).toContain("a@local.test");
    expect(footer.querySelector("button[type=submit]")?.textContent).toBe(
      "Sign Out",
    );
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
