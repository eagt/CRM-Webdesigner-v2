import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GenerationFlow, LONG_WAIT_MS } from "@/crm/generation/GenerationFlow";
import type { FlowState } from "@/crm/generation/state";
import { FAILURE, UI } from "@/crm/generation/strings";
import {
  FAILURE_CODES,
  type GenerationOutcome,
  type GenerationRequest,
  type SiteView,
} from "@/crm/generation/types";
import { QuestionnaireScreen } from "@/crm/questionnaire/QuestionnaireScreen";
import { expectNoA11yViolations } from "../helpers/axe";
import { bakery } from "../ai/helpers";

// P3.6: every state of the generation screen (ready, working, failed, done),
// what each button sends, focus, and axe on every state. `run` is a stand-in
// for the server action: no server, no database and no AI here.

const SITE_ID = "6f1f4c0e-2b1d-4c53-9d1e-0a1b2c3d4e5f";
const usage = { inputTokens: 1, outputTokens: 1, calls: 1 };
const site = (version = 2): SiteView => ({
  siteId: SITE_ID,
  version,
  pages: [
    {
      id: "page_home",
      title: "Home",
      sections: [
        { id: "sec_home_hero", type: "hero" },
        { id: "sec_home_services", type: "services" },
      ],
    },
    { id: "page_empty", title: "Gallery", sections: [] },
    {
      id: "page_contact",
      title: "Contact",
      sections: [{ id: "sec_contact_contact", type: "contact" }],
    },
  ],
});

/** A `run` whose answer the test gives when it is ready. */
function deferred() {
  const resolvers: ((outcome: GenerationOutcome) => void)[] = [];
  const run = vi.fn(
    (request: GenerationRequest) =>
      new Promise<GenerationOutcome>((resolve) => {
        void request;
        resolvers.push(resolve);
      }),
  );
  return {
    run,
    answer: (outcome: GenerationOutcome) =>
      act(async () => {
        resolvers.shift()?.(outcome);
      }),
  };
}

const success = (
  did: GenerationRequest["kind"] = "create",
  version = 2,
  warnings: string[] = [],
): GenerationOutcome => ({
  ok: true,
  did,
  site: site(version),
  warnings,
  usage,
});

function setup(initialState?: FlowState, run = deferred()) {
  const onEditAnswers = vi.fn();
  const view = render(
    <GenerationFlow
      answers={bakery()}
      run={run.run}
      onEditAnswers={onEditAnswers}
      {...(initialState ? { initialState } : {})}
    />,
  );
  return { ...view, ...run, onEditAnswers };
}

const heading = () => screen.getByRole("heading", { level: 2 });
const button = (name: string | RegExp) => screen.getByRole("button", { name });

const done = (
  over: Partial<Extract<FlowState, { phase: "done" }>> = {},
): FlowState => ({
  phase: "done",
  did: "create",
  site: site(),
  warnings: [],
  ...over,
});

afterEach(() => vi.useRealTimers());

describe("ready", () => {
  it("says the answers are complete, saves nothing and calls nothing until the person asks", () => {
    const { run } = setup();
    expect(heading().textContent).toBe("Your answers are complete");
    expect(screen.getByText(/Your answers are saved first/)).toBeTruthy();
    expect(run).not.toHaveBeenCalled();
  });

  it("sends the answers when asked", () => {
    const { run, onEditAnswers } = setup();
    fireEvent.click(button("Write my site"));
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]?.[0]).toEqual({
      kind: "create",
      answers: bakery(),
    });
    expect(onEditAnswers).not.toHaveBeenCalled();
  });

  it("offers Edit answers", () => {
    const { onEditAnswers } = setup();
    fireEvent.click(button("Edit answers"));
    expect(onEditAnswers).toHaveBeenCalledTimes(1);
  });
});

