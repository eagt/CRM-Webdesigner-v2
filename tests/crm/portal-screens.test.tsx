import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CompanyActions } from "@/crm/portal/CompanyActions";
import { ProjectList } from "@/crm/portal/ProjectList";
import { ProjectScreen } from "@/crm/portal/ProjectScreen";
import {
  portalSlugOfHref,
  renderPortalDocument,
} from "@/crm/portal/preview-document";
import { projectHref } from "@/crm/portal/links";
import type {
  ProjectListOutcome,
  ProjectViewOutcome,
} from "@/crm/portal/projects";
import { fixtureSpec } from "../renderer/helpers";
import { expectNoA11yViolations } from "../helpers/axe";

// P6.1: the client portal screens. The data rules are in
// `tests/integration/portal.test.ts`.

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

const PROJECT = "11111111-1111-4111-8111-111111111111";
const SITE = "22222222-2222-4222-8222-222222222222";
const studio = fixtureSpec("valid-studio");

function view(
  overrides: Partial<Extract<ProjectViewOutcome, { ok: true }>> = {},
  site: Partial<
    NonNullable<Extract<ProjectViewOutcome, { ok: true }>["site"]>
  > = {},
): ProjectViewOutcome {
  return {
    ok: true,
    project: { id: PROJECT, name: "Bakery" },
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

describe("ProjectList", () => {
  it("lists the projects as links to their screens, accessibly", async () => {
    const { container } = render(
      <ProjectList
        outcome={{
          ok: true,
          projects: [
            { id: PROJECT, name: "Bakery" },
            { id: SITE, name: "Florist" },
          ],
        }}
      />,
    );
    const link = screen.getByRole("link", { name: "Open Bakery" });
    expect(link.getAttribute("href")).toBe(`/projects/${PROJECT}`);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    await expectNoA11yViolations(container);
  });

  it("says plainly when there are none, and when the read failed", async () => {
    const { container, rerender } = render(
      <ProjectList outcome={{ ok: true, projects: [] }} />,
    );
    expect(screen.getByText(/no companies yet/i)).toBeTruthy();
    await expectNoA11yViolations(container);
    rerender(<ProjectList outcome={{ ok: false, code: "failed" }} />);
    expect(screen.getByRole("alert").textContent).toMatch(/could not be read/);
  });
});

describe("company site actions", () => {
  it("keeps creation off the company list and points each action at the selected company and site", () => {
    render(
      <>
        <ProjectList
          outcome={{ ok: true, projects: [{ id: PROJECT, name: "Bakery" }] }}
          canCreate
        />
        <CompanyActions projectId={PROJECT} siteId={SITE} role="admin" />
      </>,
    );
    expect(
      screen.getByRole("link", { name: "New Site" }).getAttribute("href"),
    ).toBe(`/projects/${PROJECT}/new-site`);
    expect(
      screen.getByRole("link", { name: "Import Site" }).getAttribute("href"),
    ).toBe(`/projects/${PROJECT}/import`);
    expect(
      screen.getByRole("link", { name: "Export Site" }).getAttribute("href"),
    ).toBe(`/projects/${PROJECT}/export?site=${SITE}`);
  });
  it("keeps the existing role and no-site restrictions", () => {
    const { rerender } = render(
      <CompanyActions projectId={PROJECT} role="admin" />,
    );
    expect(screen.queryByRole("link", { name: "Export Site" })).toBeNull();
    rerender(<CompanyActions projectId={PROJECT} siteId={SITE} role="team" />);
    expect(screen.getByRole("link", { name: "New Site" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Export Site" })).toBeNull();
    rerender(
      <CompanyActions projectId={PROJECT} siteId={SITE} role="client" />,
    );
    expect(screen.queryByRole("link", { name: "New Site" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Import Site" })).toBeNull();
    expect(screen.getByRole("link", { name: "Export Site" })).toBeTruthy();
  });
});

describe("ProjectScreen", () => {
  it("shows the preview frame, the page links and the history, read only", async () => {
    const { container } = render(
      <ProjectScreen outcome={view()} page="" sectionCss={[]} />,
    );
    const frame = screen.getByTitle(/Preview of the page/) as HTMLIFrameElement;
    expect(frame.getAttribute("sandbox")).toBe("allow-same-origin");
    expect(frame.getAttribute("srcdoc")).toContain("<!DOCTYPE html>");
    expect(screen.getByText(/Read only/)).toBeTruthy();
    const pages = within(
      screen.getByRole("navigation", { name: "Pages of the site" }),
    );
    expect(pages.getAllByRole("link")).toHaveLength(studio.pages.length);
    const history = within(
      screen.getByRole("navigation", { name: "Versions of the site" }),
    );
    expect(history.getAllByRole("listitem")).toHaveLength(3);
    expect(history.getByText("Version 3 (latest)")).toBeTruthy();
    expect(history.getByText("No description")).toBeTruthy();
    // No control that writes anything.
    expect(screen.queryByRole("button")).toBeNull();
    await expectNoA11yViolations(container, { iframes: false });
  });

  it("links each version, keeping the page, and the shown one has no link", () => {
    render(<ProjectScreen outcome={view()} page="services" sectionCss={[]} />);
    const one = screen.getByRole("link", { name: "Look at version 1" });
    expect(one.getAttribute("href")).toBe(
      `/projects/${PROJECT}?version=1&page=services`,
    );
    expect(
      screen.queryByRole("link", { name: "Look at version 3" }),
    ).toBeNull();
    expect(screen.getByText("Showing")).toBeTruthy();
  });

  it("says when an older version is shown, and links back to the latest", async () => {
    const { container } = render(
      <ProjectScreen
        outcome={view({}, { shownVersion: 1 })}
        page=""
        sectionCss={[]}
      />,
    );
    const note = screen.getByRole("status");
    expect(note.textContent).toContain("looking at version 1");
    expect(
      within(note)
        .getByRole("link", { name: "Back to the latest version" })
        .getAttribute("href"),
    ).toBe(`/projects/${PROJECT}`);
    await expectNoA11yViolations(container, { iframes: false });
  });

  it("tells the person when the asked-for version did not exist", () => {
    render(
      <ProjectScreen
        outcome={view({ versionMissing: true })}
        page=""
        sectionCss={[]}
      />,
    );
    expect(screen.getByRole("status").textContent).toMatch(/does not exist/);
  });

  it("a project with no site yet says so and offers the questionnaire", async () => {
    const { container } = render(
      <ProjectScreen
        outcome={{ ...view(), site: null, sites: [] } as ProjectViewOutcome}
        page=""
        sectionCss={[]}
        questionnaireHref={`/projects/${PROJECT}/questionnaire`}
      />,
    );
    expect(screen.getByText(/no site to look at yet/)).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Fill in the questionnaire" }),
    ).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("a refusal and a failure are alerts, and the refusal does not say whether the project exists", () => {
    const { rerender } = render(
      <ProjectScreen
        outcome={{ ok: false, code: "not_found" }}
        page=""
        sectionCss={[]}
      />,
    );
    expect(screen.getByRole("alert").textContent).toMatch(
      /not available to you/,
    );
    rerender(
      <ProjectScreen
        outcome={{ ok: false, code: "failed" }}
        page=""
        sectionCss={[]}
      />,
    );
    expect(screen.getByRole("alert").textContent).toMatch(/could not be read/);
  });

  it("offers a choice between several sites", () => {
    render(
      <ProjectScreen
        outcome={view({ sites: [{ id: SITE }, { id: PROJECT }] })}
        page=""
        sectionCss={[]}
      />,
    );
    const nav = screen.getByRole("navigation", {
      name: "Sites in this project",
    });
    expect(within(nav).getAllByRole("link")).toHaveLength(2);
    expect(
      screen
        .getByRole("link", { name: "Look at version 1" })
        .getAttribute("href"),
    ).toContain(`site=${SITE}`);
  });

  it("follows a link to another page of the site inside the frame, and ignores any other link", async () => {
    render(<ProjectScreen outcome={view()} page="" sectionCss={[]} />);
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
    expect(replace).toHaveBeenCalledWith(`/projects/${PROJECT}?page=services`, {
      scroll: false,
    });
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

  it("builds project addresses that keep only what was chosen", () => {
    expect(projectHref(PROJECT)).toBe(`/projects/${PROJECT}`);
    expect(projectHref(PROJECT, { version: 2, page: "a b" })).toBe(
      `/projects/${PROJECT}?version=2&page=a+b`,
    );
  });
});

describe("ProjectScreen: the team's tools for a saved site (P3.15)", () => {
  const answersOnly = () => ({
    ...studio,
    pages: studio.pages.map((page) => ({ ...page, sections: [] })),
  });
  const tools = () =>
    screen.queryByRole("region", { name: "Site tools" }) ?? undefined;

  it("shows no tools to someone who is not on the team (the default)", () => {
    render(<ProjectScreen outcome={view()} page="" sectionCss={[]} />);
    expect(tools()).toBeUndefined();
    expect(screen.queryByRole("link", { name: "Open the Editor" })).toBeNull();
  });

  it("links a written site to its editor and its answers, and says it is written", () => {
    render(
      <ProjectScreen outcome={view()} page="" sectionCss={[]} teamTools />,
    );
    const region = within(tools()!);
    expect(region.getByText("The site is written.")).toBeTruthy();
    expect(
      region
        .getByRole("link", { name: "Open the Editor" })
        .getAttribute("href"),
    ).toBe(`/sites/${SITE}/editor`);
    expect(
      region.getByRole("link", { name: "Edit Answers" }).getAttribute("href"),
    ).toBe(`/sites/${SITE}/answers`);
    expect(region.queryByRole("link", { name: "Write My Site" })).toBeNull();
  });

  it("says a site with only its answers has no text yet, and offers Write My Site", () => {
    render(
      <ProjectScreen
        outcome={view({}, { spec: answersOnly() })}
        page=""
        sectionCss={[]}
        teamTools
      />,
    );
    const region = within(tools()!);
    expect(
      region.getByText("Your answers are saved. The site has no text yet."),
    ).toBeTruthy();
    expect(
      region.getByRole("link", { name: "Write My Site" }).getAttribute("href"),
    ).toBe(`/sites/${SITE}/continue`);
    expect(region.getByRole("link", { name: "Open the Editor" })).toBeTruthy();
    expect(region.getByRole("link", { name: "Edit Answers" })).toBeTruthy();
  });

  it("offers Import Again to the team for a site imported from an address (P7.11)", () => {
    render(
      <ProjectScreen outcome={view()} page="" sectionCss={[]} teamTools />,
    );
    const region = within(tools()!);
    expect(
      region.getByRole("link", { name: "Import Again" }).getAttribute("href"),
    ).toBe(`/sites/${SITE}/import-again`);
  });

  it("does not offer Import Again for a questionnaire site", () => {
    const fromAnswers = {
      ...studio,
      source: { origin: "questionnaire" },
    } as unknown as typeof studio;
    render(
      <ProjectScreen
        outcome={view({}, { spec: fromAnswers })}
        page=""
        sectionCss={[]}
        teamTools
      />,
    );
    expect(
      within(tools()!).queryByRole("link", { name: "Import Again" }),
    ).toBeNull();
  });

  it("has no accessibility violations", async () => {
    const { container } = render(
      <ProjectScreen
        outcome={view({}, { spec: answersOnly() })}
        page=""
        sectionCss={[]}
        teamTools
      />,
    );
    // The preview is a frame the checker cannot enter (jsdom): its page is checked elsewhere.
    await expectNoA11yViolations(container, { iframes: false });
  });
});
