import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FeedPanel } from "@/crm/review/FeedPanel";
import type { FeedItem } from "@/crm/review/feed";
import { expectNoA11yViolations } from "../helpers/axe";

// P6.6: the feed screen. What goes into it is tested in `tests/integration/review-feed.test.ts`.

const ME = "22222222-2222-4222-8222-222222222222";
const item = (over: Partial<FeedItem> = {}): FeedItem => ({
  key: "note:1",
  kind: "note",
  actorId: "33333333-3333-4333-8333-333333333333",
  actorRole: "client",
  text: "We close on Mondays",
  version: null,
  createdAt: "2026-11-29T10:00:00Z",
  ...over,
});

describe("FeedPanel", () => {
  it("says who did what, on which version and when, and is accessible", async () => {
    const { container } = render(
      <FeedPanel
        viewerId={ME}
        items={[
          item({
            key: "review:1",
            kind: "approved",
            actorId: ME,
            actorRole: "team",
            text: "",
            version: 2,
          }),
          item(),
          item({
            key: "version:1",
            kind: "version",
            actorRole: null,
            text: "",
          }),
        ]}
      />,
    );
    const rows = screen.getAllByRole("listitem");
    expect(within(rows[0]).getByText("Team member (you)")).toBeTruthy();
    expect(rows[0].textContent).toContain("approved the site · version 2");
    expect(within(rows[1]).getByText("Client")).toBeTruthy();
    expect(screen.getByText("We close on Mondays")).toBeTruthy();
    expect(within(rows[2]).getByText("Someone")).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("says plainly when nothing has happened", () => {
    render(<FeedPanel viewerId={ME} items={[]} />);
    expect(screen.getByText("Nothing has happened yet.")).toBeTruthy();
  });
});