describe("working", () => {
  it("shows what is happening, takes focus, offers no button, and a second click cannot send twice", () => {
    const { run } = setup();
    fireEvent.click(button("Write my site"));
    expect(heading().textContent).toBe("Writing your site…");
    expect(document.activeElement).toBe(heading());
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(
      screen
        .getByText(/keep this page open/)
        .closest("section")
        ?.getAttribute("aria-busy"),
    ).toBe("true");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("says so when it is slow, in a live region, and only then", () => {
    vi.useFakeTimers();
    setup();
    fireEvent.click(button("Write my site"));
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");
    act(() => {
      vi.advanceTimersByTime(LONG_WAIT_MS - 1);
    });
    expect(status.textContent).toBe("");
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(status.textContent).toBe(UI.workingLong);
  });

  it("names what is being rewritten", () => {
    setup(done());
    fireEvent.click(button("Write again: top banner section on the Home page"));
    expect(heading().textContent).toBe("Writing this section again…");
  });
});

describe("done", () => {
  it("shows the version, the history note and what can be written again", async () => {
    const { answer } = setup();
    fireEvent.click(button("Write my site"));
    await answer(success("create", 2, ["The contact page has no section."]));
    expect(heading().textContent).toBe("Your site is written and saved");
    expect(document.activeElement).toBe(heading());
    expect(screen.getByText(/Saved as version 2\./)).toBeTruthy();
    expect(screen.getByText(/Earlier versions are kept/)).toBeTruthy();
    // The plan's warning is shown, in the plan's words.
    const note = screen.getByRole("note");
    expect(
      within(note).getByText("The contact page has no section."),
    ).toBeTruthy();
    // Pages without a writable section are not listed.
    expect(screen.queryByText("Gallery")).toBeNull();
    expect(
      screen.getAllByRole("button", { name: /^Write again: .* section/ }),
    ).toHaveLength(3);
  });

  it("gives each section button an accessible name that contains its visible words (WCAG 2.5.3)", () => {
    setup(done());
    for (const control of screen.getAllByRole("button", {
      name: /^Write again: /,
    })) {
      expect(control.getAttribute("aria-label")).toContain(
        control.textContent ?? "never",
      );
    }
  });

  it("sends a section rewrite from the version it is looking at, and shows the new version", async () => {
    const { run, answer } = setup(done());
    fireEvent.click(button("Write again: services section on the Home page"));
    expect(run).toHaveBeenCalledWith({
      kind: "section",
      siteId: SITE_ID,
      baseVersion: 2,
      sectionId: "sec_home_services",
    });
    await answer(success("section", 3));
    expect(heading().textContent).toBe("The section was written again");
    expect(screen.getByText(/Saved as version 3\./)).toBeTruthy();
  });

  it("asks before writing the whole site again, and Cancel sends nothing", () => {
    const { run } = setup(done());
    fireEvent.click(button("Write the whole site again"));
    const group = screen.getByRole("group", {
      name: "Write the whole site again?",
    });
    expect(document.activeElement).toBe(
      within(group).getByRole("heading", {
        name: "Write the whole site again?",
      }),
    );
    expect(within(group).getByText(/stays in the history/)).toBeTruthy();
    fireEvent.click(within(group).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("group")).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });

  it("writes the whole site again once confirmed", async () => {
    const { run, answer } = setup(done());
    fireEvent.click(button("Write the whole site again"));
    fireEvent.click(button("Yes, write it again"));
    expect(run).toHaveBeenCalledWith({
      kind: "all",
      siteId: SITE_ID,
      baseVersion: 2,
    });
    expect(heading().textContent).toBe("Writing the whole site again…");
    await answer(success("all", 3));
    expect(heading().textContent).toBe("The whole site was written again");
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("says when there is nothing to write again", () => {
    setup(done({ site: { siteId: SITE_ID, version: 1, pages: [] } }));
    expect(screen.getByText(UI.noSections)).toBeTruthy();
  });
});

describe("failed", () => {
  it("says what happened in plain words, takes focus and offers Try again", async () => {
    const { answer } = setup();
    fireEvent.click(button("Write my site"));
    await answer({ ok: false, code: "ai_not_set_up" });
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(heading().textContent).toBe("AI is not set up");
    expect(document.activeElement).toBe(heading());
    expect(screen.getByText(FAILURE.ai_not_set_up.body)).toBeTruthy();
    expect(button("Try again")).toBeTruthy();
    expect(button("Edit answers")).toBeTruthy();
  });

  it("says sign-in is not set up yet and that nothing was saved", async () => {
    const { answer } = setup();
    fireEvent.click(button("Write my site"));
    await answer({ ok: false, code: "not_signed_in" });
    expect(heading().textContent).toBe("Sign-in is not set up yet");
    expect(screen.getByText(/nothing was saved/)).toBeTruthy();
  });

  it("retries the same request after a failure that saved nothing", async () => {
    const { run, answer } = setup();
    fireEvent.click(button("Write my site"));
    await answer({ ok: false, code: "api_error" });
    fireEvent.click(button("Try again"));
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[1]?.[0]).toEqual(run.mock.calls[0]?.[0]);
  });

  it("retries a failed first write on the saved site, so a retry never makes a second site; the answers are not offered for editing", async () => {
    const { run, answer } = setup();
    fireEvent.click(button("Write my site"));
    await answer({
      ok: false,
      code: "invalid_output",
      site: { ...site(1), pages: [] },
    });
    expect(screen.queryByRole("button", { name: "Edit answers" })).toBeNull();
    // Nothing to go back to but an empty site: only the retry, and the news that the answers are safe.
    expect(
      screen.queryByRole("button", { name: "Back to the site" }),
    ).toBeNull();
    expect(screen.getByText(UI.answersSaved)).toBeTruthy();
    fireEvent.click(button("Try again"));
    expect(run.mock.calls[1]?.[0]).toEqual({
      kind: "all",
      siteId: SITE_ID,
      baseVersion: 1,
    });
    await answer(success("all", 2));
    expect(heading().textContent).toBe("The whole site was written again");
  });

  it("a failed rewrite keeps the site: Back to the site shows it again", async () => {
    const { answer } = setup(done());
    fireEvent.click(button("Write again: contact section on the Contact page"));
    await answer({ ok: false, code: "truncated" });
    expect(heading().textContent).toBe(FAILURE.truncated.title);
    fireEvent.click(button("Back to the site"));
    expect(screen.getByText(/Saved as version 2\./)).toBeTruthy();
    expect(heading().textContent).toBe("The latest version of the site");
  });

  it("a conflict offers the newer version, not a retry, and then rewrites from that version", async () => {
    const { run, answer } = setup(done());
    fireEvent.click(button("Write the whole site again"));
    fireEvent.click(button("Yes, write it again"));
    await answer({ ok: false, code: "conflict", site: site(5) });
    expect(heading().textContent).toBe("Someone saved a newer version");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    fireEvent.click(button("Show the latest version"));
    expect(screen.getByText(/Saved as version 5\./)).toBeTruthy();
    fireEvent.click(button("Write the whole site again"));
    fireEvent.click(button("Yes, write it again"));
    expect(run.mock.calls[1]?.[0]).toMatchObject({
      kind: "all",
      baseVersion: 5,
    });
  });

  it("a limit before the first write saves nothing: no retry now, the answers can still be edited", async () => {
    const { answer, onEditAnswers } = setup();
    fireEvent.click(button("Write my site"));
    await answer({ ok: false, code: "limit_day" });
    expect(heading().textContent).toBe(FAILURE.limit_day.title);
    expect(screen.getByText(FAILURE.limit_day.body)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    fireEvent.click(button("Edit answers"));
    expect(onEditAnswers).toHaveBeenCalledTimes(1);
  });

  it("a limit on a rewrite keeps the site and offers no retry, only the way back", async () => {
    for (const code of ["limit_month", "limit_day", "limit_site"] as const) {
      const { answer, unmount } = setup(done());
      fireEvent.click(
        button("Write again: contact section on the Contact page"),
      );
      await answer({ ok: false, code, site: site(2) });
      expect(heading().textContent).toBe(FAILURE[code].title);
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
      fireEvent.click(button("Back to the site"));
      expect(screen.getByText(/Saved as version 2\./)).toBeTruthy();
      unmount();
    }
  });

  it("a site that is already being written can be tried again", async () => {
    const { run, answer } = setup(done());
    fireEvent.click(button("Write again: contact section on the Contact page"));
    await answer({ ok: false, code: "busy", site: site(2) });
    expect(heading().textContent).toBe(FAILURE.busy.title);
    fireEvent.click(button("Try again"));
    expect(run.mock.calls[1]?.[0]).toEqual(run.mock.calls[0]?.[0]);
  });

  it("says no answer came back when the request itself fails, and lets the person try again", async () => {
    const run = vi
      .fn()
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce(success());
    render(
      <GenerationFlow
        answers={bakery()}
        run={run}
        onEditAnswers={() => undefined}
      />,
    );
    fireEvent.click(button("Write my site"));
    await act(async () => undefined);
    expect(heading().textContent).toBe("No answer came back");
    // The error text from the failure never reaches the page.
    expect(document.body.textContent).not.toContain("network down");
    fireEvent.click(button("Try again"));
    await act(async () => undefined);
    expect(heading().textContent).toBe("Your site is written and saved");
  });

  it("shows no technical detail for any failure", () => {
    for (const code of FAILURE_CODES) {
      const { container, unmount } = setup({
        phase: "error",
        request: { kind: "all", siteId: SITE_ID, baseVersion: 2 },
        code,
        site: site(),
      });
      expect(container.textContent).toContain(FAILURE[code].title);
      expect(container.textContent).not.toMatch(
        /\b(undefined|null|Error:|stack)\b/,
      );
      unmount();
    }
  });
});

describe("the questionnaire screen", () => {
  it("hands the finished answers to the flow, and Edit answers brings the form back with the values kept", async () => {
    const generate = vi
      .fn()
      .mockResolvedValue({ ok: false, code: "ai_not_set_up" });
    render(<QuestionnaireScreen generate={generate} />);
    // Fill the whole questionnaire the way the other screen test does.
    const type = (label: RegExp, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    const next = () => fireEvent.click(button(/^(Next|Review answers)$/));
    type(/^Business name/, "Ash Plumbing");
    type(/^What does the business do/, "Plumbing for homes.");
    next();
    type(/^Service 1 name/, "Boiler repair");
    next();
    type(/^Who are your customers/, "Homeowners");
    fireEvent.click(screen.getByLabelText(/Get in touch/));
    next();
    fireEvent.click(screen.getByLabelText(/Professional/));
    next();
    next();
    fireEvent.click(screen.getByLabelText(/^Modern/));
    next();
    fireEvent.click(button("Finish questionnaire"));
    expect(heading().textContent).toBe("Your answers are complete");
    expect(generate).not.toHaveBeenCalled();
    fireEvent.click(button("Write my site"));
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0]?.[0]).toMatchObject({
      kind: "create",
      answers: { business: { name: "Ash Plumbing" } },
    });
    await act(async () => undefined);
    expect(heading().textContent).toBe("AI is not set up");
    // Nothing was saved, so the answers can still be edited, and they are kept.
    fireEvent.click(button("Edit answers"));
    expect(
      (screen.getByLabelText(/^Business name/) as HTMLInputElement).value,
    ).toBe("Ash Plumbing");
  });
});

/** What the server works out from the stored site (P4.12). */
const teamSite = (): SiteView => ({
  ...site(),
  rewrite: {
    textReplaced: [
      { page: "Home", sections: ["hero", "footer"] },
      { page: "About", sections: ["about", "footer"] },
    ],
    pagesRemoved: ["About"],
    pagesAdded: [],
    pictures: [{ page: "Home", section: "hero", count: 2 }],
    hidden: [{ page: "About", section: "about" }],
    addedByHand: [{ page: "About", section: "services", movedTo: "Home" }],
    pageSeo: [],
    notKept: [{ page: "Contact", section: "contact", why: "no-place" }],
  },
});

describe("asking before writing the whole site again: what is replaced and kept (P4.12)", () => {
  function confirmation() {
    const result = setup(done({ site: teamSite() }));
    fireEvent.click(button("Write the whole site again"));
    const group = screen.getByRole("group", {
      name: "Write the whole site again?",
    });
    return { ...result, group };
  }

  it("lists in words what is replaced, what is kept and what cannot be kept, by page and section", () => {
    const { group } = confirmation();
    const lists = (title: string) =>
      within(within(group).getByRole("region", { name: title }))
        .getAllByRole("listitem")
        .map((item) => item.textContent);
    expect(lists("Will be replaced")).toEqual([
      "The text of the top banner and footer on the Home page",
      "The text of the about and footer on the About page",
      "The About page, which the answers no longer ask for",
      "Page names, the menu links and the search description of the site",
    ]);
    expect(lists("Will be kept")).toEqual([
      "The 2 pictures in the top banner section on the Home page",
      "The about section on the About page stays hidden",
      "The services section your team added on the About page, moved to the Home page",
      "The layout of each kept section, the design settings, the media library, forms, redirects and the blog",
    ]);
    expect(lists("Cannot be kept")).toEqual([
      "The contact section on the Contact page: the new site has no place for it",
    ]);
  });

  it("no longer says the team's work is not carried over", () => {
    const { group } = confirmation();
    expect(group.textContent).not.toMatch(/not carried over/);
    expect(group.textContent).toMatch(/Your team's own work is kept/);
  });

  it("focus is on the question's heading, and the list does not add a live region", () => {
    const { group } = confirmation();
    expect(document.activeElement).toBe(
      within(group).getByRole("heading", { level: 3 }),
    );
    // The lists are plain text: no live region is added to the screen.
    expect(screen.queryAllByRole("status")).toHaveLength(0);
  });

  it("leaves out an empty group, and shows only the sentence for a site with no summary", () => {
    setup(done());
    fireEvent.click(button("Write the whole site again"));
    const group = screen.getByRole("group");
    expect(within(group).queryAllByRole("region")).toHaveLength(0);
    expect(within(group).getByText(UI.confirmAllBody)).toBeTruthy();
  });

  it("sends the same request as before once confirmed", async () => {
    const { run } = confirmation();
    fireEvent.click(button("Yes, write it again"));
    expect(run).toHaveBeenCalledWith({
      kind: "all",
      siteId: SITE_ID,
      baseVersion: 2,
    });
  });
});

describe("accessibility (axe)", () => {
  const states: [string, FlowState | undefined][] = [
    ["ready", undefined],
    [
      "working",
      { phase: "working", request: { kind: "create", answers: bakery() } },
    ],
    [
      "working a section",
      {
        phase: "working",
        request: {
          kind: "section",
          siteId: SITE_ID,
          baseVersion: 2,
          sectionId: "x",
        },
        site: site(),
      },
    ],
    ["done", done()],
    [
      "done with warnings",
      done({ warnings: ["The contact page has no section."] }),
    ],
    [
      "done with nothing to rewrite",
      done({ site: { siteId: SITE_ID, version: 1, pages: [] } }),
    ],
  ];
  for (const [name, state] of states) {
    it(`has no violations: ${name}`, async () => {
      const { container } = setup(state);
      await expectNoA11yViolations(container);
    });
  }

  it("has no violations: asking, with the lists of what is replaced and kept", async () => {
    const { container } = setup(done({ site: teamSite() }));
    fireEvent.click(button("Write the whole site again"));
    await expectNoA11yViolations(container);
  });

  it("has no violations: asking before writing the whole site again", async () => {
    const { container } = setup(done());
    fireEvent.click(button("Write the whole site again"));
    await expectNoA11yViolations(container);
  });

  for (const code of FAILURE_CODES) {
    it(`has no violations: failed with ${code}`, async () => {
      const { container } = setup({
        phase: "error",
        request: { kind: "create", answers: bakery() },
        code,
        ...(code === "conflict" || code === "api_error"
          ? { site: site() }
          : {}),
      });
      await expectNoA11yViolations(container);
    });
  }

  it("has no violations: the whole page, as a page, in the ready state", async () => {
    const { container } = render(
      <QuestionnaireScreen
        generate={vi.fn().mockResolvedValue({ ok: false, code: "api_error" })}
      />,
    );
    await expectNoA11yViolations(container, { page: true });
  });
});
