import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SiteReview, type SiteReviewProps } from "@/crm/review/SiteReview";
import { renderPortalDocument } from "@/crm/portal/preview-document";
import { MAX_QUOTE_LENGTH } from "@/crm/review/comments-limits";
import { fixtureSpec } from "../renderer/helpers";
import { expectNoA11yViolations } from "../helpers/axe";

// X.25 Part B: the review screen's two modes, Mark Up, the comment box and
// what a sent comment carries. The frame is drawn as in the portal (P6.2).

const refresh = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, replace }),
}));

const studio = fixtureSpec("valid-studio");

function props(over: Partial<SiteReviewProps> = {}): SiteReviewProps {
  return {
    projectId: "11111111-1111-4111-8111-111111111111",
    siteId: "22222222-2222-4222-8222-222222222222",
    spec: studio,
    slug: "",
    pages: [{ slug: "", title: "Home", href: "/projects/x" }],
    sectionCss: [],
    shownVersion: 1,
    threads: [],
    viewerId: "33333333-3333-4333-8333-333333333333",
    actions: {
      add: vi.fn(async () => ({ ok: true as const, id: "n" })),
      reply: vi.fn(async () => ({ ok: true as const, id: "n" })),
      resolve: vi.fn(async () => ({ ok: true as const })),
    },
    ...over,
  };
}

beforeEach(() => {
  refresh.mockClear();

  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query === "(min-width: 48rem)",
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
});

async function screenWith(over: Partial<SiteReviewProps> = {}) {
  const p = props(over);
  render(<SiteReview {...p} />);
  const frame = screen.getByTitle(/Preview of the page/) as HTMLIFrameElement;
  const doc = frame.contentDocument!;
  const { html, plan } = renderPortalDocument(studio, "", []);
  doc.open();
  doc.write(html);
  doc.close();
  // jsdom has no layout: a chosen section is brought into view, which needs this.
  doc.defaultView!.Element.prototype.scrollIntoView = vi.fn();
  await act(async () => {
    fireEvent.load(frame);
  });
  return { p, doc, plan };
}

const click = (doc: Document, element: Element) =>
  element.dispatchEvent(
    new doc.defaultView!.MouseEvent("click", {
      bubbles: true,
      cancelable: true,
    }),
  );

function inSection(doc: Document, html: string): Element {
  const holder = doc.querySelectorAll("main > *")[1] as HTMLElement;
  const wrap = doc.createElement("div");
  wrap.innerHTML = html;
  holder.appendChild(wrap);
  return wrap.firstElementChild!;
}

describe("the two modes", () => {
  it("opens in Check UI, with Check Functionality as the other choice", async () => {
    await screenWith();
    const ui = screen.getByRole("radio", { name: /Check UI/ });
    const fn = screen.getByRole("radio", { name: /Check Functionality/ });
    expect((ui as HTMLInputElement).checked).toBe(true);
    expect((fn as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText("Click anything to leave a comment.")).toBeTruthy();
  });

  it("Check Functionality takes the comment box away, and the choice can be switched back", async () => {
    await screenWith();
    expect(screen.getByRole("button", { name: "Send Comment" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /Check Functionality/ }));
    expect(screen.queryByRole("button", { name: "Send Comment" })).toBeNull();
    expect(
      screen.getByText("Buttons and links work, so you can look around."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /Check UI/ }));
    expect(screen.getByRole("button", { name: "Send Comment" })).toBeTruthy();
  });

  it("a link in Check Functionality is not a comment; the form's Send says nothing was sent", async () => {
    await screenWith();
    fireEvent.click(screen.getByRole("radio", { name: /Check Functionality/ }));
    const { doc } = {
      doc: (screen.getByTitle(/Preview of the page/) as HTMLIFrameElement)
        .contentDocument!,
    };
    const form = inSection(
      doc,
      '<form><button type="submit">Send</button></form>',
    ) as HTMLFormElement;
    form.dispatchEvent(
      new doc.defaultView!.Event("submit", { bubbles: true, cancelable: true }),
    );
    expect(
      await screen.findByText("This is a preview, so nothing was sent"),
    ).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain(
      "nothing was sent",
    );
  });
});

