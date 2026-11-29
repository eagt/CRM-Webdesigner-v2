import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReviewStatusPanel } from "@/crm/review/ReviewStatusPanel";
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
        projectId={P}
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
      fireEvent.click(screen.getByRole("button", { name: "Ask for a review" }));
    });
    expect(request).toHaveBeenCalledWith({
      projectId: P,
      siteId: S,
      version: 3,
      note: "Please check the menu",
    });
    expect(refresh).toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it("none, as a client: no way to ask", () => {
    panel("none", { canRequest: false });
    expect(
      screen.queryByRole("button", { name: "Ask for a review" }),
    ).toBeNull();
    expect(screen.getByText(/team will ask you/)).toBeTruthy();
  });

  it("requested: anyone approves in one click", async () => {
    const { decide, container } = panel("requested", { canRequest: false });
    expect(
      screen.getByText("Version 3 is waiting for your review."),
    ).toBeTruthy();
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Approve this version" }),
      );
    });
    expect(decide).toHaveBeenCalledWith({
      projectId: P,
      siteId: S,
      version: 3,
      decision: "approved",
    });
    expect(refresh).toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it("requested: asking for changes needs a note, and sends it", async () => {
    const { decide } = panel("requested");
    const send = screen.getByRole("button", {
      name: "Ask for changes",
    }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("What needs to change?"), {
      target: { value: "Bigger logo" },
    });
    await act(async () => {
      fireEvent.click(send);
    });
    expect(decide).toHaveBeenCalledWith({
      projectId: P,
      siteId: S,
      version: 3,
      decision: "changes_requested",
      note: "Bigger logo",
    });
  });

  it("approved: nothing more to do; changes asked for: the team may ask again", () => {
    const { unmount } = panel("approved");
    expect(screen.getByText("Version 3 is approved.")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Approve this version" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Ask for a review" }),
    ).toBeNull();
    unmount();
    panel("changes_requested");
    expect(
      screen.getByText(/Changes were asked for on version 3/),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Ask for a review" }),
    ).toBeTruthy();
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

  it.each([
    ["stale", /newer version/],
    ["wrong_state", /Someone else already/],
    ["not_allowed", /Only the team/],
    ["failed", /did not work/],
  ] as const)(
    "a refusal (%s) is an alert in words, and nothing refreshes",
    async (code, words) => {
      const decide = vi.fn(async () => ({ ok: false as const, code }));
      const { container } = panel("requested", { decide });
      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "Approve this version" }),
        );
      });
      expect(screen.getByRole("alert").textContent).toMatch(words);
      expect(refresh).not.toHaveBeenCalled();
      await expectNoA11yViolations(container);
    },
  );
});
