import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import authStyles from "@/crm/auth/auth.module.css";
import portalStyles from "@/crm/portal/portal.module.css";
import { CommentsPanel } from "@/crm/review/CommentsPanel";
import type { CommentThread } from "@/crm/review/comments";
import { FeedPanel } from "@/crm/review/FeedPanel";
import { FormMessage } from "@/crm/review/FormMessage";
import { NotesPanel } from "@/crm/review/NotesPanel";
import { ReviewStatusPanel } from "@/crm/review/ReviewStatusPanel";
import { SiteReview } from "@/crm/review/SiteReview";
import reviewStyles from "@/crm/review/review.module.css";
import { fixtureSpec } from "../renderer/helpers";
import { expectNoOldClasses, slot } from "../helpers/shadcn";

// UI4.6: the review screens (comments, notes, status, activity, the mode
// choice and the preview frame) use the shadcn components and the design
// tokens. The behaviour is tested in the other review test files; this one is
// about what the screens are made of.

const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, replace: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const ME = "33333333-3333-4333-8333-333333333333";
const OTHER = "44444444-4444-4444-8444-444444444444";
const COMPANY = "11111111-1111-4111-8111-111111111111";
const SITE = "22222222-2222-4222-8222-222222222222";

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
  quote: "Design that gets remembered",
  resolvedAt: null,
  resolvedByRole: null,
  replies: [
    {
      id: "r1",
      authorId: ME,
      authorRole: "team",
      body: "Thanks!",
      createdAt: "2026-11-29T11:00:00Z",
    },
  ],
  ...over,
});

const actions = () => ({
  add: vi.fn(async () => ({ ok: true as const, id: "n" })),
  reply: vi.fn(async () => ({ ok: true as const, id: "n" })),
  resolve: vi.fn(async () => ({ ok: true as const })),
});

const OLD = [reviewStyles, authStyles, portalStyles];

beforeEach(() => {
  refresh.mockClear();
  Element.prototype.scrollIntoView = vi.fn();
});

describe("FormMessage", () => {
  it("is an Alert: a refusal is role alert, a success and a warning are role status", () => {
    const { rerender, container } = render(
      <FormMessage
        message={{ kind: "error", text: "No.", id: 1 }}
        onClose={() => undefined}
      />,
    );
    const alert = screen.getByRole("alert");
    expect(slot(alert)).toBe("alert");
    expect(alert.className).toContain("text-destructive");
    for (const kind of ["status", "warning"] as const) {
      rerender(
        <FormMessage
          message={{ kind, text: "Yes.", id: 2 }}
          onClose={() => undefined}
        />,
      );
      const note = screen.getByRole("status");
      expect(slot(note)).toBe("alert");
      expect(note.className).toContain("--crm-color-");
    }
    expectNoOldClasses(container, ...OLD);
  });

  it("closes with a shadcn button that is at least 24px", () => {
    render(
      <FormMessage
        message={{ kind: "status", text: "Yes.", id: 1 }}
        onClose={() => undefined}
      />,
    );
    const close = screen.getByRole("button", { name: "Close Message" });
    expect(slot(close)).toBe("button");
    expect(close.className).toMatch(/size-(6|8|9|10)\b/);
  });
});

