import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PortalPreview } from "@/crm/portal/PortalPreview";
import { renderPortalDocument } from "@/crm/portal/preview-document";
import { namedTarget } from "@/crm/portal/preview-dom";
import { MAX_QUOTE_LENGTH } from "@/crm/review/comments-limits";
import { fixtureSpec } from "../renderer/helpers";

// X.25 Part B: what the two review modes do inside the preview frame, on a
// real page drawn by the real renderer. The frame has no script; these
// listeners belong to the portal, the same as the click handler of P6.2.

const studio = fixtureSpec("valid-studio");

afterEach(() => vi.restoreAllMocks());

/** Draws the page into the frame and waits for the portal to attach. */
async function open(props: Partial<Parameters<typeof PortalPreview>[0]> = {}) {
  const handlers = {
    onOpenPage: vi.fn(),
    onSelectSection: vi.fn(),
    onQuote: vi.fn(),
    onFormSent: vi.fn(),
  };
  render(
    <PortalPreview
      spec={studio}
      slug=""
      pageTitle="Home"
      sectionCss={[]}
      onOpenPage={handlers.onOpenPage}
      onSelectSection={handlers.onSelectSection}
      onQuote={handlers.onQuote}
      onFormSent={handlers.onFormSent}
      {...props}
    />,
  );
  const frame = screen.getByTitle(/Preview of the page/) as HTMLIFrameElement;
  const doc = frame.contentDocument!;
  const { html } = renderPortalDocument(studio, "", []);
  doc.open();
  doc.write(html);
  doc.close();
  await act(async () => {
    fireEvent.load(frame);
  });
  return { doc, handlers, plan: renderPortalDocument(studio, "", []).plan };
}

/** Puts an element inside the first section, so the portal sees it as part of that section. */
function inSection(doc: Document, html: string): Element {
  const holder = doc.querySelectorAll("main > *")[1] as HTMLElement;
  const wrap = doc.createElement("div");
  wrap.innerHTML = html;
  holder.appendChild(wrap);
  return wrap.firstElementChild!;
}

function click(doc: Document, element: Element): MouseEvent {
  const event = new doc.defaultView!.MouseEvent("click", {
    bubbles: true,
    cancelable: true,
  });
  element.dispatchEvent(event);
  return event;
}

describe("namedTarget: what a click is named after", () => {
  const frameDoc = () =>
    new DOMParser().parseFromString(
      `<main>
        <a href="/preview/about">  Get   Started </a>
        <button type="button">Send</button>
        <a href="#x" aria-label="Close"></a>
        <img src="a.png" alt="The team at work">
        <img src="b.png">
        <p>Plain text</p>
      </main>`,
      "text/html",
    );

  it("names a link and a button by their words, tidied", () => {
    const doc = frameDoc();
    expect(namedTarget(doc.querySelector("a")!)).toBe("Link “Get Started”");
    expect(namedTarget(doc.querySelector("button")!)).toBe("Button “Send”");
  });

  it("uses the aria label of a link with no words, and names a picture by its alt text", () => {
    const doc = frameDoc();
    expect(namedTarget(doc.querySelector("a[aria-label]")!)).toBe(
      "Link “Close”",
    );
    const [withAlt, withoutAlt] = [...doc.querySelectorAll("img")];
    expect(namedTarget(withAlt)).toBe("Picture “The team at work”");
    expect(namedTarget(withoutAlt)).toBe("Picture");
  });

  it("names nothing else, so the section's own name is used", () => {
    const doc = frameDoc();
    expect(namedTarget(doc.querySelector("p")!)).toBeNull();
  });
});

