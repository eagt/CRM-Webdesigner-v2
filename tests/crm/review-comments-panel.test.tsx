import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CommentsPanel,
  type CommentsPanelProps,
  type ReviewActions,
} from "@/crm/review/CommentsPanel";
import type { CommentThread } from "@/crm/review/comments";
import { SiteReview } from "@/crm/review/SiteReview";
import { fixtureSpec } from "../renderer/helpers";
import { expectNoA11yViolations } from "../helpers/axe";

// P6.2: the comment form and the threads. The rules behind them are in
// `tests/integration/review-comments.test.ts`.

const refresh = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, replace }),
}));

const PROJECT = "11111111-1111-4111-8111-111111111111";
const SITE = "22222222-2222-4222-8222-222222222222";
const ME = "33333333-3333-4333-8333-333333333333";
const OTHER = "44444444-4444-4444-8444-444444444444";

const thread = (over: Partial<CommentThread> = {}): CommentThread => ({
  id: "c1",
  authorId: OTHER,
  authorRole: "client",
  body: "The heading is too small",
  createdAt: "2026-11-29T10:00:00Z",
  version: 2,
  sectionId: "sec_hero",
  pageSlug: "",
  point: null,
  quote: null,
  resolvedAt: null,
  resolvedByRole: null,
  replies: [],
  ...over,
});

const ok = { ok: true as const };
const actions = (): ReviewActions & {
  add: ReturnType<typeof vi.fn>;
  reply: ReturnType<typeof vi.fn>;
  resolve: ReturnType<typeof vi.fn>;
} => ({
  add: vi.fn(async () => ({ ok: true as const, id: "n" })),
  reply: vi.fn(async () => ({ ok: true as const, id: "n" })),
  resolve: vi.fn(async () => ok),
});

function panel(over: Partial<CommentsPanelProps> = {}) {
  const a = actions();
  const props: CommentsPanelProps = {
    projectId: PROJECT,
    siteId: SITE,
    shownVersion: 2,
    threads: [],
    sections: [
      { id: "sec_hero", label: "Home: Top banner, “Design”", pageSlug: "" },
      { id: "sec_about", label: "Home: About us", pageSlug: "" },
    ],
    viewerId: ME,
    actions: a,
    selectedSectionId: null,
    point: null,
    onSelectSection: vi.fn(),
    onClearPoint: vi.fn(),
    onShow: vi.fn(),
    pinNumbers: new Map(),
    ...over,
  };
  return { ...render(<CommentsPanel {...props} />), props, a };
}

beforeEach(() => {
  refresh.mockClear();
  replace.mockClear();
});

