import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { StrictMode } from "react";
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
import { expectNoModuleClasses, slot } from "../helpers/shadcn";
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
    fireEvent.click(button("Write My Site"));
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]?.[0]).toEqual({
      kind: "create",
      answers: bakery(),
    });
    expect(onEditAnswers).not.toHaveBeenCalled();
  });

  it("offers Edit answers", () => {
    const { onEditAnswers } = setup();
    fireEvent.click(button("Edit Answers"));
    expect(onEditAnswers).toHaveBeenCalledTimes(1);
  });
});

describe("working", () => {
  it("shows what is happening, takes focus, offers no button, and a second click cannot send twice", () => {
    const { run } = setup();
    fireEvent.click(button("Write My Site"));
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
    fireEvent.click(button("Write My Site"));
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
    fireEvent.click(button("Write Again: top banner section on the Home page"));
    expect(heading().textContent).toBe("Writing this section again…");
  });
});

describe("done", () => {
  it("shows the version, the history note and what can be written again", async () => {
    const { answer } = setup();
    fireEvent.click(button("Write My Site"));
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
      screen.getAllByRole("button", { name: /^Write Again: .* section/ }),
    ).toHaveLength(3);
  });

  it("gives each section button an accessible name that contains its visible words (WCAG 2.5.3)", () => {
    setup(done());
    for (const control of screen.getAllByRole("button", {
      name: /^Write Again: /,
    })) {
      expect(control.getAttribute("aria-label")).toContain(
        control.textContent ?? "never",
      );
    }
  });

  it("sends a section rewrite from the version it is looking at, and shows the new version", async () => {
    const { run, answer } = setup(done());
    fireEvent.click(button("Write Again: services section on the Home page"));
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
    fireEvent.click(button("Write the Whole Site Again"));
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
    fireEvent.click(button("Write the Whole Site Again"));
    fireEvent.click(button("Yes, Write It Again"));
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
    fireEvent.click(button("Write My Site"));
    await answer({ ok: false, code: "ai_not_set_up" });
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(heading().textContent).toBe("The AI is not set up yet");
    expect(document.activeElement).toBe(heading());
    expect(screen.getByText(FAILURE.ai_not_set_up.body)).toBeTruthy();
    expect(button("Try Again")).toBeTruthy();
    expect(button("Edit Answers")).toBeTruthy();
  });

  it("says the person is not signed in and that nothing was saved", async () => {
    const { answer } = setup();
    fireEvent.click(button("Write My Site"));
    await answer({ ok: false, code: "not_signed_in" });
    expect(heading().textContent).toBe("You are not signed in");
    expect(screen.getByText(/nothing was saved/)).toBeTruthy();
  });

  it("retries the same request after a failure that saved nothing", async () => {
    const { run, answer } = setup();
    fireEvent.click(button("Write My Site"));
    await answer({ ok: false, code: "api_error" });
    fireEvent.click(button("Try Again"));
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[1]?.[0]).toEqual(run.mock.calls[0]?.[0]);
  });

  it("retries a failed first write on the saved site, so a retry never makes a second site; the answers are not offered for editing", async () => {
    const { run, answer } = setup();
    fireEvent.click(button("Write My Site"));
    await answer({
      ok: false,
      code: "invalid_output",
      site: { ...site(1), pages: [] },
    });
    expect(screen.queryByRole("button", { name: "Edit Answers" })).toBeNull();
    // Nothing to go back to but an empty site: only the retry, and the news that the answers are safe.
    expect(
      screen.queryByRole("button", { name: "Back to the Site" }),
    ).toBeNull();
    expect(screen.getByText(UI.answersSaved)).toBeTruthy();
    fireEvent.click(button("Try Again"));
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
    fireEvent.click(button("Write Again: contact section on the Contact page"));
    await answer({ ok: false, code: "truncated" });
    expect(heading().textContent).toBe(FAILURE.truncated.title);
    fireEvent.click(button("Back to the Site"));
    expect(screen.getByText(/Saved as version 2\./)).toBeTruthy();
    expect(heading().textContent).toBe("The latest version of the site");
  });

  it("a conflict offers the newer version, not a retry, and then rewrites from that version", async () => {
    const { run, answer } = setup(done());
    fireEvent.click(button("Write the Whole Site Again"));
    fireEvent.click(button("Yes, Write It Again"));
    await answer({ ok: false, code: "conflict", site: site(5) });
    expect(heading().textContent).toBe("Someone saved a newer version");
    expect(screen.queryByRole("button", { name: "Try Again" })).toBeNull();
    fireEvent.click(button("Show the Latest Version"));
    expect(screen.getByText(/Saved as version 5\./)).toBeTruthy();
    fireEvent.click(button("Write the Whole Site Again"));
    fireEvent.click(button("Yes, Write It Again"));
    expect(run.mock.calls[1]?.[0]).toMatchObject({
      kind: "all",
      baseVersion: 5,
    });
  });

  it("a limit before the first write saves nothing: no retry now, the answers can still be edited", async () => {
    const { answer, onEditAnswers } = setup();
    fireEvent.click(button("Write My Site"));
    await answer({ ok: false, code: "limit_day" });
    expect(heading().textContent).toBe(FAILURE.limit_day.title);
    expect(screen.getByText(FAILURE.limit_day.body)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try Again" })).toBeNull();
    fireEvent.click(button("Edit Answers"));
    expect(onEditAnswers).toHaveBeenCalledTimes(1);
  });

  it("a limit on a rewrite keeps the site and offers no retry, only the way back", async () => {
    for (const code of ["limit_month", "limit_day", "limit_site"] as const) {
      const { answer, unmount } = setup(done());
      fireEvent.click(
        button("Write Again: contact section on the Contact page"),
      );
      await answer({ ok: false, code, site: site(2) });
      expect(heading().textContent).toBe(FAILURE[code].title);
      expect(screen.queryByRole("button", { name: "Try Again" })).toBeNull();
      fireEvent.click(button("Back to the Site"));
      expect(screen.getByText(/Saved as version 2\./)).toBeTruthy();
      unmount();
    }
  });

  it("a site that is already being written can be tried again", async () => {
    const { run, answer } = setup(done());
    fireEvent.click(button("Write Again: contact section on the Contact page"));
    await answer({ ok: false, code: "busy", site: site(2) });
    expect(heading().textContent).toBe(FAILURE.busy.title);
    fireEvent.click(button("Try Again"));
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
    fireEvent.click(button("Write My Site"));
    await act(async () => undefined);
    expect(heading().textContent).toBe("No answer came back");
    // The error text from the failure never reaches the page.
    expect(document.body.textContent).not.toContain("network down");
    fireEvent.click(button("Try Again"));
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

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

describe("the questionnaire screen", () => {
  /** Fill the whole questionnaire the way the other screen test does. */
  function fillAndFinish() {
    const type = (label: RegExp, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    const next = () => fireEvent.click(button(/^(Next|Review Answers)$/));
    type(/^Business name/, "Ash Plumbing");
    type(/^What does the business do/, "Plumbing for homes.");
    type(/^Contact email/, "hello@ashplumbing.example");
    next();
    type(/^Service 1 name/, "Boiler repair");
    next();
    type(/^Who are your customers/, "Homeowners");
    fireEvent.click(screen.getByLabelText(/Get in touch/));
    next();
    fireEvent.click(screen.getByLabelText(/Professional/));
    next();
    next();
    next();
    fireEvent.click(screen.getByLabelText(/^Modern/));
    next();
    fireEvent.click(button("Finish Questionnaire"));
  }
  const saved: GenerationOutcome = {
    ok: true,
    did: "save",
    site: { ...site(1), pages: [] },
    warnings: [],
    usage: { inputTokens: 0, outputTokens: 0, calls: 0 },
  };

  it("saves the finished answers at once, and writing the site is a second step on the saved site", async () => {
    router.push.mockReset();
    const generate = vi
      .fn()
      .mockResolvedValueOnce(saved)
      .mockResolvedValueOnce({ ok: false, code: "ai_not_set_up" });
    render(<QuestionnaireScreen generate={generate} autoSave />);
    fillAndFinish();
    // No button was pressed: the answers were sent to be saved, and only that.
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0]?.[0]).toMatchObject({
      kind: "save",
      answers: { business: { name: "Ash Plumbing" } },
    });
    await act(async () => undefined);
    expect(heading().textContent).toBe("Your answers are saved");
    fireEvent.click(button("Write My Site"));
    expect(generate.mock.calls[1]?.[0]).toEqual({
      kind: "write",
      siteId: SITE_ID,
      baseVersion: 1,
    });
    await act(async () => undefined);
    expect(heading().textContent).toBe("The AI is not set up yet");
    // The answers are saved, so they are edited where they are saved.
    fireEvent.click(button("Edit Answers"));
    expect(router.push).toHaveBeenCalledWith(`/sites/${SITE_ID}/answers`);
  });

  it("when saving fails, nothing is saved, and Edit Answers brings the form back with the values kept", async () => {
    const generate = vi
      .fn()
      .mockResolvedValue({ ok: false, code: "not_signed_in" });
    render(<QuestionnaireScreen generate={generate} autoSave />);
    fillAndFinish();
    await act(async () => undefined);
    expect(heading().textContent).toBe(FAILURE.not_signed_in.title);
    fireEvent.click(button("Edit Answers"));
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
    fireEvent.click(button("Write the Whole Site Again"));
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
    fireEvent.click(button("Write the Whole Site Again"));
    const group = screen.getByRole("group");
    expect(within(group).queryAllByRole("region")).toHaveLength(0);
    expect(within(group).getByText(UI.confirmAllBody)).toBeTruthy();
  });

  it("sends the same request as before once confirmed", async () => {
    const { run } = confirmation();
    fireEvent.click(button("Yes, Write It Again"));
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
    fireEvent.click(button("Write the Whole Site Again"));
    await expectNoA11yViolations(container);
  });

  it("has no violations: asking before writing the whole site again", async () => {
    const { container } = setup(done());
    fireEvent.click(button("Write the Whole Site Again"));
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

// P3.15: the answers are saved the moment the questionnaire is finished, with
// no AI; writing the text is a second, separate step on the saved site.
describe("saved when the questionnaire is finished (P3.15)", () => {
  const saved = (version = 1): GenerationOutcome => ({
    ok: true,
    did: "save",
    site: { ...site(version), pages: [] },
    warnings: [],
    usage: { inputTokens: 0, outputTokens: 0, calls: 0 },
  });
  function autoSetup(run = deferred()) {
    const onEditAnswers = vi.fn();
    const view = render(
      <GenerationFlow
        answers={bakery()}
        run={run.run}
        onEditAnswers={onEditAnswers}
        autoSave
      />,
    );
    return { ...view, ...run, onEditAnswers };
  }

  it("saves the answers at once, with no button pressed, and says so while it works", () => {
    const { run } = autoSetup();
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]?.[0]).toEqual({ kind: "save", answers: bakery() });
    expect(heading().textContent).toBe("Saving your answers…");
  });

  it("saves once, not twice, even when React runs the effect twice", () => {
    const run = deferred();
    render(
      <StrictMode>
        <GenerationFlow
          answers={bakery()}
          run={run.run}
          onEditAnswers={vi.fn()}
          autoSave
        />
      </StrictMode>,
    );
    expect(run.run).toHaveBeenCalledTimes(1);
  });

  it("says the answers are saved, and offers to write the site, to edit the answers and to open the editor", async () => {
    const { answer } = autoSetup();
    await answer(saved());
    expect(heading().textContent).toBe("Your answers are saved");
    expect(document.activeElement).toBe(heading());
    expect(screen.getByText(/come back to them later/i)).toBeTruthy();
    expect(button("Write My Site")).toBeTruthy();
    expect(button("Edit Answers")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Open the Editor" })
        .getAttribute("href"),
    ).toBe(`/sites/${SITE_ID}/editor`);
    // Not the "write again" panel: nothing is written yet, so nothing is replaced.
    expect(screen.queryByRole("button", { name: UI.rewriteAll })).toBeNull();
  });

  it("writes the site on the saved one, without a second site, and then says it is written", async () => {
    const { run, answer } = autoSetup();
    await answer(saved());
    fireEvent.click(button("Write My Site"));
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[1]?.[0]).toEqual({
      kind: "write",
      siteId: SITE_ID,
      baseVersion: 1,
    });
    expect(heading().textContent).toBe("Writing your site…");
    await answer(success("create", 2));
    expect(heading().textContent).toBe("Your site is written and saved");
    expect(screen.getByText(/Saved as version 2/)).toBeTruthy();
  });

  it("hands the saved site to Edit Answers, so the answers are edited where they are saved", async () => {
    const { answer, onEditAnswers } = autoSetup();
    await answer(saved());
    fireEvent.click(button("Edit Answers"));
    expect(onEditAnswers).toHaveBeenCalledTimes(1);
    expect(onEditAnswers.mock.calls[0]?.[0]).toMatchObject({ siteId: SITE_ID });
  });

  it("says the AI is not set up and that the answers are saved, and does not lose the site", async () => {
    const { run, answer } = autoSetup();
    await answer(saved());
    fireEvent.click(button("Write My Site"));
    await answer({ ok: false, code: "ai_not_set_up" });
    expect(heading().textContent).toBe("The AI is not set up yet");
    expect(screen.getByRole("alert").textContent).toContain(
      "Your answers are saved",
    );
    expect(
      screen
        .getByRole("link", { name: "Open the Editor" })
        .getAttribute("href"),
    ).toBe(`/sites/${SITE_ID}/editor`);
    expect(button("Edit Answers")).toBeTruthy();
    // Try Again asks for the same thing on the same site.
    fireEvent.click(button("Try Again"));
    expect(run.mock.calls[2]?.[0]).toEqual({
      kind: "write",
      siteId: SITE_ID,
      baseVersion: 1,
    });
  });

  it("when saving fails, nothing is saved: Try Again saves again, and the answers can be edited", async () => {
    const { run, answer, onEditAnswers } = autoSetup();
    await answer({ ok: false, code: "not_signed_in" });
    expect(heading().textContent).toBe(FAILURE.not_signed_in.title);
    expect(screen.queryByText(/Your answers are saved/)).toBeNull();
    fireEvent.click(button("Try Again"));
    expect(run.mock.calls[1]?.[0]).toEqual({ kind: "save", answers: bakery() });
    await answer({ ok: false, code: "not_signed_in" });
    fireEvent.click(button("Edit Answers"));
    expect(onEditAnswers).toHaveBeenCalledWith(undefined);
  });

  it("has no accessibility violations: saving, saved, and the AI not set up", async () => {
    const { container, answer } = autoSetup();
    await expectNoA11yViolations(container);
    await answer(saved());
    await expectNoA11yViolations(container);
    fireEvent.click(button("Write My Site"));
    await answer({ ok: false, code: "ai_not_set_up" });
    await expectNoA11yViolations(container);
  });
});

describe("the written site links to its editor", () => {
  it("offers Open the Editor once the site is written, and after a rewrite, so the result can be seen", () => {
    for (const did of ["create", "all", "section"] as const) {
      const { unmount } = setup(done({ did }));
      expect(
        screen
          .getByRole("link", { name: "Open the Editor" })
          .getAttribute("href"),
      ).toBe(`/sites/${SITE_ID}/editor`);
      unmount();
    }
    setup(done({ did: undefined }));
    expect(screen.getByRole("link", { name: "Open the Editor" })).toBeTruthy();
  });
});

// UI4.4b: the generation flow on the shadcn components.

const noOld = (container: HTMLElement) => expectNoModuleClasses(container);

describe("GenerationFlow: the shadcn components", () => {
  it("the ready panel has Buttons and no old class", async () => {
    const { container } = setup();
    expect(slot(button("Write My Site"))).toBe("button");
    expect(slot(button("Edit Answers"))).toBe("button");
    noOld(container);
    await expectNoA11yViolations(container);
  });

  it("the working panel keeps its live region, hides the bar, and shows the slow line as an Alert", () => {
    vi.useFakeTimers();
    const { container } = setup();
    fireEvent.click(button("Write My Site"));
    const status = screen.getByRole("status");
    expect(status.querySelector("[data-slot=alert]")).toBeNull();
    expect(container.querySelector("[aria-hidden=true]")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(LONG_WAIT_MS);
    });
    // The live region stays one element; the Alert inside it is not a second one.
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(slot(status.querySelector("[data-slot=alert]"))).toBe("alert");
    expect(status.textContent).toBe(UI.workingLong);
    noOld(container);
  });

  it("a failure is a destructive Alert (role alert) holding the heading and the buttons", async () => {
    const { answer, container } = setup();
    fireEvent.click(button("Write My Site"));
    await answer({ ok: false, code: "ai_not_set_up" });
    const alert = screen.getByRole("alert");
    expect(slot(alert)).toBe("alert");
    expect(alert.contains(heading())).toBe(true);
    expect(alert.contains(button("Try Again"))).toBe(true);
    expect(slot(button("Try Again"))).toBe("button");
    noOld(container);
    await expectNoA11yViolations(container);
  });

  it("a failure that keeps the site offers the editor as a Button link", async () => {
    const { container } = setup({
      phase: "error",
      code: "ai_not_set_up",
      request: { kind: "write", siteId: SITE_ID, baseVersion: 1 },
      site: site(1),
    });
    const link = screen.getByRole("link", { name: "Open the Editor" });
    expect(slot(link)).toBe("button");
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_ID}/editor`);
    noOld(container);
  });

  it("the saved panel has the editor as a Button link", async () => {
    const { container } = setup({
      phase: "done",
      did: "save",
      site: site(1),
      warnings: [],
    });
    const link = screen.getByRole("link", { name: "Open the Editor" });
    expect(slot(link)).toBe("button");
    noOld(container);
    await expectNoA11yViolations(container);
  });

  it("the done panel: warnings are an Alert note, each page is a Card, each section has an outline Button", async () => {
    const { container } = setup(
      done({ warnings: ["The contact page has no section."] }),
    );
    const note = screen.getByRole("note");
    expect(slot(note)).toBe("alert");
    expect(note.textContent).toContain(UI.warningsTitle);
    expect(slot(screen.getByRole("link", { name: "Open the Editor" }))).toBe(
      "button",
    );
    const cards = container.querySelectorAll("[data-slot=card]");
    expect(cards).toHaveLength(2); // Home and Contact; Gallery has no section
    for (const rewrite of screen.getAllByRole("button", {
      name: /^Write Again: /,
    })) {
      expect(slot(rewrite)).toBe("button");
    }
    noOld(container);
    await expectNoA11yViolations(container);
  });

  it("the question before writing everything again is a Card group; its buttons are Buttons", async () => {
    const { container } = setup(done());
    fireEvent.click(button("Write the Whole Site Again"));
    const group = screen.getByRole("group", {
      name: "Write the whole site again?",
    });
    expect(slot(group)).toBe("card");
    expect(slot(within(group).getByRole("button", { name: "Cancel" }))).toBe(
      "button",
    );
    noOld(container);
    await expectNoA11yViolations(container);
  });
});

describe("Update Footer Links (no AI)", () => {
  const withAnswers = (): SiteView => ({
    ...site(),
    rewrite: {
      textReplaced: [],
      pagesRemoved: [],
      pagesAdded: [],
      pictures: [],
      hidden: [],
      addedByHand: [],
      pageSeo: [],
      notKept: [],
    },
  });

  it("is offered with its own words, and sends a footer request from the version it is looking at", async () => {
    const { run, answer } = setup(done({ site: withAnswers() }));
    expect(screen.getByText(UI.footerTitle)).toBeTruthy();
    fireEvent.click(button("Update Footer Links"));
    expect(run).toHaveBeenCalledWith({
      kind: "footer",
      siteId: SITE_ID,
      baseVersion: 2,
    });
    expect(heading().textContent).toBe("Updating the footer links…");
    await answer(success("footer", 3));
    expect(heading().textContent).toBe("The footer links are up to date");
    expect(screen.getByText(/Saved as version 3\./)).toBeTruthy();
  });

  it("is not offered for a site with no answers to read them from", () => {
    setup(done());
    expect(
      screen.queryByRole("button", { name: "Update Footer Links" }),
    ).toBeNull();
  });

  it("has no axe problems", async () => {
    const { container } = setup(done({ site: withAnswers() }));
    await expectNoA11yViolations(container);
  });
});

describe("Update Customer Reviews (no AI, P3.25a)", () => {
  const withAnswers = (): SiteView => ({
    ...site(),
    rewrite: {
      textReplaced: [],
      pagesRemoved: [],
      pagesAdded: [],
      pictures: [],
      hidden: [],
      addedByHand: [],
      pageSeo: [],
      notKept: [],
    },
  });

  it("is offered with its own words, and sends a reviews request from the version it is looking at", async () => {
    const { run, answer } = setup(done({ site: withAnswers() }));
    expect(screen.getByText(UI.reviewsTitle)).toBeTruthy();
    expect(UI.reviewsHint).toMatch(/no AI/i);
    fireEvent.click(button("Update Customer Reviews"));
    expect(run).toHaveBeenCalledWith({
      kind: "reviews",
      siteId: SITE_ID,
      baseVersion: 2,
    });
    expect(heading().textContent).toBe("Updating the customer reviews…");
    await answer(success("reviews", 3));
    expect(heading().textContent).toBe("The customer reviews are up to date");
    expect(screen.getByText(/Saved as version 3\./)).toBeTruthy();
  });

  it("is not offered for a site with no answers to read them from", () => {
    setup(done());
    expect(
      screen.queryByRole("button", { name: "Update Customer Reviews" }),
    ).toBeNull();
  });

  it("has no axe problems", async () => {
    const { container } = setup(done({ site: withAnswers() }));
    await expectNoA11yViolations(container);
  });
});

describe("Update Photos (no AI, P3.25c)", () => {
  const withAnswers = (): SiteView => ({
    ...site(),
    rewrite: {
      textReplaced: [],
      pagesRemoved: [],
      pagesAdded: [],
      pictures: [],
      hidden: [],
      addedByHand: [],
      pageSeo: [],
      notKept: [],
    },
  });

  it("asks for the photos to be updated with a Title Case button, and says when it is done", async () => {
    const { run, answer } = setup(done({ site: withAnswers() }));
    expect(screen.getByText(UI.photosTitle)).toBeTruthy();
    expect(UI.photosHint).toMatch(/no AI/i);
    expect(UI.photosHint).toMatch(/stored|kept|never removed/i);
    expect(UI.photosButton).toBe("Update Photos");
    fireEvent.click(button("Update Photos"));
    expect(run).toHaveBeenCalledWith({
      kind: "photos",
      siteId: SITE_ID,
      baseVersion: 2,
    });
    expect(heading().textContent).toBe("Updating the photos…");
    await answer(success("photos", 3));
    expect(heading().textContent).toBe("The photos are up to date");
    expect(screen.getByText(/Saved as version 3\./)).toBeTruthy();
  });

  it("is not offered for a site with no answers to read them from", () => {
    setup(done());
    expect(screen.queryByRole("button", { name: "Update Photos" })).toBeNull();
  });

  it("has no axe problems", async () => {
    const { container } = setup(done({ site: withAnswers() }));
    await expectNoA11yViolations(container);
  });
});