describe("Check UI", () => {
  it("a click on a link does nothing the link would do, and names the link in the comment box", async () => {
    const { doc, handlers } = await open({ mode: "ui" });
    const link = inSection(doc, '<a href="/preview/about">Get Started</a>');
    const event = click(doc, link);
    expect(event.defaultPrevented).toBe(true);
    expect(handlers.onOpenPage).not.toHaveBeenCalled();
    expect(handlers.onSelectSection).toHaveBeenCalledTimes(1);
    expect(handlers.onSelectSection.mock.calls[0][2]).toBe(
      "Link “Get Started”",
    );
  });

  it("the skip link still moves to the page's main content, and opens no comment box", async () => {
    const { doc, handlers } = await open({ mode: "ui" });
    const skip = doc.querySelector("a.skip-link") as HTMLAnchorElement;
    expect(skip).not.toBeNull();
    const event = click(doc, skip);
    expect(event.defaultPrevented).toBe(false);
    expect(handlers.onSelectSection).not.toHaveBeenCalled();
  });

  it("a click on a form's Send button opens the comment box and sends nothing", async () => {
    const { doc, handlers } = await open({ mode: "ui" });
    const form = inSection(
      doc,
      '<form><button type="submit">Send</button></form>',
    ) as HTMLFormElement;
    const submitted = vi.fn();
    form.addEventListener("submit", submitted);
    click(doc, form.querySelector("button")!);
    expect(submitted).not.toHaveBeenCalled();
    expect(handlers.onSelectSection.mock.calls[0][2]).toBe("Button “Send”");
    expect(handlers.onFormSent).not.toHaveBeenCalled();
  });

  it("a click on a section names the section (no name from the page)", async () => {
    const { doc, handlers, plan } = await open({ mode: "ui" });
    click(doc, doc.querySelectorAll("main > *")[1]);
    expect(handlers.onSelectSection.mock.calls[0][0]).toBe(plan.main[1].id);
    expect(handlers.onSelectSection.mock.calls[0][2]).toBeUndefined();
  });
});

describe("Check Functionality", () => {
  it("a link to another page of the site goes to that page inside the preview", async () => {
    const { doc, handlers } = await open({ mode: "function" });
    const link = inSection(doc, '<a href="/preview/about">About</a>');
    const event = click(doc, link);
    expect(event.defaultPrevented).toBe(true);
    expect(handlers.onOpenPage).toHaveBeenCalledWith("about");
    expect(handlers.onSelectSection).not.toHaveBeenCalled();
  });

  it("a link to a web address opens in a new tab, without a comment box", async () => {
    const open_ = vi.spyOn(window, "open").mockImplementation(() => null);
    const { doc, handlers } = await open({ mode: "function" });
    const link = inSection(
      doc,
      '<a href="https://example.com/offer">Offer</a>',
    );
    const event = click(doc, link);
    expect(event.defaultPrevented).toBe(true);
    expect(open_).toHaveBeenCalledWith(
      "https://example.com/offer",
      "_blank",
      "noopener,noreferrer",
    );
    expect(handlers.onSelectSection).not.toHaveBeenCalled();
  });

  it("a link on the same page is left to the browser", async () => {
    const { doc, handlers } = await open({ mode: "function" });
    const link = inSection(doc, '<a href="#services">Services</a>');
    expect(click(doc, link).defaultPrevented).toBe(false);
    expect(handlers.onOpenPage).not.toHaveBeenCalled();
  });

  it("a click on a section does nothing: no comment box", async () => {
    const { doc, handlers } = await open({ mode: "function" });
    click(doc, doc.querySelectorAll("main > *")[1]);
    expect(handlers.onSelectSection).not.toHaveBeenCalled();
  });

  it("a form's Send says nothing was sent, and sends nothing", async () => {
    const { doc, handlers } = await open({ mode: "function" });
    const form = inSection(
      doc,
      '<form action="https://example.com/send"><button type="submit">Send</button></form>',
    ) as HTMLFormElement;
    const event = new doc.defaultView!.Event("submit", {
      bubbles: true,
      cancelable: true,
    });
    form.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(handlers.onFormSent).toHaveBeenCalledTimes(1);
  });

  // In a real browser the sandbox (no allow-forms) stops a form before it
  // fires "submit", so the click on the button is what the portal answers.
  it("a click on a form's Send button says nothing was sent, even with a required field empty", async () => {
    const { doc, handlers } = await open({ mode: "function" });
    const form = inSection(
      doc,
      '<form action="https://example.com/send"><input name="e" required><button type="submit"><span>Send</span></button><input type="submit" value="Go"></form>',
    ) as HTMLFormElement;
    const submitted = vi.fn();
    form.addEventListener("submit", submitted);
    const event = click(doc, form.querySelector("button span")!);
    expect(event.defaultPrevented).toBe(true);
    expect(handlers.onFormSent).toHaveBeenCalledTimes(1);
    click(doc, form.querySelector("input[type=submit]")!);
    expect(handlers.onFormSent).toHaveBeenCalledTimes(2);
    expect(submitted).not.toHaveBeenCalled();
    expect(handlers.onSelectSection).not.toHaveBeenCalled();
  });
});

