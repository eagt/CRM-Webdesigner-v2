import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// The signed-in header no longer carries "New site": it lives on the
// Companies page. Role by role, the links are the ones below.

let role: "admin" | "client" | "editor" = "admin";

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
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

import { SignedInShell } from "@/crm/auth/SignedInShell";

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
});