describe("the comment form", () => {
  it("is accessible, and sends the section, the point and the version, then refreshes", async () => {
    const { container, a } = panel({
      selectedSectionId: "sec_hero",
      point: { x: 0.2, y: 0.4 },
    });
    expect(screen.getByText(/Pinned to a point/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Your comment"), {
      target: { value: "  Make it bigger  " },
    });
    await expectNoA11yViolations(container);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send Comment" }));
    });
    expect(a.add).toHaveBeenCalledWith({
      projectId: PROJECT,
      siteId: SITE,
      version: 2,
      sectionId: "sec_hero",
      point: { x: 0.2, y: 0.4 },
      body: "  Make it bigger  ",
    });
    expect(refresh).toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain(
      "Your comment is sent.",
    );
    expect(
      (screen.getByLabelText("Your comment") as HTMLTextAreaElement).value,
    ).toBe("");
  });

  it("sends a comment about the whole site with no section and no point", async () => {
    const { a } = panel({ point: { x: 0.5, y: 0.5 } });
    fireEvent.change(screen.getByLabelText("Your comment"), {
      target: { value: "Love it" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send Comment" }));
    });
    expect(a.add.mock.calls[0][0]).toMatchObject({
      sectionId: null,
      point: null,
    });
  });

  it("will not send an empty comment, and choosing a section reports the choice", () => {
    const { props } = panel();
    expect(
      (
        screen.getByRole("button", {
          name: "Send Comment",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    fireEvent.change(screen.getByLabelText("What is your comment about?"), {
      target: { value: "sec_about" },
    });
    expect(props.onSelectSection).toHaveBeenCalledWith("sec_about");
  });

  it("says a refusal in an alert and keeps the text", async () => {
    const a = actions();
    a.add.mockResolvedValue({ ok: false, code: "failed" });
    const { container } = panel({ actions: a });
    fireEvent.change(screen.getByLabelText("Your comment"), {
      target: { value: "Keep me" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send Comment" }));
    });
    expect(screen.getByRole("alert").textContent).toMatch(/did not work/);
    expect(
      (screen.getByLabelText("Your comment") as HTMLTextAreaElement).value,
    ).toBe("Keep me");
    expect(refresh).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it("lets the person remove the pin", () => {
    const { props } = panel({
      selectedSectionId: "sec_hero",
      point: { x: 0.2, y: 0.4 },
    });
    fireEvent.click(screen.getByRole("button", { name: "Remove the Pin" }));
    expect(props.onClearPoint).toHaveBeenCalled();
  });
});

describe("the threads", () => {
  it("shows who, where, when, which version and the replies", async () => {
    const { container } = panel({
      threads: [
        thread({
          authorId: ME,
          authorRole: "team",
          replies: [
            {
              id: "r1",
              authorId: OTHER,
              authorRole: "client",
              body: "Thanks!",
              createdAt: "2026-11-29T11:00:00Z",
            },
          ],
        }),
        thread({ id: "c2", sectionId: "gone", version: 1, body: "Old one" }),
        thread({ id: "c3", sectionId: null, body: "About the site" }),
      ],
      pinNumbers: new Map([["c1", 1]]),
    });
    const items = screen
      .getAllByRole("listitem")
      .filter((li) => li.className.includes("thread"));
    const first = within(items[0]);
    expect(first.getByText("Team member (you)")).toBeTruthy();
    expect(first.getByText(/Pin 1:/)).toBeTruthy();
    expect(first.getByText(/Top banner/)).toBeTruthy();
    expect(first.getByText("Thanks!")).toBeTruthy();
    expect(first.queryByText(/on version/)).toBeNull(); // the version being viewed
    const second = within(items[1]);
    expect(second.getByText(/no longer on the site/)).toBeTruthy();
    expect(second.getByText(/on version 1/)).toBeTruthy();
    expect(within(items[2]).getByText(/The whole site/)).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("resolves an open thread and reopens a resolved one, then refreshes", async () => {
    const { a } = panel({
      threads: [
        thread(),
        thread({
          id: "c9",
          quote: null,
          resolvedAt: "2026-11-29T12:00:00Z",
          resolvedByRole: "admin",
        }),
      ],
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
    });
    expect(a.resolve).toHaveBeenCalledWith({
      projectId: PROJECT,
      commentId: "c1",
      resolved: true,
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    // Resolved threads sit in a closed block of their own.
    const block = screen.getByText("Resolved comments (1)").closest("details")!;
    expect(block.open).toBe(false);
    expect(
      within(block).getByText("Resolved by Administrator", { exact: false }),
    ).toBeTruthy();
    await act(async () => {
      fireEvent.click(within(block).getByRole("button", { name: "Reopen" }));
    });
    expect(a.resolve).toHaveBeenLastCalledWith({
      projectId: PROJECT,
      commentId: "c9",
      resolved: false,
    });
  });

  it("replies in the thread", async () => {
    const { a } = panel({ threads: [thread()] });
    fireEvent.change(screen.getByLabelText("Your reply"), {
      target: { value: "On it" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send Reply" }));
    });
    expect(a.reply).toHaveBeenCalledWith({
      projectId: PROJECT,
      parentId: "c1",
      body: "On it",
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("shows a thread's place on the page only when the section is still there", () => {
    const { props } = panel({
      threads: [thread(), thread({ id: "c2", sectionId: "gone" })],
    });
    const buttons = screen.getAllByRole("button", { name: "Show on the Page" });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    expect(props.onShow).toHaveBeenCalledWith(
      expect.objectContaining({ id: "c1" }),
    );
  });

  it("says plainly when there are no comments", () => {
    panel();
    expect(screen.getByText("No comments yet.")).toBeTruthy();
  });
});

describe("SiteReview", () => {
  const studio = fixtureSpec("valid-studio");
  const heroId = studio.pages[0].sections.find((s) => s.type === "hero")!.id;

  it("offers every section of the site by name, grouped by page title", () => {
    render(
      <SiteReview
        projectId={PROJECT}
        siteId={SITE}
        spec={studio}
        slug=""
        pages={studio.pages.map((p) => ({
          slug: p.slug,
          title: p.title,
          href: `/projects/${PROJECT}?page=${p.slug}`,
        }))}
        sectionCss={[]}
        shownVersion={1}
        threads={[]}
        viewerId={ME}
        actions={actions()}
      />,
    );
    const select = screen.getByLabelText("What is your comment about?");
    const labels = within(select)
      .getAllByRole("option")
      .map((o) => o.textContent);
    expect(labels[0]).toBe("The whole site");
    expect(labels.some((l) => l?.includes("Top banner"))).toBe(true);
    // Choosing a section in the form reaches the comment that is sent.
    fireEvent.change(select, { target: { value: heroId } });
    expect((select as HTMLSelectElement).value).toBe(heroId);
  });

  it("opens the page a thread is on, and chooses its section", () => {
    const pages = studio.pages.map((p) => ({
      slug: p.slug,
      title: p.title,
      href: `/projects/${PROJECT}?page=${p.slug}`,
    }));
    const onPage = studio.pages[1];
    const sectionId = onPage.sections[0].id;
    render(
      <SiteReview
        projectId={PROJECT}
        siteId={SITE}
        spec={studio}
        slug=""
        pages={pages}
        sectionCss={[]}
        shownVersion={1}
        threads={[thread({ sectionId, pageSlug: onPage.slug, version: 1 })]}
        viewerId={ME}
        actions={actions()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Show on the Page" }));
    expect(replace).toHaveBeenCalledWith(
      `/projects/${PROJECT}?page=${onPage.slug}`,
      {
        scroll: false,
      },
    );
    expect(
      (
        screen.getByLabelText(
          "What is your comment about?",
        ) as HTMLSelectElement
      ).value,
    ).toBe(sectionId);
  });
});