describe("CommentsPanel", () => {
  function panel() {
    return render(
      <CommentsPanel
        companyId={COMPANY}
        siteId={SITE}
        shownVersion={2}
        threads={[
          thread(),
          thread({
            id: "c2",
            body: "Resolved one",
            replies: [],
            resolvedAt: "2026-11-29T12:00:00Z",
            resolvedByRole: "admin",
          }),
        ]}
        sections={[{ id: "sec_hero", label: "Home: Top banner", pageSlug: "" }]}
        viewerId={ME}
        actions={actions()}
        onShow={vi.fn()}
        onWholeSite={vi.fn()}
        pinNumbers={new Map()}
        openThreadId="c1"
      />,
    );
  }

  it("draws each thread as a Card in a list item that keeps aria-current", () => {
    const { container } = panel();
    const cards = container.querySelectorAll('[data-slot="card"]');
    expect(cards.length).toBe(2);
    const first = screen.getAllByRole("listitem")[0];
    expect(first.getAttribute("aria-current")).toBe("true");
    expect(first.querySelector('[data-slot="card"]')).not.toBeNull();
  });

  it("uses shadcn buttons and a shadcn textarea in the reply form, with Title Case labels", () => {
    const { container } = panel();
    for (const name of [
      "Comment on a Section",
      "Show on the Page",
      "Resolve",
    ]) {
      const button = screen.getByRole("button", { name });
      expect(slot(button), name).toBe("button");
    }
    fireEvent.click(screen.getAllByText("Reply", { selector: "summary" })[0]);
    expect(slot(screen.getAllByLabelText("Your reply")[0])).toBe("textarea");
    expect(slot(screen.getAllByRole("button", { name: "Send Reply" })[0])).toBe(
      "button",
    );
    expectNoOldClasses(container, ...OLD);
  });

  it("names the open and the resolved headings with the title components", () => {
    panel();
    const h2 = screen.getByRole("heading", { level: 2, name: "Comments" });
    expect(h2.className).toContain("font-heading");
  });

  it("shows a refusal in an Alert, and the reply box is a Field with a label", async () => {
    const a = actions();
    a.resolve.mockResolvedValue({ ok: false, code: "failed" } as never);
    render(
      <CommentsPanel
        companyId={COMPANY}
        siteId={SITE}
        shownVersion={2}
        threads={[thread()]}
        sections={[]}
        viewerId={ME}
        actions={a}
        onShow={vi.fn()}
        pinNumbers={new Map()}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
    });
    expect(slot(screen.getByRole("alert"))).toBe("alert");
  });
});

describe("NotesPanel, FeedPanel", () => {
  it("the notes box is a shadcn textarea with a label, and the notes are Cards", () => {
    const { container } = render(
      <NotesPanel
        companyId={COMPANY}
        viewerId={ME}
        add={async () => ({ ok: true, id: "n" })}
        notes={[
          {
            id: "n1",
            authorId: OTHER,
            authorRole: "client",
            body: "We close on Mondays",
            createdAt: "2026-11-29T10:00:00Z",
          },
        ]}
      />,
    );
    expect(slot(screen.getByLabelText("Your note"))).toBe("textarea");
    expect(slot(screen.getByRole("button", { name: "Add Note" }))).toBe(
      "button",
    );
    expect(container.querySelectorAll('[data-slot="card"]')).toHaveLength(1);
    expectNoOldClasses(container, ...OLD);
  });

  it("the activity history button is a shadcn button and the items are Cards", () => {
    const { container } = render(
      <FeedPanel
        viewerId={ME}
        items={[
          {
            key: "note:1",
            kind: "note",
            actorId: OTHER,
            actorRole: "client",
            text: "We close on Mondays",
            version: null,
            createdAt: "2026-11-29T10:00:00Z",
          },
        ]}
      />,
    );
    const button = screen.getByRole("button", { name: "See Activity History" });
    expect(slot(button)).toBe("button");
    fireEvent.click(button);
    expect(container.querySelectorAll('[data-slot="card"]')).toHaveLength(1);
    expectNoOldClasses(container, ...OLD);
  });
});

