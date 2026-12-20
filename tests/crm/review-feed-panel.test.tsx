import { fireEvent, render, screen, within } from "@testing-library/react";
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
    fireEvent.click(
      screen.getByRole("button", { name: "See Activity History" }),
    );
    const rows = screen.getAllByRole("listitem");
    expect(rows[0].textContent).toContain("Team member (you)");
    expect(rows[0].textContent).toContain("Version 2");
    expect(rows[0].textContent).toContain("Approved the site");
    expect(rows[1].textContent).toContain("Client");
    expect(screen.getByText("We close on Mondays")).toBeTruthy();
    expect(rows[2].textContent).toContain("Someone");
    await expectNoA11yViolations(container);
  });

  it("hides the history until the button is pressed, and the button can hide it again", () => {
    render(<FeedPanel viewerId={ME} items={[item()]} />);
    expect(screen.queryByText("We close on Mondays")).toBeNull();
    const button = screen.getByRole("button", { name: "See Activity History" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(button);
    expect(screen.getByText("We close on Mondays")).toBeTruthy();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(button);
    expect(screen.queryByText("We close on Mondays")).toBeNull();
  });

  it("each card has three lines: the day and version; what and who; the text", () => {
    render(
      <FeedPanel
        viewerId={ME}
        items={[
          item({
            kind: "comment",
            version: 4,
            createdAt: "2026-12-19T19:15:00Z",
          }),
        ]}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "See Activity History" }),
    );
    const lines = Array.from(
      screen.getByRole("listitem").querySelectorAll("p"),
    ).map((p) => p.textContent);
    expect(lines).toEqual([
      "19 Dec 2026 · Version 4",
      "Commented: Client",
      "We close on Mondays",
    ]);
  });

  it("says the list is the changes made to the project, newest first", () => {
    render(<FeedPanel viewerId={ME} items={[item()]} />);
    expect(
      screen.getByText("Changes made to this project, newest first."),
    ).toBeTruthy();
  });

  it("says plainly when nothing has happened", () => {
    render(<FeedPanel viewerId={ME} items={[]} />);
    fireEvent.click(
      screen.getByRole("button", { name: "See Activity History" }),
    );
    expect(screen.getByText("Nothing has happened yet.")).toBeTruthy();
  });
});