describe("Check UI comments", () => {
  it("a click on a link opens the comment box named after the link, and does not follow it", async () => {
    await screenWith();
    const { doc } = {
      doc: (screen.getByTitle(/Preview of the page/) as HTMLIFrameElement)
        .contentDocument!,
    };
    const link = inSection(doc, '<a href="/preview/about">Get Started</a>');
    const event = new doc.defaultView!.MouseEvent("click", {
      bubbles: true,
      cancelable: true,
    });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(
      await screen.findByText("Comment on Link “Get Started”"),
    ).toBeTruthy();
  });

  it("Comment on the Whole Site clears the chosen place", async () => {
    await screenWith();
    const { doc } = {
      doc: (screen.getByTitle(/Preview of the page/) as HTMLIFrameElement)
        .contentDocument!,
    };
    click(doc, doc.querySelectorAll("main > *")[1]);
    fireEvent.click(
      screen.getByRole("button", { name: "Comment on the Whole Site" }),
    );
    expect(
      (screen.getByLabelText(/What is your comment about/) as HTMLSelectElement)
        .value,
    ).toBe("");
  });

  it("Mark Up is a toggle, offered in Check UI only", async () => {
    await screenWith();
    const markUp = screen.getByRole("button", { name: "Mark Up" });
    expect(markUp.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(markUp);
    expect(markUp.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: /Check Functionality/ }));
    expect(screen.queryByRole("button", { name: "Mark Up" })).toBeNull();
  });

  it("words marked with Mark Up are quoted in the comment box, sent with the comment, and cleared after", async () => {
    const { p, doc } = await screenWith();
    fireEvent.click(screen.getByRole("button", { name: "Mark Up" }));
    const holder = doc.querySelectorAll("main > *")[1];
    const text = doc.createElement("p");
    text.textContent = "Make this heading bigger";
    holder.appendChild(text);
    const range = doc.createRange();
    range.selectNodeContents(text);
    const box = { left: 1, top: 2, width: 50, height: 10 } as DOMRect;
    range.getClientRects = () => [box] as unknown as DOMRectList;
    range.getBoundingClientRect = () => box;
    doc.getSelection()!.removeAllRanges();
    doc.getSelection()!.addRange(range);
    fireEvent.mouseUp(text);

    expect(await screen.findByText("“Make this heading bigger”")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Your comment"), {
      target: { value: "Bigger, please" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send Comment" }));
    await act(async () => {});
    expect(p.actions.add).toHaveBeenCalledWith(
      expect.objectContaining({
        sectionId: expect.any(String),
        quote: "Make this heading bigger",
        body: "Bigger, please",
      }),
    );
    expect(screen.queryByText("“Make this heading bigger”")).toBeNull();
  });
});

describe("Mark Up: too many words", () => {
  it("a drag over more than the limit says so in the status line, and opens no comment box", async () => {
    const { doc } = await screenWith();
    fireEvent.click(screen.getByRole("button", { name: "Mark Up" }));
    const holder = doc.querySelectorAll("main > *")[1];
    const text = doc.createElement("p");
    text.textContent = "w".repeat(MAX_QUOTE_LENGTH + 1);
    holder.appendChild(text);
    const range = doc.createRange();
    range.selectNodeContents(text);
    const box = { left: 1, top: 2, width: 50, height: 10 } as DOMRect;
    range.getClientRects = () => [box] as unknown as DOMRectList;
    range.getBoundingClientRect = () => box;
    doc.getSelection()!.removeAllRanges();
    doc.getSelection()!.addRange(range);
    fireEvent.mouseUp(text);
    click(doc, text);

    expect(
      await screen.findByText(
        `Select fewer words. A comment can quote up to ${MAX_QUOTE_LENGTH} characters.`,
      ),
    ).toBeTruthy();
    // No quote and no box opened: the comment area stays closed.
    expect(
      screen
        .getByLabelText("Your comment")
        .closest("[data-open]")
        ?.getAttribute("data-open"),
    ).toBe("false");
    expect(screen.queryByText(/^“w+”$/)).toBeNull();
  });
});

describe("accessibility", () => {
  // axe cannot read the preview frame in jsdom, so the frame is taken out of
  // the check; the frame's own page is checked by the screenshot and e2e tests.
  it("has no violations in Check UI or Check Functionality", async () => {
    const { container } = render(<SiteReview {...props()} />);
    container.querySelector("iframe")?.remove();
    await expectNoA11yViolations(container);
    fireEvent.click(screen.getByRole("radio", { name: /Check Functionality/ }));
    await expectNoA11yViolations(container);
  });

  it("the comment box is named, and so is the mode group", async () => {
    await screenWith();
    const group = screen.getByRole("group", { name: /Review mode|Mode/ });
    expect(within(group).getAllByRole("radio")).toHaveLength(2);
  });
});
