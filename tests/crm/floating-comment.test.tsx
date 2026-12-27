import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SiteReview, type SiteReviewProps } from "@/crm/review/SiteReview";
import { renderPortalDocument } from "@/crm/portal/preview-document";
import { fixtureSpec } from "../renderer/helpers";

// The owner's design (2026-12-19): highlighting words offers two buttons,
// Comment and Delete This, next to the words. Delete This sends a comment at
// once; Comment opens a small box next to the words, with Send Comment and
// Cancel. A click opens the same box. No Mark Up button, no right-hand form.

const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, replace: vi.fn() }),
}));

const studio = fixtureSpec("valid-studio");
const { html } = renderPortalDocument(studio, "", []);

function props(over: Partial<SiteReviewProps> = {}): SiteReviewProps {
  return {
    companyId: "11111111-1111-4111-8111-111111111111",
    siteId: "22222222-2222-4222-8222-222222222222",
    spec: studio,
    slug: "",
    pages: [{ slug: "", title: "Home", href: "/companies/x" }],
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

async function open(over: Partial<SiteReviewProps> = {}) {
  const p = props(over);
  render(<SiteReview {...p} />);
  const frame = screen.getByTitle(/Preview of the page/) as HTMLIFrameElement;
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(html);
  doc.close();
  doc.defaultView!.Element.prototype.scrollIntoView = vi.fn();
  await act(async () => {
    fireEvent.load(frame);
  });
  return { p, doc };
}

/** Words in the second section, highlighted as a drag would. */
function highlight(doc: Document, words = "Make this heading bigger") {
  const holder = doc.querySelectorAll("main > *")[1];
  const text = doc.createElement("p");
  text.textContent = words;
  holder.appendChild(text);
  const range = doc.createRange();
  range.selectNodeContents(text);
  const box = { left: 1, top: 2, width: 50, height: 10 } as DOMRect;
  range.getClientRects = () => [box] as unknown as DOMRectList;
  range.getBoundingClientRect = () => box;
  doc.getSelection()!.removeAllRanges();
  doc.getSelection()!.addRange(range);
  fireEvent.mouseUp(text);
  return text;
}

describe("highlighting words", () => {
  it("offers Comment and Delete This with no Mark Up button, and no form yet", async () => {
    const { doc } = await open();
    expect(screen.queryByRole("button", { name: "Mark Up" })).toBeNull();
    highlight(doc);
    expect(
      await screen.findByRole("button", { name: "Make a Comment" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete This" })).toBeTruthy();
    expect(screen.queryByLabelText("Your comment")).toBeNull();
    expect(doc.querySelectorAll("[data-portal-underline]")).toHaveLength(1);
  });

  it("Delete This sends a comment at once, with the words quoted, and nothing else to do", async () => {
    const { p, doc } = await open();
    highlight(doc);
    fireEvent.click(await screen.findByRole("button", { name: "Delete This" }));
    await act(async () => {});
    expect(p.actions.add).toHaveBeenCalledTimes(1);
    expect(p.actions.add).toHaveBeenCalledWith(
      expect.objectContaining({
        sectionId: expect.any(String),
        quote: "Make this heading bigger",
        body: "Please delete this.",
      }),
    );
    expect(refresh).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Delete This" })).toBeNull();
    expect(doc.querySelectorAll("[data-portal-underline]")).toHaveLength(0);
    expect(screen.getByRole("status").textContent).toContain("sent");
  });

  it("Delete This says so when it could not be sent", async () => {
    const add = vi.fn(async () => ({
      ok: false as const,
      code: "failed" as const,
    }));
    const { doc } = await open({
      actions: { ...props().actions, add },
    });
    highlight(doc);
    fireEvent.click(await screen.findByRole("button", { name: "Delete This" }));
    await act(async () => {});
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /did not work/,
    );
  });

  it("Comment opens a box beside the words, with the words quoted, no list to choose from, Send Comment and Cancel", async () => {
    const { p, doc } = await open();
    highlight(doc);
    fireEvent.click(
      await screen.findByRole("button", { name: "Make a Comment" }),
    );
    const box = screen.getByRole("dialog");
    expect(box.closest("[data-preview-area]")).not.toBeNull();
    expect(within(box).getByText("“Make this heading bigger”")).toBeTruthy();
    expect(screen.queryByLabelText("What is your comment about?")).toBeNull();
    fireEvent.change(within(box).getByLabelText("Your comment"), {
      target: { value: "Bigger, please" },
    });
    fireEvent.click(within(box).getByRole("button", { name: "Send Comment" }));
    await act(async () => {});
    expect(p.actions.add).toHaveBeenCalledWith(
      expect.objectContaining({
        quote: "Make this heading bigger",
        body: "Bigger, please",
      }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(doc.querySelectorAll("[data-portal-underline]")).toHaveLength(0);
  });

  it("Cancel closes the box and takes the line off the page", async () => {
    const { doc } = await open();
    highlight(doc);
    fireEvent.click(
      await screen.findByRole("button", { name: "Make a Comment" }),
    );
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Cancel",
      }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(doc.querySelectorAll("[data-portal-underline]")).toHaveLength(0);
  });

  it("pressing elsewhere in the page puts the two buttons away", async () => {
    const { doc } = await open();
    highlight(doc);
    await screen.findByRole("button", { name: "Delete This" });
    fireEvent.mouseDown(doc.body);
    expect(screen.queryByRole("button", { name: "Delete This" })).toBeNull();
    expect(doc.querySelectorAll("[data-portal-underline]")).toHaveLength(0);
  });
});

/** A picture added to the second section, clicked as a visitor would. */
function clickPicture(doc: Document, alt = "A team photo") {
  const holder = doc.querySelectorAll("main > *")[1];
  const img = doc.createElement("img");
  img.setAttribute("alt", alt);
  holder.appendChild(img);
  img.dispatchEvent(
    new doc.defaultView!.MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      clientX: 20,
      clientY: 30,
    }),
  );
  return img;
}

describe("clicking a picture", () => {
  it("offers Make a Comment and Delete This, like highlighted words", async () => {
    const { doc } = await open();
    clickPicture(doc);
    expect(
      await screen.findByRole("button", { name: "Make a Comment" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete This" })).toBeTruthy();
    expect(screen.queryByLabelText("Your comment")).toBeNull();
  });

  it("Make a Comment opens the box, named after the picture, and sends it without a quote", async () => {
    const { p, doc } = await open();
    clickPicture(doc);
    fireEvent.click(
      await screen.findByRole("button", { name: "Make a Comment" }),
    );
    const box = await screen.findByRole("dialog");
    expect(box.textContent).toContain("Picture “A team photo”");
    fireEvent.change(within(box).getByLabelText("Your comment"), {
      target: { value: "Use a sharper photo" },
    });
    await act(async () => {
      fireEvent.click(
        within(box).getByRole("button", { name: "Send Comment" }),
      );
    });
    const sent = (p.actions.add as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(sent).toMatchObject({
      sectionId: expect.any(String),
      body: "Use a sharper photo",
    });
    expect(sent.quote).toBeUndefined();
  });

  it("Delete This sends a request to delete the picture at once", async () => {
    const { p, doc } = await open();
    clickPicture(doc);
    fireEvent.click(await screen.findByRole("button", { name: "Delete This" }));
    await act(async () => {});
    const sent = (p.actions.add as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(sent).toMatchObject({
      sectionId: expect.any(String),
      body: "Please delete this picture.",
    });
    expect(sent.quote).toBeUndefined();
    expect(screen.queryByRole("button", { name: "Delete This" })).toBeNull();
  });

  it("a click elsewhere closes the two buttons", async () => {
    const { doc } = await open();
    clickPicture(doc);
    await screen.findByRole("button", { name: "Delete This" });
    fireEvent.mouseDown(doc.body);
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Delete This" })).toBeNull();
  });

  it("Check Functionality offers nothing on a picture", async () => {
    const { doc } = await open();
    fireEvent.click(screen.getByLabelText(/Check Functionality/));
    clickPicture(doc);
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Make a Comment" })).toBeNull();
  });
});

describe("a click, and the whole site", () => {
  it("a click on a section or a link opens no box", async () => {
    const { doc } = await open();
    const link = doc.createElement("a");
    link.setAttribute("href", "/x");
    link.textContent = "Get Started";
    doc.querySelectorAll("main > *")[1].appendChild(link);
    link.dispatchEvent(
      new doc.defaultView!.MouseEvent("click", {
        bubbles: true,
        cancelable: true,
      }),
    );
    doc.querySelectorAll("main > *")[1].dispatchEvent(
      new doc.defaultView!.MouseEvent("click", {
        bubbles: true,
        cancelable: true,
      }),
    );
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the right-hand column lists comments and has no comment form", async () => {
    await open();
    const panel = screen
      .getByRole("heading", { name: "Comments" })
      .closest("section")!;
    expect(within(panel).queryByRole("textbox")).toBeNull();
    expect(within(panel).queryByRole("combobox")).toBeNull();
  });

  it("Comment on a Section opens a box with a drop-down of every section, and sends the one chosen", async () => {
    const { p } = await open();
    fireEvent.click(
      screen.getByRole("button", { name: "Comment on a Section" }),
    );
    const box = screen.getByRole("dialog");
    // The shadcn Select: open it and read its options (the popup is hidden to jsdom).
    await act(async () => {
      fireEvent.click(within(box).getByRole("combobox", { name: "Section" }));
    });
    const options = screen.getAllByRole("option", { hidden: true });
    const labels = options.map((o) => o.textContent);
    expect(labels[0]).toBe("The whole site");
    expect(labels.length).toBeGreaterThan(3);
    expect(labels.some((l) => /header/i.test(l ?? ""))).toBe(true);
    const chosenLabel = labels[2]!;
    await act(async () => {
      fireEvent.click(options[2]!);
    });
    expect(
      within(box).getByRole("combobox", { name: "Section" }).textContent,
    ).toContain(chosenLabel);
    fireEvent.change(within(box).getByLabelText("Your comment"), {
      target: { value: "Love it" },
    });
    fireEvent.click(within(box).getByRole("button", { name: "Send Comment" }));
    await act(async () => {});
    expect(p.actions.add).toHaveBeenCalledWith(
      expect.objectContaining({
        sectionId: expect.any(String),
        point: null,
        body: "Love it",
      }),
    );
  });

  it("with The whole site chosen, no section is sent", async () => {
    const { p } = await open();
    fireEvent.click(
      screen.getByRole("button", { name: "Comment on a Section" }),
    );
    const box = screen.getByRole("dialog");
    fireEvent.change(within(box).getByLabelText("Your comment"), {
      target: { value: "Overall: great" },
    });
    fireEvent.click(within(box).getByRole("button", { name: "Send Comment" }));
    await act(async () => {});
    expect(p.actions.add).toHaveBeenCalledWith(
      expect.objectContaining({ sectionId: null, body: "Overall: great" }),
    );
  });

  it("will not send an empty comment, and says a refusal in an alert", async () => {
    const add = vi.fn(async () => ({
      ok: false as const,
      code: "failed" as const,
    }));
    await open({ actions: { ...props().actions, add } });
    fireEvent.click(
      screen.getByRole("button", { name: "Comment on a Section" }),
    );
    const box = screen.getByRole("dialog");
    const send = within(box).getByRole("button", { name: "Send Comment" });
    expect((send as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(box).getByLabelText("Your comment"), {
      target: { value: "text" },
    });
    fireEvent.click(send);
    await act(async () => {});
    expect(within(box).getByRole("alert").textContent).toMatch(/did not work/);
    expect(
      (within(box).getByLabelText("Your comment") as HTMLTextAreaElement).value,
    ).toBe("text");
  });
});