describe("Mark Up (Check UI)", () => {
  // jsdom has no media queries: say the window is tablet-wide.
  beforeEach(() => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(min-width: 48rem)",
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
  });

  function selectWords(doc: Document, text: string): Element {
    const holder = doc.querySelectorAll("main > *")[1];
    const p = doc.createElement("p");
    p.textContent = text;
    holder.appendChild(p);
    const range = doc.createRange();
    range.selectNodeContents(p);
    // jsdom has no layout: give the words a box, as a browser would.
    const box = { left: 10, top: 20, width: 100, height: 16 } as DOMRect;
    range.getClientRects = () => [box] as unknown as DOMRectList;
    range.getBoundingClientRect = () => box;
    const selection = doc.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    return p;
  }

  it("dragging over words with Mark Up on quotes them, for the section they are in", async () => {
    const { doc, handlers, plan } = await open({ mode: "ui", markup: true });
    const p = selectWords(doc, "  make this   heading bigger ");
    fireEvent.mouseUp(p);
    expect(handlers.onQuote).toHaveBeenCalledTimes(1);
    const [sectionId, point, quote] = handlers.onQuote.mock.calls[0];
    expect(sectionId).toBe(plan.main[1].id);
    expect(quote).toBe("make this heading bigger");
    expect(point).toMatchObject({
      x: expect.any(Number),
      y: expect.any(Number),
    });
  });

  it("draws an underline under the quoted words", async () => {
    const { doc } = await open({ mode: "ui", markup: true });
    const p = selectWords(doc, "Underline me");
    fireEvent.mouseUp(p);
    expect(
      doc.querySelectorAll("[data-portal-underline]").length,
    ).toBeGreaterThan(0);
  });

  it("does nothing without Mark Up: a selection is only a selection", async () => {
    const { doc, handlers } = await open({ mode: "ui", markup: false });
    const p = selectWords(doc, "Just selected");
    fireEvent.mouseUp(p);
    expect(handlers.onQuote).not.toHaveBeenCalled();
    expect(doc.querySelectorAll("[data-portal-underline]")).toHaveLength(0);
  });

  it("words longer than the limit are not quoted, the reviewer is told, and no comment box opens", async () => {
    const onQuoteRefused = vi.fn();
    const { doc, handlers } = await open({
      mode: "ui",
      markup: true,
      onQuoteRefused,
    });
    const p = selectWords(doc, "x".repeat(MAX_QUOTE_LENGTH + 1));
    fireEvent.mouseUp(p);
    expect(handlers.onQuote).not.toHaveBeenCalled();
    expect(onQuoteRefused).toHaveBeenCalledTimes(1);
    expect(onQuoteRefused).toHaveBeenCalledWith("long");
    // The click the browser sends after a drag must not open a box for the section.
    const click = new doc.defaultView!.MouseEvent("click", {
      bubbles: true,
      cancelable: true,
    });
    p.dispatchEvent(click);
    expect(handlers.onSelectSection).not.toHaveBeenCalled();
  });

  it("does nothing in Check Functionality, even with Mark Up on", async () => {
    const { doc, handlers } = await open({ mode: "function", markup: true });
    const p = selectWords(doc, "Not now");
    fireEvent.mouseUp(p);
    expect(handlers.onQuote).not.toHaveBeenCalled();
  });
});
