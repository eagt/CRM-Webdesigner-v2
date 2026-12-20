import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReviewStatusPanel } from "@/crm/review/ReviewStatusPanel";
import { NOTES_BOX_ID } from "@/crm/review/strings";
import type {
  ReviewOutcome,
  ReviewState,
  ReviewStatus,
} from "@/crm/review/review-state";
import { expectNoA11yViolations } from "../helpers/axe";

// P6.4: the review panel. The rules are in `tests/integration/review-states.test.ts`.

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const P = "11111111-1111-4111-8111-111111111111";
const S = "22222222-2222-4222-8222-222222222222";
const ME = "33333333-3333-4333-8333-333333333333";

const status = (
  state: ReviewState,
  steps: ReviewStatus["steps"] = [],
): ReviewStatus => ({
  state,
  latestVersion: 3,
  steps,
});
const step = (over: Partial<ReviewStatus["steps"][number]> = {}) => ({
  id: "s1",
  version: 3,
  kind: "requested" as const,
  actorId: ME,
  actorRole: "team" as const,
  note: null,
  createdAt: "2026-11-29T10:00:00Z",
  ...over,
});
const ok = async (): Promise<ReviewOutcome> => ({
  ok: true,
  id: "x",
});

function panel(
  state: ReviewState,
  opts: {
    canRequest?: boolean;
    shown?: number;
    steps?: ReviewStatus["steps"];
    request?: (request: unknown) => Promise<ReviewOutcome>;
    decide?: (request: unknown) => Promise<ReviewOutcome>;
  } = {},
) {
  const request = vi.fn(opts.request ?? ok);
  const decide = vi.fn(opts.decide ?? ok);
  return {
    request,
    decide,
    ...render(
      <ReviewStatusPanel
        companyId={P}
        siteId={S}
        status={status(state, opts.steps)}
        shownVersion={opts.shown ?? 3}
        canRequest={opts.canRequest ?? true}
        viewerId={ME}
        actions={{ request, decide }}
      />,
    ),
  };
}

beforeEach(() => refresh.mockClear());

