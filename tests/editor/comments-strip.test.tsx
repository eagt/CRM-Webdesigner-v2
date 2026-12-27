import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CommentThread } from "@/crm/review/comments";
import { SITE_HEADER_ID } from "@/crm/review/comments-limits";
import { EditorShell, type EditorShellProps } from "@/editor/EditorShell";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";

// The comments strip in the editor: numbered buttons, one comment open below
// them, the section it is about selected and its words marked in the preview.

const studio = fixtureSpec("valid-studio");
const sectionCss = readSectionCss();
const hero = studio.pages[0].sections[0];
const second = studio.pages[0].sections[1];

const thread = (over: Partial<CommentThread>): CommentThread => ({
  id: "c1",
  pinNumber: 1,
  authorId: "u2",
  authorRole: "client",
  body: "Make this shorter",
  createdAt: "2026-12-19T15:58:00Z",
  version: 1,
  sectionId: hero.id,
  pageSlug: "",
  point: { x: 0.2, y: 0.3 },
  quote: "words here",
  resolvedAt: null,
  resolvedByRole: null,
  replies: [],
  ...over,
});

const threads = [
  thread({ id: "c1" }),
  thread({
    id: "c2",
    pinNumber: 2,
    sectionId: second.id,
    body: "Change the tone",
    quote: null,
  }),
  thread({
    id: "c3",
    pinNumber: 3,
    sectionId: SITE_HEADER_ID,
    body: "Rename this link",
    quote: "Home",
  }),
  thread({
    id: "c4",
    pinNumber: 4,
    sectionId: null,
    point: null,
    body: "Fix the footer everywhere",
  }),
  thread({
    id: "c5",
    pinNumber: 5,
    resolvedAt: "2026-12-19T16:00:00Z",
    body: "Old one",
  }),
];

const resolve = vi.fn(async () => ({ ok: true as const }));
const reply = vi.fn(async () => ({ ok: true as const, id: "r1" }));

function shell(over: Partial<EditorShellProps> = {}) {
  return render(
    <EditorShell
      spec={studio}
      sectionCss={sectionCss}
      comments={{
        threads,
        companyId: "p1",
        shownVersion: 1,
        actions: { resolve, reply },
      }}
      {...over}
    />,
  );
}

const strip = () => screen.getByRole("region", { name: "Comments to Handle" });
const button = (n: number) =>
  within(strip()).getByRole("button", { name: String(n) });
/** The small comment box that opens on the page, under the words. */
const card = () => screen.getByRole("dialog", { name: /^Comment \d+$/ });
const noCard = () => screen.queryByRole("dialog", { name: /^Comment \d+$/ });

beforeEach(() => {
  resolve.mockClear();
  reply.mockClear();
  Element.prototype.scrollIntoView = vi.fn();
});

