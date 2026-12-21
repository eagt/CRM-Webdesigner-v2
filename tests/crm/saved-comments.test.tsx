import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SiteReview, type SiteReviewProps } from "@/crm/review/SiteReview";
import type { CommentThread } from "@/crm/review/comments";
import { renderPortalDocument } from "@/crm/portal/preview-document";
import { fixtureSpec } from "../renderer/helpers";

// X.25 Part B, after a comment is sent: the words stay underlined in the
// preview, the comment card shows them, and a click on the number opens it.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
}));

const studio = fixtureSpec("valid-studio");
const { html, plan } = renderPortalDocument(studio, "", []);

/** A few words from the second section, as drawn. */
function wordsOfSecondSection(): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const section = doc.querySelectorAll("main > *")[1];
  const text = (section.textContent ?? "").replace(/\s+/g, " ").trim();
  return text.split(" ").slice(0, 2).join(" ");
}

const quote = wordsOfSecondSection();

const thread: CommentThread = {
  id: "t1",
  pinNumber: 1,
  authorId: "a1",
  authorRole: "client",
  body: "Please change these words",
  createdAt: "2026-12-18T10:00:00.000Z",
  version: 1,
  sectionId: plan.main[1].id,
  pageSlug: "",
  point: { x: 0.1, y: 0.1 },
  quote,
  resolvedAt: null,
  resolvedByRole: null,
  replies: [],
};

const other: CommentThread = {
  ...thread,
  id: "t2",
  pinNumber: 2,
  body: "A second one",
  quote: null,
  point: { x: 0.5, y: 0.5 },
};

function props(threads: CommentThread[]): SiteReviewProps {
  return {
    companyId: "11111111-1111-4111-8111-111111111111",
    siteId: "22222222-2222-4222-8222-222222222222",
    spec: studio,
    slug: "",
    pages: [{ slug: "", title: "Home", href: "/companies/x" }],
    sectionCss: [],
    shownVersion: 1,
    threads,
    viewerId: "33333333-3333-4333-8333-333333333333",
    actions: {
      add: vi.fn(async () => ({ ok: true as const, id: "n" })),
      reply: vi.fn(async () => ({ ok: true as const, id: "n" })),
      resolve: vi.fn(async () => ({ ok: true as const })),
    },
  };
}

beforeEach(() => {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  Element.prototype.scrollIntoView = vi.fn();
});

async function open(threads: CommentThread[]) {
  render(<SiteReview {...props(threads)} />);
  const frame = screen.getByTitle(/Preview of the page/) as HTMLIFrameElement;
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(html);
  doc.close();
  doc.defaultView!.Element.prototype.scrollIntoView = vi.fn();
  await act(async () => {
    fireEvent.load(frame);
  });
  return doc;
}

/** The words under a mark, without the number that now sits on them. */
function wordsOf(mark: Element): string {
  const copy = mark.cloneNode(true) as Element;
  for (const pin of copy.querySelectorAll("[data-portal-pin]")) pin.remove();
  return copy.textContent ?? "";
}

describe("a sent comment with underlined words", () => {
  it("shows the words in the comment card", async () => {
    await open([thread]);
    expect(
      screen.getByText(`“${quote}”`, { selector: "blockquote" }),
    ).not.toBeNull();
  });

  it("keeps the words underlined in the preview, with the pin's number", async () => {
    const doc = await open([thread]);
    const marks = [...doc.querySelectorAll("[data-portal-saved='1']")];
    expect(marks.length).toBeGreaterThan(0);
    expect(marks.map(wordsOf).join("").replace(/\s+/g, " ")).toBe(quote);
  });

  it("a click on the number opens that comment, and starts no new one", async () => {
    const doc = await open([other, thread]);
    const pin = doc.querySelector("[data-portal-pin='1']")!;
    pin.dispatchEvent(
      new doc.defaultView!.MouseEvent("click", {
        bubbles: true,
        cancelable: true,
      }),
    );
    await act(async () => {});
    const card = screen
      .getByText("Please change these words")
      .closest("li") as HTMLElement;
    expect(card.getAttribute("aria-current")).toBe("true");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("retains the stored pin number after an earlier comment is resolved", async () => {
    const doc = await open([
      { ...other, pinNumber: 2, resolvedAt: "2026-12-20T10:00:00Z" },
      { ...thread, pinNumber: 5, version: 2 },
    ]);
    expect(doc.querySelector("[data-portal-pin='5']")).not.toBeNull();
    expect(screen.getByText(/^Pin 5:/)).toBeTruthy();
    expect(doc.querySelector("[data-portal-pin='2']")).toBeNull();
  });

  it("a click on the underlined words opens that comment too", async () => {
    const doc = await open([thread]);
    doc.querySelector("[data-portal-saved='1']")!.dispatchEvent(
      new doc.defaultView!.MouseEvent("click", {
        bubbles: true,
        cancelable: true,
      }),
    );
    await act(async () => {});
    const card = screen
      .getByText("Please change these words")
      .closest("li") as HTMLElement;
    expect(card.getAttribute("aria-current")).toBe("true");
  });
});
