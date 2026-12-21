import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PortalPreview } from "@/crm/portal/PortalPreview";
import { SiteReview } from "@/crm/review/SiteReview";
import { renderPortalDocument } from "@/crm/portal/preview-document";
import { drawPins, drawSavedQuotes, sectionAt } from "@/crm/portal/preview-dom";
import { SITE_HEADER_ID } from "@/crm/review/comments-limits";
import type { CommentThread } from "@/crm/review/comments";
import { fixtureSpec } from "../renderer/helpers";

// The header is part of the page, so it can be commented on and marked up
// like any section. It has one id for every page: it is the site's header.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
}));

const studio = fixtureSpec("valid-studio");
const { html, plan } = renderPortalDocument(studio, "", []);
const colors = { color: "#112233", onColor: "#ffffff" };

function drawnDoc(): Document {
  return new DOMParser().parseFromString(html, "text/html");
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

/** The words under a mark, without the number that now sits on them. */
function wordsOf(mark: Element): string {
  const copy = mark.cloneNode(true) as Element;
  for (const pin of copy.querySelectorAll("[data-portal-pin]")) pin.remove();
  return copy.textContent ?? "";
}

describe("the header is a place to comment", () => {
  it("a click inside the header is in the header's place", () => {
    const doc = drawnDoc();
    const inside = doc.querySelector("body > header.site-header *")!;
    expect(sectionAt(doc, plan, inside)?.id).toBe(SITE_HEADER_ID);
  });

  it("a marker and saved words can be drawn on the header", () => {
    const doc = drawnDoc();
    const word = (
      doc.querySelector("body > header.site-header")!.textContent ?? ""
    )
      .replace(/\s+/g, " ")
      .trim()
      .split(" ")[0];
    const pins = [
      { number: 1, sectionId: SITE_HEADER_ID, x: 0.5, y: 0.5, quote: word },
    ];
    drawSavedQuotes(doc, plan, pins, colors.color);
    drawPins(doc, plan, pins, colors);
    expect(
      doc.querySelector("body > header.site-header [data-portal-pin='1']"),
    ).not.toBeNull();
    expect(
      wordsOf(
        doc.querySelector("body > header.site-header [data-portal-saved='1']")!,
      ),
    ).toBe(word);
  });

  it("a click on the header in Check UI offers a comment about the header", async () => {
    const onSelectSection = vi.fn();
    render(
      <PortalPreview
        spec={studio}
        slug=""
        pageTitle="Home"
        sectionCss={[]}
        onOpenPage={vi.fn()}
        onSelectSection={onSelectSection}
      />,
    );
    const frame = screen.getByTitle(/Preview of the page/) as HTMLIFrameElement;
    const doc = frame.contentDocument!;
    doc.open();
    doc.write(html);
    doc.close();
    await act(async () => {
      fireEvent.load(frame);
    });
    const name = doc.querySelector("body > header.site-header a")!;
    name.dispatchEvent(
      new doc.defaultView!.MouseEvent("click", {
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(onSelectSection).toHaveBeenCalledTimes(1);
    expect(onSelectSection.mock.calls[0][0]).toBe(SITE_HEADER_ID);
  });

  it("a click on the header opens no box, and a header comment shows its number on any page", async () => {
    const thread: CommentThread = {
      id: "h1",
      pinNumber: 1,
      authorId: "a1",
      authorRole: "client",
      body: "The name is too small",
      createdAt: "2026-12-19T10:00:00.000Z",
      version: 1,
      sectionId: SITE_HEADER_ID,
      pageSlug: null,
      point: { x: 0.2, y: 0.5 },
      quote: null,
      resolvedAt: null,
      resolvedByRole: null,
      replies: [],
    };
    render(
      <SiteReview
        companyId="11111111-1111-4111-8111-111111111111"
        siteId="22222222-2222-4222-8222-222222222222"
        spec={studio}
        slug=""
        pages={[{ slug: "", title: "Home", href: "/companies/x" }]}
        sectionCss={[]}
        shownVersion={1}
        threads={[thread]}
        viewerId="33333333-3333-4333-8333-333333333333"
        actions={{
          add: vi.fn(),
          reply: vi.fn(),
          resolve: vi.fn(),
        }}
      />,
    );
    const frame = screen.getByTitle(/Preview of the page/) as HTMLIFrameElement;
    const doc = frame.contentDocument!;
    doc.open();
    doc.write(html);
    doc.close();
    doc.defaultView!.Element.prototype.scrollIntoView = vi.fn();
    await act(async () => {
      fireEvent.load(frame);
    });
    expect(doc.querySelector("[data-portal-pin='1']")).not.toBeNull();
    // A click on the header opens nothing.
    const name = doc.querySelector("body > header.site-header a")!;
    name.dispatchEvent(
      new doc.defaultView!.MouseEvent("click", {
        bubbles: true,
        cancelable: true,
      }),
    );
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
    // The card names the header, not "a section that is no longer on the site".
    expect(screen.queryByText(/no longer on the site/)).toBeNull();
  });

  it("with Mark Up on, links and pictures cannot be dragged away, so their words can be underlined", async () => {
    const { rerender } = render(
      <PortalPreview
        spec={studio}
        slug=""
        pageTitle="Home"
        sectionCss={[]}
        onOpenPage={vi.fn()}
        markup={false}
      />,
    );
    const frame = screen.getByTitle(/Preview of the page/) as HTMLIFrameElement;
    const doc = frame.contentDocument!;
    doc.open();
    doc.write(html);
    doc.close();
    await act(async () => {
      fireEvent.load(frame);
    });
    const link = () => doc.querySelector("body > header.site-header a")!;
    expect(link().getAttribute("draggable")).toBeNull();
    rerender(
      <PortalPreview
        spec={studio}
        slug=""
        pageTitle="Home"
        sectionCss={[]}
        onOpenPage={vi.fn()}
        markup
        onQuote={vi.fn()}
      />,
    );
    expect(link().getAttribute("draggable")).toBe("false");
    expect(doc.getElementById("portal-markup-style")?.textContent).toMatch(
      /user-select:\s*text/,
    );
    rerender(
      <PortalPreview
        spec={studio}
        slug=""
        pageTitle="Home"
        sectionCss={[]}
        onOpenPage={vi.fn()}
        markup={false}
      />,
    );
    expect(link().getAttribute("draggable")).toBeNull();
    expect(doc.getElementById("portal-markup-style")).toBeNull();
  });
});
