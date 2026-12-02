import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ContinueSite } from "@/crm/generation/ContinueSite";
import type { SiteView } from "@/crm/generation/types";
import { expectNoA11yViolations } from "../helpers/axe";
import { bakery } from "../ai/helpers";

// P3.15: coming back to a saved site. A site with only its answers shows the
// same panel as right after saving; a written site shows the latest version.

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const SITE_ID = "6f1f4c0e-2b1d-4c53-9d1e-0a1b2c3d4e5f";
const view = (version: number, withSections: boolean): SiteView => ({
  siteId: SITE_ID,
  version,
  pages: withSections
    ? [
        {
          id: "page_home",
          title: "Home",
          sections: [{ id: "sec_home_hero", type: "hero" }],
        },
      ]
    : [],
});
const button = (name: string | RegExp) => screen.getByRole("button", { name });

describe("ContinueSite", () => {
  it("offers Write My Site, Edit Answers and the editor for a site that has only its answers", async () => {
    const run = vi.fn().mockResolvedValue({ ok: false, code: "ai_not_set_up" });
    render(
      <ContinueSite
        answers={bakery()}
        site={view(1, false)}
        written={false}
        run={run}
      />,
    );
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      "Your answers are saved",
    );
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(button("Write My Site"));
    expect(run).toHaveBeenCalledWith({
      kind: "write",
      siteId: SITE_ID,
      baseVersion: 1,
    });
    await act(async () => undefined);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      "The AI is not set up yet",
    );
  });

  it("goes to the saved answers to edit them", () => {
    router.push.mockReset();
    render(
      <ContinueSite
        answers={bakery()}
        site={view(1, false)}
        written={false}
        run={vi.fn()}
      />,
    );
    fireEvent.click(button("Edit Answers"));
    expect(router.push).toHaveBeenCalledWith(`/sites/${SITE_ID}/answers`);
  });

  it("shows the latest version, with its sections to write again, for a written site", () => {
    render(
      <ContinueSite
        answers={bakery()}
        site={view(2, true)}
        written
        run={vi.fn()}
      />,
    );
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      "The latest version of the site",
    );
    expect(button("Write the Whole Site Again")).toBeTruthy();
  });

  it("has no accessibility violations in either state", async () => {
    const first = render(
      <ContinueSite
        answers={bakery()}
        site={view(1, false)}
        written={false}
        run={vi.fn()}
      />,
    );
    await expectNoA11yViolations(first.container);
    first.unmount();
    const second = render(
      <ContinueSite
        answers={bakery()}
        site={view(2, true)}
        written
        run={vi.fn()}
      />,
    );
    await expectNoA11yViolations(second.container);
  });
});