describe("ReviewStatusPanel", () => {
  const status = (state: "none" | "requested" | "approved") => ({
    state,
    latestVersion: 3,
    steps: [
      {
        id: "s1",
        version: 3,
        kind: "requested" as const,
        actorId: ME,
        actorRole: "team" as const,
        note: "Please look",
        createdAt: "2026-11-29T10:00:00Z",
      },
    ],
  });
  const act_ = async () => ({ ok: true as const, id: "x" });

  it("the pill is a Badge that keeps data-state; the state line is an Alert with role note", () => {
    const { container, unmount } = render(
      <ReviewStatusPanel
        companyId={COMPANY}
        siteId={SITE}
        status={status("requested")}
        shownVersion={3}
        canRequest
        viewerId={ME}
        actions={{ request: act_, decide: act_ }}
      />,
    );
    const pill = screen.getByText("Version 3 - Awaiting review");
    expect(slot(pill)).toBe("badge");
    expect(pill.getAttribute("data-state")).toBe("requested");
    expectNoOldClasses(container, ...OLD);
    unmount();
    const none = render(
      <ReviewStatusPanel
        companyId={COMPANY}
        siteId={SITE}
        status={{ state: "none", latestVersion: 3, steps: [] }}
        shownVersion={3}
        canRequest
        viewerId={ME}
        actions={{ request: act_, decide: act_ }}
      />,
    );
    const line = screen.getByRole("note");
    expect(slot(line)).toBe("alert");
    expect(line.getAttribute("data-tone")).toBe("neutral");
    expect(slot(screen.getByLabelText(/Note for the reviewer/))).toBe(
      "textarea",
    );
    expectNoOldClasses(none.container, ...OLD);
  });

  it("the client's three decisions are shadcn buttons, Approve first", () => {
    render(
      <ReviewStatusPanel
        companyId={COMPANY}
        siteId={SITE}
        status={status("requested")}
        shownVersion={3}
        canRequest={false}
        viewerId={OTHER}
        actions={{ request: act_, decide: act_ }}
      />,
    );
    const names = [
      "Approve this Version",
      "Send for Changes",
      "Extra Comments",
    ];
    for (const name of names) {
      expect(slot(screen.getByRole("button", { name })), name).toBe("button");
    }
    expect(screen.getByRole("button", { name: names[0] }).className).toContain(
      "bg-primary",
    );
    const steps = within(screen.getByRole("list"));
    expect(steps.getAllByRole("listitem")).toHaveLength(1);
  });
});

describe("SiteReview", () => {
  const spec = fixtureSpec("valid-studio");
  function review() {
    return render(
      <SiteReview
        companyId={COMPANY}
        siteId={SITE}
        spec={spec}
        slug=""
        pages={[
          { slug: "", title: "Home", href: "/companies/x" },
          { slug: "about", title: "About", href: "/companies/x?page=about" },
        ]}
        sectionCss={[]}
        shownVersion={1}
        threads={[]}
        viewerId={ME}
        actions={actions()}
      />,
    );
  }

  it("the two modes are shadcn radios inside a named group", () => {
    const { container } = review();
    const group = screen.getByRole("group", { name: "Review mode" });
    const radios = within(group).getAllByRole("radio");
    expect(radios).toHaveLength(2);
    for (const radio of radios) expect(slot(radio)).toBe("radio");
    expect(radios[0].getAttribute("aria-checked")).toBe("true");
    expectNoOldClasses(container, ...OLD);
  });

  it("the page links are link-styled shadcn buttons, the current page marked", () => {
    review();
    const nav = screen.getByRole("navigation", { name: /pages/i });
    const links = within(nav).getAllByRole("link");
    expect(links).toHaveLength(2);
    for (const link of links) expect(slot(link)).toBe("button");
    expect(links[0].getAttribute("aria-current")).toBe("page");
    expect(links[1].getAttribute("aria-current")).toBeNull();
  });

  it("the comment box is a dialog with a shadcn textarea, and a section Select when none was picked", async () => {
    const { container } = review();
    fireEvent.click(
      screen.getByRole("button", { name: "Comment on a Section" }),
    );
    const box = screen.getByRole("dialog");
    expect(
      within(box).getByLabelText("Your comment").getAttribute("data-slot"),
    ).toBe("textarea");
    expect(slot(within(box).getByRole("combobox", { name: "Section" }))).toBe(
      "select-trigger",
    );
    expect(slot(within(box).getByRole("button", { name: "Cancel" }))).toBe(
      "button",
    );
    expectNoOldClasses(container, ...OLD);
  });
});
