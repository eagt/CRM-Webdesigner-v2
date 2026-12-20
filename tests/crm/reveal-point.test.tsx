import { describe, expect, it, vi } from "vitest";
import { revealPoint } from "@/crm/portal/preview-dom";

// "Show on the Page": the preview frame scrolls inside, then the CRM's own
// page scrolls, so the place is in view. jsdom has no layout: boxes are faked.

function setup(opts: {
  elementTop: number;
  frameTop: number;
  frameView?: number;
  pageView?: number;
}) {
  let inner = 0;
  const frameWindow = {
    innerHeight: opts.frameView ?? 600,
    scrollBy: vi.fn((_x: number, y: number) => {
      inner += y;
    }),
  };
  const element = {
    getBoundingClientRect: () => ({
      top: opts.elementTop - inner,
      height: 20,
    }),
  } as unknown as Element;
  const frame = {
    contentWindow: frameWindow,
    getBoundingClientRect: () => ({ top: opts.frameTop }),
  } as unknown as HTMLIFrameElement;
  const page = { innerHeight: opts.pageView ?? 900, scrollBy: vi.fn() };
  return { element, frame, frameWindow, page };
}

describe("revealPoint", () => {
  it("scrolls the frame so the place is in the middle of it", () => {
    const s = setup({ elementTop: 2000, frameTop: 100 });
    revealPoint(s.frame, s.element, s.page as unknown as Window);
    expect(s.frameWindow.scrollBy).toHaveBeenCalledWith(0, 1710);
  });

  it("then scrolls the CRM page so the place is a third of the way down the screen", () => {
    const s = setup({ elementTop: 2000, frameTop: 100 });
    revealPoint(s.frame, s.element, s.page as unknown as Window);
    // In the frame the place is now at 290 (600/2 - 20/2); on screen 100 + 290.
    expect(s.page.scrollBy).toHaveBeenCalledWith(0, 390 - 300);
  });

  it("brings the page up when the comments are far below the preview", () => {
    const s = setup({ elementTop: 300, frameTop: -2500 });
    revealPoint(s.frame, s.element, s.page as unknown as Window);
    const [, dy] = s.page.scrollBy.mock.calls[0];
    expect(dy).toBeLessThan(0);
  });
});

describe("revealTarget", () => {
  it("is the quoted words, else the marker, else the section", async () => {
    const { renderPortalDocument } =
      await import("@/crm/portal/preview-document");
    const { drawPins, drawSavedQuotes, revealTarget } =
      await import("@/crm/portal/preview-dom");
    const { fixtureSpec } = await import("../renderer/helpers");
    const { html, plan } = renderPortalDocument(
      fixtureSpec("valid-studio"),
      "",
      [],
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    const id = plan.main[0].id;
    const colors = { color: "#1d4ed8", onColor: "#ffffff" };
    const section = revealTarget(doc, plan, { number: 1, sectionId: id });
    expect(section?.tagName).toBeTruthy();
    expect(section?.hasAttribute("data-portal-pin")).toBe(false);

    const pin = { number: 1, sectionId: id, x: 0.5, y: 0.5 };
    drawPins(doc, plan, [pin], colors);
    expect(
      revealTarget(doc, plan, { number: 1, sectionId: id })?.getAttribute(
        "data-portal-pin",
      ),
    ).toBe("1");

    const words = doc
      .querySelector("main")
      ?.textContent?.trim()
      .split(/\s+/)[0];
    drawSavedQuotes(doc, plan, [{ ...pin, quote: words }], colors.color);
    expect(
      revealTarget(doc, plan, { number: 1, sectionId: id })?.getAttribute(
        "data-portal-saved",
      ),
    ).toBe("1");
    expect(
      revealTarget(doc, plan, { number: null, sectionId: null }),
    ).toBeNull();
  });
});

describe("a number on quoted words", () => {
  it("sits on the words themselves, so it moves with them when the page reflows, and redrawing leaves the words clean", async () => {
    const { renderPortalDocument } =
      await import("@/crm/portal/preview-document");
    const { drawPins, drawSavedQuotes } =
      await import("@/crm/portal/preview-dom");
    const { fixtureSpec } = await import("../renderer/helpers");
    const { html, plan } = renderPortalDocument(
      fixtureSpec("valid-studio"),
      "",
      [],
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    const id = plan.main[0].id;
    const colors = { color: "#1d4ed8", onColor: "#ffffff" };
    const before = doc.body.textContent;
    const words = doc
      .querySelector("main")
      ?.textContent?.trim()
      .split(/\s+/)[0];
    const pin = { number: 1, sectionId: id, x: 0.9, y: 0.9, quote: words };
    for (let i = 0; i < 2; i++) {
      drawSavedQuotes(doc, plan, [pin], colors.color);
      drawPins(doc, plan, [pin], colors);
    }
    const marker = doc.querySelector('[data-portal-pin="1"]')!;
    expect(marker.parentElement?.getAttribute("data-portal-saved")).toBe("1");
    expect((marker as HTMLElement).style.left).toBe("0px");
    drawSavedQuotes(doc, plan, [], colors.color);
    expect(doc.body.textContent).toBe(before);
  });
});
