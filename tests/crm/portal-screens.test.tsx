import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CompanyList } from "@/crm/portal/CompanyList";
import { CompanyScreen } from "@/crm/portal/CompanyScreen";
import {
  portalSlugOfHref,
  renderPortalDocument,
} from "@/crm/portal/preview-document";
import { companyHref } from "@/crm/portal/links";
import type { CompanyViewOutcome } from "@/crm/portal/companies";
import { fixtureSpec } from "../renderer/helpers";
import { expectNoA11yViolations } from "../helpers/axe";

// P6.1: the client portal screens. The data rules are in
// `tests/integration/portal.test.ts`.

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

const COMPANY = "11111111-1111-4111-8111-111111111111";
const SITE = "22222222-2222-4222-8222-222222222222";
const studio = fixtureSpec("valid-studio");

function view(
  overrides: Partial<Extract<CompanyViewOutcome, { ok: true }>> = {},
  site: Partial<
    NonNullable<Extract<CompanyViewOutcome, { ok: true }>["site"]>
  > = {},
): CompanyViewOutcome {
  return {
    ok: true,
    company: { id: COMPANY, name: "Bakery" },
    sites: [{ id: SITE }],
    versionMissing: false,
    site: {
      id: SITE,
      latestVersion: 3,
      shownVersion: 3,
      spec: studio,
      history: [
        { version: 3, summary: "Third", createdAt: "2026-11-29T10:00:00Z" },
        { version: 2, summary: "", createdAt: "2026-11-28T10:00:00Z" },
        { version: 1, summary: "First", createdAt: "2026-11-27T10:00:00Z" },
      ],
      historyTruncated: false,
      ...site,
    },
    ...overrides,
  };
}

beforeEach(() => replace.mockClear());