describe("the comments strip", () => {
  it("shows one button with a number for each open comment, and nothing else on it", () => {
    shell();
    expect(
      within(strip()).getAllByRole("button", { name: /^\d+$/ }),
    ).toHaveLength(4);
    expect(within(strip()).getByText("4 open")).toBeTruthy();
    expect(within(strip()).queryByText("Old one")).toBeNull();
  });

  it("numbers pins like the review page, the whole-site comment last", () => {
    shell();
    // c1, c2 and c3 have points (1, 2, 3); the whole-site one is 4.
    fireEvent.click(button(4));
    expect(within(card()).getByText("Fix the footer everywhere")).toBeTruthy();
  });

  it("keeps the same number when earlier comments are resolved or from earlier versions", () => {
    shell({
      comments: {
        threads: [
          thread({
            id: "old",
            pinNumber: 2,
            version: 1,
            resolvedAt: "2026-12-20T10:00:00Z",
          }),
          thread({ id: "new", pinNumber: 5, version: 2 }),
        ],
        companyId: "p1",
        shownVersion: 2,
        actions: { resolve, reply },
      },
    });
    expect(button(5)).toBeTruthy();
    expect(within(strip()).queryByRole("button", { name: "2" })).toBeNull();
  });

  it("opens nothing until one is chosen", () => {
    shell();
    expect(within(strip()).queryByText("Make this shorter")).toBeNull();
    expect(noCard()).toBeNull();
  });

  it("keeps only the numbers in the strip: the comment opens in a box on the preview", () => {
    shell();
    fireEvent.click(button(1));
    expect(within(strip()).queryByText("Make this shorter")).toBeNull();
    expect(within(card()).getByText("Make this shorter")).toBeTruthy();
    const pane = screen.getByTitle(/^Preview of the/).parentElement!;
    expect(pane.contains(card())).toBe(true);
    expect(strip().contains(card())).toBe(false);
  });

  it("shows the pin number above the author", () => {
    shell();
    fireEvent.click(button(1));
    const box = card();
    expect(within(box).getByText("Pin 1")).toBeTruthy();
    expect(box.textContent!.indexOf("Pin 1")).toBeLessThan(
      box.textContent!.indexOf("Client"),
    );
  });

  it("the box has Resolve, Reply and Cancel buttons", () => {
    shell();
    fireEvent.click(button(1));
    for (const name of ["Resolve", "Reply", "Cancel"])
      expect(within(card()).getByRole("button", { name })).toBeTruthy();
  });

  it("Cancel closes the box and un-presses the number", () => {
    shell();
    fireEvent.click(button(1));
    fireEvent.click(within(card()).getByRole("button", { name: "Cancel" }));
    expect(noCard()).toBeNull();
    expect(button(1).getAttribute("aria-pressed")).toBe("false");
    const srcdoc = screen.getByTitle(/^Preview of the/);
    expect(srcdoc).toBeTruthy();
  });

  it("Escape closes the box too", () => {
    shell();
    fireEvent.click(button(1));
    fireEvent.keyDown(card(), { key: "Escape" });
    expect(noCard()).toBeNull();
    expect(button(1).getAttribute("aria-pressed")).toBe("false");
  });

  it("choosing another number moves the box", () => {
    shell();
    fireEvent.click(button(1));
    fireEvent.click(button(2));
    expect(within(card()).getByText("Change the tone")).toBeTruthy();
    expect(screen.getAllByRole("dialog", { name: /^Comment/ })).toHaveLength(1);
  });

  it("a click shows the comment, its words and who wrote it", () => {
    shell();
    fireEvent.click(button(1));
    expect(within(card()).getByText("Make this shorter")).toBeTruthy();
    expect(within(card()).getByText("“words here”")).toBeTruthy();
    expect(within(card()).getByText(/Client/)).toBeTruthy();
    expect(button(1).getAttribute("aria-pressed")).toBe("true");
    expect(button(2).getAttribute("aria-pressed")).toBe("false");
  });

  it("selects the section the comment is about", () => {
    shell();
    const sections = () => screen.getByRole("region", { name: /^Sections on/ });
    const now = () =>
      within(sections()).getAllByRole("button", { current: true })[0]
        .textContent;
    fireEvent.click(button(1));
    const first = now();
    fireEvent.click(button(2));
    expect(now()).not.toBe(first);
  });

  it("a comment on the navbar opens the navbar's panel", () => {
    shell();
    const panel = () => screen.getByRole("region", { name: "Navbar style" });
    const toggle = () =>
      within(panel()).getAllByRole("button", { expanded: true })[0];
    fireEvent.click(toggle());
    expect(
      within(panel()).queryAllByRole("button", { expanded: true }),
    ).toHaveLength(0);
    fireEvent.click(button(3));
    expect(toggle()).toBeTruthy();
  });

  it("a comment on the whole site selects nothing and still opens", () => {
    shell();
    fireEvent.click(button(4));
    expect(within(card()).getByText("Fix the footer everywhere")).toBeTruthy();
  });

  it("says so when the section is no longer on the site", () => {
    shell({
      comments: {
        threads: [thread({ id: "g", sectionId: "gone" })],
        companyId: "p1",
        shownVersion: 1,
        actions: { resolve, reply },
      },
    });
    fireEvent.click(button(1));
    expect(within(card()).getByText(/no longer on the site/)).toBeTruthy();
  });

  it("Resolve sends it, takes the button away and keeps the other numbers", async () => {
    shell();
    fireEvent.click(button(2));
    await act(async () => {
      fireEvent.click(within(card()).getByRole("button", { name: "Resolve" }));
    });
    expect(resolve).toHaveBeenCalledWith({
      companyId: "p1",
      commentId: "c2",
      resolved: true,
    });
    expect(within(strip()).queryByRole("button", { name: "2" })).toBeNull();
    expect(button(3)).toBeTruthy();
    expect(within(strip()).getByText("3 open")).toBeTruthy();
  });

  it("a refused Resolve keeps the comment and says why", async () => {
    resolve.mockResolvedValueOnce({ ok: false as never } as never);
    shell();
    fireEvent.click(button(1));
    await act(async () => {
      fireEvent.click(within(card()).getByRole("button", { name: "Resolve" }));
    });
    expect(button(1)).toBeTruthy();
    expect(within(card()).getByRole("alert")).toBeTruthy();
  });

  it("Reply sends the answer and shows it in the comment", async () => {
    shell();
    fireEvent.click(button(1));
    fireEvent.click(within(card()).getByRole("button", { name: "Reply" }));
    fireEvent.change(
      within(card()).getByRole("textbox", { name: "Your Reply" }),
      {
        target: { value: "Done, check it" },
      },
    );
    await act(async () => {
      fireEvent.click(
        within(card()).getByRole("button", { name: "Send Reply" }),
      );
    });
    expect(reply).toHaveBeenCalledWith({
      companyId: "p1",
      parentId: "c1",
      body: "Done, check it",
    });
    expect(within(card()).getByText("Done, check it")).toBeTruthy();
  });

  it("shows nothing without comments, and nothing to a client", () => {
    const none = shell({ comments: null });
    expect(
      screen.queryByRole("region", { name: "Comments to Handle" }),
    ).toBeNull();
    none.unmount();
    shell({
      comments: {
        threads: [],
        companyId: "p1",
        shownVersion: 1,
        actions: { resolve, reply },
      },
    });
    expect(
      screen.queryByRole("region", { name: "Comments to Handle" }),
    ).toBeNull();
  });

  it("puts no numbers in the preview", () => {
    shell();
    fireEvent.click(button(1));
    const srcdoc =
      screen.getByTitle(/^Preview of the/).getAttribute("srcdoc") ?? "";
    expect(srcdoc).not.toContain("data-portal-pin");
  });

  it("has no accessibility violations", async () => {
    shell();
    fireEvent.click(button(1));
    await expectNoA11yViolations(strip());
    await expectNoA11yViolations(card());
  });
});
