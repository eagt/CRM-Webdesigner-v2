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

const COMPANY = "11111111-1111-4111-8111-111111111111";
const SITE = "22222222-2222-4222-8222-222222222222";
const ME = "33333333-3333-4333-8333-333333333333";
const OTHER = "44444444-4444-4444-8444-444444444444";

const thread = (over: Partial<CommentThread> = {}): CommentThread => ({
  id: "c1",
  pinNumber: 1,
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
    companyId: COMPANY,
    siteId: SITE,
    shownVersion: 2,
    threads: [],
    sections: [
      { id: "sec_hero", label: "Home: Top banner, “Design”", pageSlug: "" },
      { id: "sec_about", label: "Home: About us", pageSlug: "" },
    ],
    viewerId: ME,
    actions: a,
    onShow: vi.fn(),
    pinNumbers: new Map(),
    ...over,
  };
  return { ...render(<CommentsPanel {...props} />), props, a };
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  refresh.mockClear();
  replace.mockClear();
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
      .filter((li) => li.querySelector('[data-slot="card"]'));
    const first = within(items[0]);
    expect(first.getByText("Comment")).toBeTruthy();
    expect(first.getByText(/Team member \(you\)/)).toBeTruthy();
    expect(first.getByText(/Pin 1:/)).toBeTruthy();
    expect(first.getByText(/Top banner/)).toBeTruthy();
    expect(first.getByText("Thanks!")).toBeTruthy();
    const second = within(items[1]);
    expect(second.getByText(/no longer on the site/)).toBeTruthy();
    expect(second.getByText(/Version 1/)).toBeTruthy();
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
      companyId: COMPANY,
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
      companyId: COMPANY,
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
      companyId: COMPANY,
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

  it("brings an opened card into view only when asked (a click on a pin), not after Show on the Page", () => {
    const open = thread({ id: "t1" });
    const view = Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    const first = panel({ threads: [open], openThreadId: "t1" });
    expect(view).toHaveBeenCalledTimes(1);
    first.unmount();
    view.mockClear();
    panel({
      threads: [open],
      openThreadId: "t1",
      scrollOpenCard: false,
    });
    expect(view).not.toHaveBeenCalled();
  });

  it("says plainly when there are no comments", () => {
    panel();
    expect(screen.getByText("No comments yet.")).toBeTruthy();
  });
});

describe("SiteReview", () => {
  const studio = fixtureSpec("valid-studio");

  it("names a thread's place by page title and section", () => {
    const sectionId = studio.pages[0].sections[0].id;
    render(
      <SiteReview
        companyId={COMPANY}
        siteId={SITE}
        spec={studio}
        slug=""
        pages={studio.pages.map((p) => ({
          slug: p.slug,
          title: p.title,
          href: `/companies/${COMPANY}?page=${p.slug}`,
        }))}
        sectionCss={[]}
        shownVersion={1}
        threads={[
          thread({ sectionId, pageSlug: studio.pages[0].slug, version: 1 }),
        ]}
        viewerId={ME}
        actions={actions()}
      />,
    );
    expect(screen.getByText(/Top banner/)).toBeTruthy();
    expect(screen.queryByText(/no longer on the site/)).toBeNull();
  });

  it("marks the comment whose Show on the Page was pressed, and only that one", () => {
    const onPage = studio.pages[0];
    const sectionId = onPage.sections[0].id;
    render(
      <SiteReview
        companyId={COMPANY}
        siteId={SITE}
        spec={studio}
        slug=""
        pages={studio.pages.map((p) => ({
          slug: p.slug,
          title: p.title,
          href: `/companies/${COMPANY}?page=${p.slug}`,
        }))}
        sectionCss={[]}
        shownVersion={1}
        threads={[
          thread({
            id: "a",
            body: "First one",
            sectionId,
            pageSlug: onPage.slug,
            version: 1,
          }),
          thread({
            id: "b",
            body: "Second one",
            sectionId,
            pageSlug: onPage.slug,
            version: 1,
          }),
        ]}
        viewerId={ME}
        actions={actions()}
      />,
    );
    const card = (text: string) => screen.getByText(text).closest("li")!;
    expect(card("Second one").getAttribute("aria-current")).toBeNull();
    fireEvent.click(
      within(card("Second one")).getByRole("button", {
        name: "Show on the Page",
      }),
    );
    expect(card("Second one").getAttribute("aria-current")).toBe("true");
    expect(card("First one").getAttribute("aria-current")).toBeNull();
  });

  it("opens the page a thread is on", () => {
    const pages = studio.pages.map((p) => ({
      slug: p.slug,
      title: p.title,
      href: `/companies/${COMPANY}?page=${p.slug}`,
    }));
    const onPage = studio.pages[1];
    const sectionId = onPage.sections[0].id;
    render(
      <SiteReview
        companyId={COMPANY}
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
      `/companies/${COMPANY}?page=${onPage.slug}`,
      {
        scroll: false,
      },
    );
  });
});
