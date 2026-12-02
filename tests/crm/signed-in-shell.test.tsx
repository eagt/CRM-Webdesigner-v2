import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// The signed-in header no longer carries "New site": it lives on the
// Projects page. Role by role, the links are the ones below.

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
      expect(screen.getByRole("link", { name: "Projects" })).toBeTruthy();
    },
  );
});