describe("CompanyList", () => {
  it("lists the companies as links to their screens, accessibly", async () => {
    const { container } = render(
      <CompanyList
        outcome={{
          ok: true,
          companies: [
            { id: COMPANY, name: "Bakery" },
            { id: SITE, name: "Florist" },
          ],
        }}
      />,
    );
    const link = screen.getByRole("link", { name: "Open Bakery" });
    expect(link.getAttribute("href")).toBe(`/companies/${COMPANY}`);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    // UI4.2: each company is a Card, its link the shadcn link style.
    expect(container.querySelectorAll('[data-slot="card"]')).toHaveLength(2);
    expect(link.className).not.toMatch(/companyItem|link_/);
    expect(link.className).toContain("underline-offset-4");
    await expectNoA11yViolations(container);
  });

  it("says plainly when there are none, and when the read failed", async () => {
    const { container, rerender } = render(
      <CompanyList outcome={{ ok: true, companies: [] }} />,
    );
    expect(screen.getByText(/no companies yet/i)).toBeTruthy();
    await expectNoA11yViolations(container);
    rerender(<CompanyList outcome={{ ok: false, code: "failed" }} />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toMatch(/could not be read/);
    expect(alert.getAttribute("data-slot")).toBe("alert");
    expect(alert.className).toContain("text-destructive");
  });
});

describe("CompanyScreen", () => {
  it("shows the preview frame, the page links and the history, with no read-only notice", async () => {
    const { container } = render(
      <CompanyScreen outcome={view()} page="" sectionCss={[]} />,
    );
    const frame = screen.getByTitle(/Preview of the page/) as HTMLIFrameElement;
    expect(frame.getAttribute("sandbox")).toBe("allow-same-origin");
    expect(frame.getAttribute("srcdoc")).toContain("<!DOCTYPE html>");
    expect(
      screen.queryByText(/read only|view only|you can look, (but )?you can/i),
    ).toBeNull();
    const pages = within(
      screen.getByRole("navigation", { name: "Pages of the site" }),
    );
    expect(pages.getAllByRole("link")).toHaveLength(studio.pages.length);
    const history = within(
      screen.getByRole("navigation", { name: "Versions of the site" }),
    );
    expect(history.getAllByRole("listitem")).toHaveLength(3);
    expect(
      document.querySelectorAll('[data-slot="card"]').length,
    ).toBeGreaterThanOrEqual(3);
    expect(history.getByText("Version 3 (latest)")).toBeTruthy();
    expect(history.getByText("No description")).toBeTruthy();
    // No control that writes anything.
    expect(screen.queryByRole("button")).toBeNull();
    await expectNoA11yViolations(container, { iframes: false });
  });

  it("links each version, keeping the page, and the shown one has no link", () => {
    render(<CompanyScreen outcome={view()} page="services" sectionCss={[]} />);
    const one = screen.getByRole("link", { name: "Look at version 1" });
    expect(one.getAttribute("href")).toBe(
      `/companies/${COMPANY}?version=1&page=services`,
    );
    expect(
      screen.queryByRole("link", { name: "Look at version 3" }),
    ).toBeNull();
    expect(screen.getByText("Showing")).toBeTruthy();
  });

  it("says when an older version is shown, and links back to the latest", async () => {
    const { container } = render(
      <CompanyScreen
        outcome={view({}, { shownVersion: 1 })}
        page=""
        sectionCss={[]}
      />,
    );
    const note = screen.getByRole("status");
    expect(note.getAttribute("data-slot")).toBe("alert");
    expect(note.textContent).toContain("looking at version 1");
    expect(
      within(note)
        .getByRole("link", { name: "Back to the latest version" })
        .getAttribute("href"),
    ).toBe(`/companies/${COMPANY}`);
    await expectNoA11yViolations(container, { iframes: false });
  });

  it("tells the person when the asked-for version did not exist", () => {
    render(
      <CompanyScreen
        outcome={view({ versionMissing: true })}
        page=""
        sectionCss={[]}
      />,
    );
    const note = screen.getByRole("status");
    expect(note.getAttribute("data-slot")).toBe("alert");
    expect(note.textContent).toMatch(/does not exist/);
  });

  it("a company with no site yet says so and offers the questionnaire", async () => {
    const { container } = render(
      <CompanyScreen
        outcome={{ ...view(), site: null, sites: [] } as CompanyViewOutcome}
        page=""
        sectionCss={[]}
        questionnaireHref={`/companies/${COMPANY}/questionnaire`}
      />,
    );
    expect(screen.getByText(/no site to look at yet/)).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Fill in the questionnaire" }),
    ).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("a refusal and a failure are alerts, and the refusal does not say whether the company exists", () => {
    const { rerender } = render(
      <CompanyScreen
        outcome={{ ok: false, code: "not_found" }}
        page=""
        sectionCss={[]}
      />,
    );
    expect(screen.getByRole("alert").textContent).toMatch(
      /not available to you/,
    );
    expect(screen.getByRole("alert").getAttribute("data-slot")).toBe("alert");
    rerender(
      <CompanyScreen
        outcome={{ ok: false, code: "failed" }}
        page=""
        sectionCss={[]}
      />,
    );
    expect(screen.getByRole("alert").textContent).toMatch(/could not be read/);
  });

  it("offers a choice between several sites", () => {
    render(
      <CompanyScreen
        outcome={view({ sites: [{ id: SITE }, { id: COMPANY }] })}
        page=""
        sectionCss={[]}
      />,
    );
    const nav = screen.getByRole("navigation", {
      name: "Sites in this company",
    });
    expect(within(nav).getAllByRole("link")).toHaveLength(2);
    expect(
      screen
        .getByRole("link", { name: "Look at version 1" })
        .getAttribute("href"),
    ).toContain(`site=${SITE}`);
  });

  it("follows a link to another page of the site inside the frame, and ignores any other link", async () => {
    render(<CompanyScreen outcome={view()} page="" sectionCss={[]} />);
    const frame = screen.getByTitle(/Preview of the page/) as HTMLIFrameElement;
    const doc = frame.contentDocument;
    if (!doc) throw new Error("no frame document");
    doc.open();
    doc.write(
      `<!DOCTYPE html><body><a id="in" href="/preview/services">in</a><a id="out" href="https://example.com/">out</a></body>`,
    );
    doc.close();
    await act(async () => {
      fireEvent.load(frame);
    });
    const click = (id: string) => {
      const event = new doc.defaultView!.MouseEvent("click", {
        bubbles: true,
        cancelable: true,
      });
      doc.getElementById(id)!.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(click("out")).toBe(true); // nothing leaves the preview
    expect(replace).not.toHaveBeenCalled();
    expect(click("in")).toBe(true);
    expect(replace).toHaveBeenCalledWith(
      `/companies/${COMPANY}?page=services`,
      {
        scroll: false,
      },
    );
  });
});

describe("preview document", () => {
  it("leaves out a hidden section, which the team's editor shows", () => {
    const home = studio.pages[0];
    const hidden = home.sections.find((s) => s.type !== "footer");
    if (!hidden) throw new Error("fixture has no section");
    const edited = structuredClone(studio);
    const target = edited.pages[0].sections.find((s) => s.id === hidden.id)!;
    target.visible = false;
    const before = renderPortalDocument(studio, "", []).plan;
    const after = renderPortalDocument(edited, "", []).plan;
    const ids = (p: typeof before) =>
      [...p.main, ...p.footers].map((s) => s.id);
    expect(ids(before)).toContain(hidden.id);
    expect(ids(after)).not.toContain(hidden.id);
  });

  it("falls back to the home page for a slug the spec does not have", () => {
    expect(renderPortalDocument(studio, "no-such-page", []).slug).toBe("");
    expect(renderPortalDocument(studio, "services", []).slug).toBe("services");
  });

  it("reads page links only under the preview base", () => {
    expect(portalSlugOfHref("/preview")).toBe("");
    expect(portalSlugOfHref("/preview/about/")).toBe("about");
    expect(portalSlugOfHref("/preview/a/b?x=1#y")).toBe("a/b");
    expect(portalSlugOfHref("/other")).toBeNull();
    expect(portalSlugOfHref("//evil.example/preview/x")).toBeNull();
    expect(portalSlugOfHref(null)).toBeNull();
  });

  it("builds company addresses that keep only what was chosen", () => {
    expect(companyHref(COMPANY)).toBe(`/companies/${COMPANY}`);
    expect(companyHref(COMPANY, { version: 2, page: "a b" })).toBe(
      `/companies/${COMPANY}?version=2&page=a+b`,
    );
  });
});

describe("CompanyScreen: the company page layout (X.25)", () => {
  const OTHER = "33333333-3333-4333-8333-333333333333";
  const answersOnly = () => ({
    ...studio,
    pages: studio.pages.map((page) => ({ ...page, sections: [] })),
  });
  type Who = "admin" | "team" | "client";
  const show = (role: Who, outcome = view()) =>
    render(
      <CompanyScreen outcome={outcome} page="" sectionCss={[]} role={role} />,
    );
  const href = (name: string) =>
    screen.getByRole("link", { name }).getAttribute("href");
  const tools = () => screen.queryByRole("region", { name: "Site tools" });
  const tabs = () =>
    within(screen.getByRole("navigation", { name: "Sites in this company" }));

  describe.each(["admin", "team"] as const)("for %s", (role) => {
    it("has the company name and Import Site in the header row", () => {
      show(role);
      const header = within(screen.getByTestId("company-header"));
      expect(
        header.getByRole("heading", { level: 1, name: "Bakery" }),
      ).toBeTruthy();
      expect(
        header.getByRole("link", { name: "Import Site" }).getAttribute("href"),
      ).toBe(`/companies/${COMPANY}/import`);
      expect(header.queryByRole("link", { name: "New Site" })).toBeNull();
    });

    it("shows the sites as tabs, one site included, with New Site last", () => {
      show(role);
      const links = tabs().getAllByRole("link");
      expect(links.map((l) => l.textContent)).toEqual(["Site 1", "+ New Site"]);
      expect(links[0].getAttribute("aria-current")).toBe("page");
      expect(tabs().getByRole("link", { name: "New Site" })).toBe(links[1]);
      // One child, or the flex button drops the space after the plus.
      expect(links[1].childNodes).toHaveLength(1);
      expect(links[1].getAttribute("href")).toBe(
        `/companies/${COMPANY}/new-site`,
      );
    });

    it("names the selected site in the heading", () => {
      show(role, view({ sites: [{ id: OTHER }, { id: SITE }] }));
      expect(
        within(tools()!).getByRole("heading", {
          level: 2,
          name: "Site 2 is written",
        }),
      ).toBeTruthy();
      const links = tabs().getAllByRole("link");
      expect(links).toHaveLength(3);
      expect(links[0].getAttribute("aria-current")).toBeNull();
      expect(links[1].getAttribute("aria-current")).toBe("page");
      expect(links[0].getAttribute("href")).toBe(
        `/companies/${COMPANY}?site=${OTHER}`,
      );
    });

    it("links a written site to its editor and its answers", () => {
      show(role);
      expect(href("Open the Editor")).toBe(`/sites/${SITE}/editor`);
      expect(href("Edit Answers")).toBe(`/sites/${SITE}/answers`);
      expect(screen.queryByRole("link", { name: "Write My Site" })).toBeNull();
    });

    it("says a site with no text yet has none, and offers Write My Site", () => {
      show(role, view({}, { spec: answersOnly() }));
      expect(
        within(tools()!).getByRole("heading", {
          level: 2,
          name: "Site 1 has no text yet",
        }),
      ).toBeTruthy();
      expect(href("Write My Site")).toBe(`/sites/${SITE}/continue`);
    });

    it("offers Import Again only for a site imported from an address", () => {
      const { unmount } = show(role);
      expect(href("Import Again")).toBe(`/sites/${SITE}/import-again`);
      unmount();
      const fromAnswers = {
        ...studio,
        source: { origin: "questionnaire" },
      } as unknown as typeof studio;
      show(role, view({}, { spec: fromAnswers }));
      expect(screen.queryByRole("link", { name: "Import Again" })).toBeNull();
    });

    it("styles Open the Editor solid, and the other actions dashed but clickable", () => {
      show(role);
      const solid = screen.getByRole("link", { name: "Open the Editor" });
      expect(solid.getAttribute("data-slot")).toBe("button");
      expect(solid.className).toContain("bg-primary");
      expect(solid.className).not.toMatch(/solidButton|dashedButton/);
      for (const name of [
        "Import Site",
        "New Site",
        "Edit Answers",
        "Import Again",
      ]) {
        const link = screen.getByRole("link", { name });
        expect(link.getAttribute("data-slot"), name).toBe("button");
        expect(link.className, name).toContain("border-dashed");
        expect(link.className, name).not.toMatch(/dashedButton/);
        expect(link.getAttribute("href"), name).toBeTruthy();
        expect(link.hasAttribute("aria-disabled"), name).toBe(false);
      }
    });

    it("draws the site tabs with the shadcn button styles, the current one marked", () => {
      show(role);
      const [first] = tabs().getAllByRole("link");
      expect(first.className).not.toMatch(/tab_|_tab/);
      expect(first.getAttribute("data-slot")).toBe("button");
      expect(first.getAttribute("aria-current")).toBe("page");
      expect(first.className).toContain("border-b-primary");
    });

    it("keeps New Site and Import Site for a company with no site yet", () => {
      show(role, {
        ...view(),
        site: null,
        sites: [],
      } as CompanyViewOutcome);
      expect(href("New Site")).toBe(`/companies/${COMPANY}/new-site`);
      expect(href("Import Site")).toBe(`/companies/${COMPANY}/import`);
      expect(screen.queryByRole("link", { name: "Export Site" })).toBeNull();
      expect(tools()).toBeNull();
    });

    it("has no accessibility violations", async () => {
      const { container } = show(role, view({}, { spec: answersOnly() }));
      // The preview is a frame the checker cannot enter (jsdom).
      await expectNoA11yViolations(container, { iframes: false });
    });
  });

  it("gives Export Site, for the selected site, to an administrator", () => {
    show("admin");
    const link = within(screen.getByTestId("company-header")).getByRole(
      "link",
      { name: "Export Site" },
    );
    expect(link.getAttribute("href")).toBe(
      `/companies/${COMPANY}/export?site=${SITE}`,
    );
    expect(link.getAttribute("data-slot")).toBe("button");
    expect(link.className).toContain("border-border");
    expect(link.className).not.toContain("outlineButton");
  });

  it("does not give Export Site to a team member", () => {
    show("team");
    expect(screen.queryByRole("link", { name: "Export Site" })).toBeNull();
  });

  describe("for a client", () => {
    it.each([
      "New Site",
      "Import Site",
      "Export Site",
      "Open the Editor",
      "Edit Answers",
      "Import Again",
      "Write My Site",
    ])("never shows %s", (name) => {
      show("client");
      expect(screen.queryByRole("link", { name })).toBeNull();
      expect(tools()).toBeNull();
    });

    it("keeps the name, the site tabs, the preview and the versions", () => {
      show("client");
      expect(
        screen.getByRole("heading", { level: 1, name: "Bakery" }),
      ).toBeTruthy();
      expect(tabs().getAllByRole("link")).toHaveLength(1);
      expect(screen.getByTitle(/Preview of the page/)).toBeTruthy();
      expect(
        screen.getByRole("navigation", { name: "Versions of the site" }),
      ).toBeTruthy();
    });

    it("shows no empty tab row for a company with no site yet", () => {
      show("client", {
        ...view(),
        site: null,
        sites: [],
      } as CompanyViewOutcome);
      expect(
        screen.queryByRole("navigation", { name: "Sites in this company" }),
      ).toBeNull();
    });

    it("has no accessibility violations", async () => {
      const { container } = show("client");
      await expectNoA11yViolations(container, { iframes: false });
    });
  });

  it("puts the header, the tabs and the site's actions above the preview", () => {
    show("admin");
    const order = [
      screen.getByTestId("company-header"),
      screen.getByRole("navigation", { name: "Sites in this company" }),
      tools()!,
      screen.getByTitle(/Preview of the page/),
    ];
    for (let i = 1; i < order.length; i++) {
      expect(
        order[i - 1].compareDocumentPosition(order[i]) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });
});