describe("ReviewStatusPanel, live", () => {
  it("shows a red pill when changes were asked for, and a green one when approved", () => {
    const { unmount } = panel("changes_requested");
    const red = screen.getByText("Version 3 - Changes requested");
    expect(red.getAttribute("data-state")).toBe("changes_requested");
    unmount();
    panel("approved");
    const green = screen.getByText("Version 3 - Approved");
    expect(green.getAttribute("data-state")).toBe("approved");
  });

  it("checks for a new review state every few seconds while the page is open, so the other side's decision shows without a reload", () => {
    vi.useFakeTimers();
    try {
      panel("requested", { canRequest: true });
      expect(refresh).not.toHaveBeenCalled();
      vi.advanceTimersByTime(5000);
      expect(refresh).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(5000);
      expect(refresh).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops checking when the panel goes away", () => {
    vi.useFakeTimers();
    try {
      const { unmount } = panel("requested");
      unmount();
      vi.advanceTimersByTime(20000);
      expect(refresh).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ReviewStatusPanel", () => {
  it("none: the team may ask, with an optional note; a client is told the team will ask", async () => {
    const { request, container } = panel("none");
    expect(
      screen.getByText("No review has been asked for on version 3."),
    ).toBeTruthy();
    fireEvent.change(
      screen.getByLabelText("Note for the reviewer (optional)"),
      {
        target: { value: " Please check the menu " },
      },
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Ask for a Review" }));
    });
    expect(request).toHaveBeenCalledWith({
      companyId: P,
      siteId: S,
      version: 3,
      note: "Please check the menu",
    });
    expect(refresh).toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it("none, as a client: no way to ask, and neither message about a review that was not asked", () => {
    panel("none", { canRequest: false });
    expect(
      screen.queryByRole("button", { name: "Ask for a Review" }),
    ).toBeNull();
    expect(screen.queryByText(/No review has been asked/)).toBeNull();
    expect(screen.queryByText(/team will ask you/)).toBeNull();
    // The steps below stay.
    expect(screen.getByText("Review steps")).toBeTruthy();
  });

  it("requested: anyone approves in one click", async () => {
    const { decide, container } = panel("requested", { canRequest: false });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Approve this Version" }),
      );
    });
    expect(decide).toHaveBeenCalledWith({
      companyId: P,
      siteId: S,
      version: 3,
      decision: "approved",
    });
    expect(refresh).toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it("requested: a pill beside the heading, and three buttons; no yellow line, no change box", () => {
    panel("requested", { canRequest: false });
    expect(screen.getByText("Version 3 - Awaiting review")).toBeTruthy();
    expect(
      screen.queryByText("Version 3 is waiting for your review."),
    ).toBeNull();
    for (const name of [
      "Approve this Version",
      "Send for Changes",
      "Extra Comments",
    ]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
    expect(screen.queryByLabelText("What needs to change?")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Ask for Changes" }),
    ).toBeNull();
  });

  it("requested, as the team: the pill shows, but the three buttons are the client's, not the team's", () => {
    panel("requested", { canRequest: true });
    expect(screen.getByText("Version 3 - Awaiting review")).toBeTruthy();
    for (const name of [
      "Approve this Version",
      "Send for Changes",
      "Extra Comments",
    ]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });

  it("requested: Send for Changes sends the decision in one click, pointing at the comments", async () => {
    const { decide } = panel("requested", { canRequest: false });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send for Changes" }));
    });
    expect(decide).toHaveBeenCalledWith({
      companyId: P,
      siteId: S,
      version: 3,
      decision: "changes_requested",
      note: "Changes asked for. See the comments on the page and the company notes.",
    });
  });

  it("requested: Extra Comments takes the person to the company notes box", () => {
    const notes = document.createElement("textarea");
    notes.id = NOTES_BOX_ID;
    document.body.appendChild(notes);
    panel("requested", { canRequest: false });
    fireEvent.click(screen.getByRole("button", { name: "Extra Comments" }));
    expect(document.activeElement).toBe(notes);
    notes.remove();
  });

  it("approved: nothing more to do; changes asked for: the team may ask again", () => {
    const { unmount } = panel("approved");
    expect(screen.getByText("Version 3 is approved.")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Approve this Version" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Ask for a Review" }),
    ).toBeNull();
    unmount();
    panel("changes_requested");
    // The team sent no such message to itself: the client asked for the changes.
    expect(
      screen.queryByText(/Changes were asked for on version 3/),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Ask for a Review" }),
    ).toBeTruthy();
  });

  it("changes asked for: the client sees the message in green, with a close button, and it closes after 5 seconds", () => {
    vi.useFakeTimers();
    try {
      panel("changes_requested", { canRequest: false });
      const line = screen.getByText(/Changes were asked for on version 3/);
      expect(line.closest("[data-tone]")?.getAttribute("data-tone")).toBe(
        "success",
      );
      expect(
        screen.getByRole("button", { name: "Close Message" }),
      ).toBeTruthy();
      act(() => void vi.advanceTimersByTime(5100));
      expect(
        screen.queryByText(/Changes were asked for on version 3/),
      ).toBeNull();
      // The pill still says where the review stands.
      expect(screen.getByText("Version 3 - Changes requested")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("approved: the message closes by itself too, and the pill stays", () => {
    vi.useFakeTimers();
    try {
      panel("approved");
      expect(screen.getByText("Version 3 is approved.")).toBeTruthy();
      act(() => void vi.advanceTimersByTime(5100));
      expect(screen.queryByText("Version 3 is approved.")).toBeNull();
      expect(screen.getByText("Version 3 - Approved")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says when an older version is shown that the review is about the latest", () => {
    panel("requested", { shown: 1 });
    expect(
      screen.getByText(/looking at version 1.*latest version, 3/),
    ).toBeTruthy();
  });

  it("lists the steps with who, which version, and the note", async () => {
    const { container } = panel("changes_requested", {
      steps: [
        step({
          id: "b",
          kind: "changes_requested",
          actorRole: "client",
          actorId: "x",
          note: "Bigger logo",
        }),
        step({ id: "a", note: "Please look" }),
      ],
    });
    const items = screen.getAllByRole("listitem");
    expect(within(items[0]).getByText("Changes asked for")).toBeTruthy();
    expect(within(items[0]).getByText(/Client/)).toBeTruthy();
    expect(within(items[0]).getByText("Bigger logo")).toBeTruthy();
    expect(within(items[1]).getByText(/Team member \(you\)/)).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("each step card is: the day and version; what and who; the note", () => {
    panel("changes_requested", {
      steps: [
        step({
          id: "b",
          kind: "changes_requested",
          actorRole: "client",
          actorId: ME,
          version: 4,
          createdAt: "2026-12-20T12:12:00Z",
          note: "Bigger logo",
        }),
      ],
    });
    const lines = Array.from(
      screen.getByRole("listitem").querySelectorAll("p"),
    ).map((p) => p.textContent);
    expect(lines).toEqual([
      "20 Dec 2026 · Version 4",
      "Changes asked for: Client (you)",
      "Bigger logo",
    ]);
  });

  it.each([
    ["stale", /newer version/],
    ["wrong_state", /Someone else already/],
    ["not_allowed", /Only the team/],
    ["failed", /did not work/],
  ] as const)(
    "a refusal (%s) is an alert in words, and nothing refreshes",
    async (code, words) => {
      const decide = vi.fn(async () => ({ ok: false as const, code }));
      const { container } = panel("requested", { decide, canRequest: false });
      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "Approve this Version" }),
        );
      });
      expect(screen.getByRole("alert").textContent).toMatch(words);
      expect(
        screen.getByRole("button", { name: "Close Message" }),
      ).toBeTruthy();
      expect(refresh).not.toHaveBeenCalled();
      await expectNoA11yViolations(container);
    },
  );
});
