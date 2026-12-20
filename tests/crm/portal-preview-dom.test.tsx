import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PortalPreview } from "@/crm/portal/PortalPreview";
import { renderPortalDocument } from "@/crm/portal/preview-document";
import { drawPins, pointWithin, sectionAt } from "@/crm/portal/preview-dom";
import { fixtureSpec } from "../renderer/helpers";

// P6.2: what the portal does to the document inside the preview frame, on a
// real page drawn by the real renderer.

const studio = fixtureSpec("valid-studio");

function drawn() {
  const { html, plan } = renderPortalDocument(studio, "", []);
  const doc = new DOMParser().parseFromString(html, "text/html");
  return { doc, plan };
}

const colors = { color: "#1d4ed8", onColor: "#ffffff" };

describe("sectionAt", () => {
  it("finds the section a click landed in, by the order the plan drew them", () => {
    const { doc, plan } = drawn();
    const sections = [...doc.querySelectorAll("main > *")];
    expect(sections.length).toBe(plan.main.length);
    const inner = sections[1].querySelector("*") ?? sections[1];
    expect(sectionAt(doc, plan, inner)?.id).toBe(plan.main[1].id);
    expect(sectionAt(doc, plan, sections[0])?.id).toBe(plan.main[0].id);
  });

  it("finds a footer, and nothing for the page frame outside every section", () => {
    const { doc, plan } = drawn();
    const footer = doc.querySelector("body > footer");
    if (footer) {
      expect(sectionAt(doc, plan, footer)?.id).toBe(plan.footers[0].id);
    }
    expect(sectionAt(doc, plan, doc.body)).toBeNull();
    // The header is a place of its own (2026-12-19), not "outside every section".
    expect(sectionAt(doc, plan, doc.querySelector("header")!)?.id).toBe(
      "site-header",
    );
  });

  it("finds nothing when what is on the page is not what the plan drew", () => {
    const { doc, plan } = drawn();
    doc.querySelector("main")!.appendChild(doc.createElement("div"));
    expect(sectionAt(doc, plan, doc.querySelector("main > *")!)).toBeNull();
  });
});

describe("pointWithin", () => {
  const element = (box: Partial<DOMRect>) => {
    const el = document.createElement("div");
    el.getBoundingClientRect = () =>
      ({ left: 100, top: 50, width: 400, height: 200, ...box }) as DOMRect;
    return el;
  };

  it("is the click as a share of the section, to four places", () => {
    expect(pointWithin(element({}), 200, 100)).toEqual({ x: 0.25, y: 0.25 });
    expect(pointWithin(element({ width: 300 }), 101, 51)).toEqual({
      x: 0.0033,
      y: 0.005,
    });
  });

  it("stays inside the section, and survives an empty box", () => {
    expect(pointWithin(element({}), -500, 9999)).toEqual({ x: 0, y: 1 });
    expect(pointWithin(element({ width: 0, height: 0 }), 5, 5)).toEqual({
      x: 0,
      y: 0,
    });
  });
});

describe("drawPins", () => {
  it("draws a numbered marker on its section, hidden from assistive technology, and replaces the old ones", () => {
    const { doc, plan } = drawn();
    const id = plan.main[1].id;
    drawPins(
      doc,
      plan,
      [{ number: 1, sectionId: id, x: 0.25, y: 0.5 }],
      colors,
    );
    const marks = doc.querySelectorAll("[data-portal-pin]");
    expect(marks).toHaveLength(1);
    const mark = marks[0] as HTMLElement;
    expect(mark.textContent).toBe("1");
    expect(mark.getAttribute("aria-hidden")).toBe("true");
    expect(mark.style.left).toBe("25%");
    expect(mark.style.top).toBe("50%");
    // A marker takes a click: it opens its comment (the owner, 2026-12-18).
    expect(mark.style.pointerEvents).not.toBe("none");
    expect(mark.style.cursor).toBe("pointer");
    expect(doc.querySelectorAll("main > *")[1].contains(mark)).toBe(true);
    drawPins(doc, plan, [], colors);
    expect(doc.querySelectorAll("[data-portal-pin]")).toHaveLength(0);
  });

  it("draws the chosen comment's marker and underline differently from the others", () => {
    const { doc, plan } = drawn();
    const id = plan.main[0].id;
    drawPins(
      doc,
      plan,
      [
        { number: 1, sectionId: id, x: 0.1, y: 0.1 },
        { number: 2, sectionId: id, x: 0.5, y: 0.5, active: true },
      ],
      colors,
    );
    const [one, two] = ["1", "2"].map(
      (n) => doc.querySelector(`[data-portal-pin='${n}']`) as HTMLElement,
    );
    expect(one.hasAttribute("data-portal-active")).toBe(false);
    expect(two.getAttribute("data-portal-active")).toBe("true");
    expect(two.style.width).not.toBe(one.style.width);
    expect(two.style.boxShadow).not.toBe("");
    expect(one.style.boxShadow).toBe("");
  });

  it("skips a section that is not on the page, and writes only hex colours into a style", () => {
    const { doc, plan } = drawn();
    drawPins(
      doc,
      plan,
      [
        { number: 1, sectionId: "gone", x: 0, y: 0 },
        { number: 2, sectionId: plan.main[0].id, x: 0, y: 0 },
      ],
      { color: "red; background: url(//evil.example/x)", onColor: "" },
    );
    const marks = doc.querySelectorAll("[data-portal-pin]");
    expect(marks).toHaveLength(1);
    expect((marks[0] as HTMLElement).style.cssText).not.toContain("evil");
    expect((marks[0] as HTMLElement).style.cssText).not.toContain("url(");
  });
});

describe("PortalPreview with review on", () => {
  async function open(
    props: Partial<Parameters<typeof PortalPreview>[0]> = {},
  ) {
    const onSelectSection = vi.fn();
    render(
      <PortalPreview
        spec={studio}
        slug=""
        pageTitle="Home"
        sectionCss={[]}
        onOpenPage={vi.fn()}
        onSelectSection={onSelectSection}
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
    return { doc, onSelectSection };
  }

  const click = (doc: Document, element: Element) => {
    const win = doc.defaultView!;
    element.dispatchEvent(
      new win.MouseEvent("click", { bubbles: true, cancelable: true }),
    );
  };

  it("clicking a section chooses it, with a point on it", async () => {
    const { doc, onSelectSection } = await open();
    const plan = renderPortalDocument(studio, "", []).plan;
    click(doc, doc.querySelectorAll("main > *")[1]);
    expect(onSelectSection).toHaveBeenCalledTimes(1);
    expect(onSelectSection.mock.calls[0][0]).toBe(plan.main[1].id);
    const point = onSelectSection.mock.calls[0][1];
    expect(point.x).toBeGreaterThanOrEqual(0);
    expect(point.x).toBeLessThanOrEqual(1);
  });

  it("does nothing on a click when review is off", async () => {
    const { doc, onSelectSection } = await open({ onSelectSection: undefined });
    click(doc, doc.querySelectorAll("main > *")[1]);
    expect(onSelectSection).not.toHaveBeenCalled();
  });

  it("outlines the chosen section and draws the markers it is given", async () => {
    const plan = renderPortalDocument(studio, "", []).plan;
    const { doc } = await open({
      selectedSectionId: plan.main[1].id,
      pins: [{ number: 3, sectionId: plan.main[0].id, x: 0.5, y: 0.5 }],
    });
    expect(
      doc.querySelectorAll("main > *")[1].hasAttribute("data-editor-selected"),
    ).toBe(true);
    expect(doc.querySelector("[data-portal-pin='3']")).not.toBeNull();
  });
});
