import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type {
  ReadAnswersOutcome,
  SaveAnswersOutcome,
} from "@/crm/edit-answers";
import {
  EditAnswersScreen,
  type AnswersHost,
} from "@/crm/edit-answers/EditAnswersScreen";
import { UI } from "@/crm/edit-answers/strings";
import { UI as GEN } from "@/crm/generation/strings";
import type { GenerationOutcome, SiteView } from "@/crm/generation/types";
import { expectNoA11yViolations } from "../helpers/axe";
import { expectNoModuleClasses } from "../helpers/shadcn";
import { bakery, edited, minimal } from "../ai/helpers";

// P4.11: the edit-answers screen. The host and the generation step are fakes:
// no server, no database and no AI here.

const SITE_ID = "6f1f4c0e-2b1d-4c53-9d1e-0a1b2c3d4e5f";
const site = (version: number): SiteView => ({
  siteId: SITE_ID,
  version,
  pages: [
    {
      id: "page_home",
      title: "Home",
      sections: [{ id: "sec_home_hero", type: "hero" }],
    },
  ],
});

function setup(
  options: {
    save?: AnswersHost["save"];
    read?: AnswersHost["read"];
    withHost?: boolean;
    answers?: ReturnType<typeof bakery> | null;
  } = {},
) {
  const save = vi.fn<AnswersHost["save"]>(
    options.save ??
      (async ({ answers }) => ({ ok: true, answers, site: site(3) })),
  );
  const read = vi.fn<AnswersHost["read"]>(
    options.read ?? (async () => ({ ok: true, version: 5, answers: bakery() })),
  );
  const generate = vi.fn(async (): Promise<GenerationOutcome> => ({
    ok: true,
    did: "all",
    site: site(4),
    warnings: [],
    usage: { inputTokens: 1, outputTokens: 1, calls: 1 },
  }));
  const view = render(
    <EditAnswersScreen
      siteId={SITE_ID}
      version={2}
      answers={options.answers === undefined ? bakery() : options.answers}
      {...(options.withHost === false ? {} : { host: { save, read } })}
      generate={generate}
    />,
  );
  return { save, read, generate, ...view };
}

const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));
/** Walk the eight steps to the review and press the submit button. */
async function submit() {
  for (let i = 0; i < 7; i++) {
    click(/^(Next|Review Answers)$/);
  }
  await act(async () => click(UI.submit));
}
const status = () => screen.getByRole("status").textContent;

describe("EditAnswersScreen", () => {
  it("opens the stored answers in the questionnaire form", () => {
    setup();
    expect(
      (screen.getByLabelText(/business name/i) as HTMLInputElement).value,
    ).toBe(bakery().business.name);
    expect(screen.getByText(UI.intro(2))).toBeTruthy();
  });

  it("opens saved proof and reviews, word for word, and saves an edited review (P3.25a)", async () => {
    const answers = edited(bakery(), (a) => {
      a.proof = {
        difference: "We mill our own flour.",
        reviews: [{ quote: "Great.\nTruly.", name: "Sam" }],
        reviewsAgreed: true,
      };
    });
    const { save } = setup({ answers });
    click(/Proof and Photos/);
    expect(
      (screen.getByLabelText(/^Review 1 quote/) as HTMLTextAreaElement).value,
    ).toBe("Great.\nTruly.");
    fireEvent.change(screen.getByLabelText(/^Review 1 quote/), {
      target: { value: "Great.\nTruly, truly." },
    });
    // From this step: Brand Style, then the review.
    click(/^Next$/);
    click(/^Review Answers$/);
    await act(async () => click(UI.submit));
    expect(save.mock.calls[0]?.[0].answers.proof).toEqual({
      difference: "We mill our own flour.",
      reviews: [{ quote: "Great.\nTruly, truly.", name: "Sam" }],
      reviewsAgreed: true,
    });
  });

  it("saved answers without the proof step open with it empty and save without it", async () => {
    const { save } = setup();
    click(/Proof and Photos/);
    expect(
      (
        screen.getByLabelText(
          /^What makes you different/,
        ) as HTMLTextAreaElement
      ).value,
    ).toBe("");
    expect(screen.queryByLabelText(/^Review 1 quote/)).toBeNull();
    click(/^Next$/);
    click(/^Review Answers$/);
    await act(async () => click(UI.submit));
    expect(save.mock.calls[0]?.[0].answers).not.toHaveProperty("proof");
  });

  it("tells a site with no answers so, with no form", async () => {
    const { container } = setup({ answers: null });
    expect(screen.getByRole("heading", { name: UI.none.title })).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: UI.submit })).toBeNull();
    await expectNoA11yViolations(container);
  });

  it("shows validation errors tied to the field, and does not save", () => {
    const { save } = setup({
      answers: edited(bakery(), () => undefined),
    });
    fireEvent.change(screen.getByLabelText(/business name/i), {
      target: { value: "" },
    });
    click(/^Next$/);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toMatch(/name/i);
    expect(alert.querySelector("a")?.getAttribute("href")).toMatch(/^#/);
    expect(save).not.toHaveBeenCalled();
  });

  it("saves with the base version, announces it, moves focus, then offers a rewrite without calling the AI", async () => {
    const { save, generate, container } = setup();
    fireEvent.change(screen.getByLabelText(/business name/i), {
      target: { value: "Renamed" },
    });
    await submit();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      siteId: SITE_ID,
      baseVersion: 2,
      answers: { business: { name: "Renamed" } },
    });
    expect(status()).toBe(UI.saved.status(3));
    const heading = screen.getByRole("heading", { name: UI.saved.title });
    expect(document.activeElement).toBe(heading);
    // Says plainly what is kept, before any rewrite runs (P4.12).
    expect(screen.getByText(UI.saved.notKept)).toBeTruthy();
    expect(screen.getByRole("button", { name: GEN.rewriteAll })).toBeTruthy();
    expect(generate).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it("opens saved answers with no email or phone, asks for one, then saves them (P3.23)", async () => {
    const { save, container } = setup({ answers: minimal() });
    // Opening them is no error: nothing is refused until the person goes on.
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      (screen.getByLabelText(/business name/i) as HTMLInputElement).value,
    ).toBe("Ash Plumbing");
    click(/^Review/);
    expect(screen.getByRole("alert").textContent).toContain(
      "Enter an email address or a phone number.",
    );
    await expectNoA11yViolations(container);
    fireEvent.change(screen.getByLabelText(/^Contact phone/), {
      target: { value: "+44 117 496 0123" },
    });
    await submit();
    expect(save.mock.calls[0]?.[0].answers).toEqual(
      edited(minimal(), (a) => {
        a.business.phone = "+44 117 496 0123";
      }),
    );
  });

  it("opens and saves answers with an old logo link, without the link (P3.22)", async () => {
    expect(bakery().brand.logoUrl).toBeTruthy();
    const { save } = setup();
    click(/Brand Style/);
    expect(screen.queryByLabelText(/logo web address/i)).toBeNull();
    click("Review Answers");
    await act(async () => click(UI.submit));
    const sent = save.mock.calls[0]?.[0].answers;
    expect(sent).toEqual(
      edited(bakery(), (a) => {
        delete a.brand.logoUrl;
      }),
    );
    expect(sent?.brand).not.toHaveProperty("logoUrl");
  });

  it("asks before writing the whole site again, and says what is replaced", async () => {
    const { generate } = setup();
    await submit();
    click(GEN.rewriteAll);
    expect(screen.getByText(GEN.confirmAllBody)).toBeTruthy();
    expect(GEN.confirmAllBody).toMatch(/kept/);
    expect(GEN.confirmAllBody).not.toMatch(/not carried over/);
    expect(UI.saved.notKept).not.toMatch(/not carried over|does not keep/);
    expect(generate).not.toHaveBeenCalled();
    await act(async () => click(GEN.confirmAll));
    expect(generate).toHaveBeenCalledWith({
      kind: "all",
      siteId: SITE_ID,
      baseVersion: 3,
    });
  });

  it("writes one section again from the new answers", async () => {
    const { generate } = setup();
    await submit();
    await act(async () => click(/Write Again/));
    expect(generate).toHaveBeenCalledWith({
      kind: "section",
      siteId: SITE_ID,
      baseVersion: 3,
      sectionId: "sec_home_hero",
    });
  });

  it("says a stale save was refused, keeps what was typed, and loads the newest only when asked", async () => {
    const { read, container } = setup({
      save: async (): Promise<SaveAnswersOutcome> => ({
        ok: false,
        reason: "conflict",
        currentVersion: 5,
      }),
    });
    fireEvent.change(screen.getByLabelText(/business name/i), {
      target: { value: "Typed" },
    });
    await submit();
    expect(status()).toBe(UI.conflict.status);
    const heading = screen.getByRole("heading", { name: UI.conflict.title });
    expect(document.activeElement).toBe(heading);
    expect(screen.getByText(UI.conflict.body(5))).toBeTruthy();
    expect(read).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
    await act(async () => click(UI.conflict.load));
    expect(read).toHaveBeenCalledWith({ siteId: SITE_ID });
    expect(screen.queryByTestId("answers-notice")).toBeNull();
    expect(
      (screen.getByLabelText(/business name/i) as HTMLInputElement).value,
    ).toBe(bakery().business.name);
  });

  it("says in words when the newest answers cannot be loaded", async () => {
    setup({
      save: async () => ({ ok: false, reason: "conflict", currentVersion: 5 }),
      read: async (): Promise<ReadAnswersOutcome> => ({
        ok: false,
        reason: "failed",
      }),
    });
    await submit();
    await act(async () => click(UI.conflict.load));
    expect(screen.getAllByText(UI.conflict.loadFailed)).toHaveLength(2);
  });

  it.each([
    "failed",
    "invalid",
    "not-found",
    "no-answers",
    "signed-out",
  ] as const)("says %s in words and keeps the form", async (reason) => {
    setup({ save: async () => ({ ok: false, reason }) });
    await submit();
    expect(
      screen.getByRole("heading", { name: UI.failed[reason].title }),
    ).toBeTruthy();
    expect(status()).toBe(UI.failed.status);
    expect(screen.getByRole("button", { name: UI.submit })).toBeTruthy();
  });

  it("treats a host that throws as a failed save", async () => {
    setup({
      save: async () => {
        throw new Error("network");
      },
    });
    await submit();
    expect(
      screen.getByRole("heading", { name: UI.failed.failed.title }),
    ).toBeTruthy();
  });

  it("announces saving and ignores a second press while it runs", async () => {
    let finish: (o: SaveAnswersOutcome) => void = () => undefined;
    const { save } = setup({
      save: () => new Promise((resolve) => (finish = resolve)),
    });
    for (let i = 0; i < 7; i++) click(/^(Next|Review Answers)$/);
    await act(async () => click(UI.submit));
    expect(status()).toBe(UI.saving);
    await act(async () => click(UI.submit));
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () =>
      finish({ ok: true, answers: bakery(), site: site(3) }),
    );
    expect(status()).toBe(UI.saved.status(3));
  });

  it("says saving is unavailable on the fixed example, without failing", async () => {
    const { container } = setup({ withHost: false });
    await submit();
    expect(
      screen.getByRole("heading", { name: UI.unavailableTitle }),
    ).toBeTruthy();
    expect(status()).toBe(UI.unavailable);
    await expectNoA11yViolations(container);
  });

  it("works with the keyboard only: the form is a real form and Enter submits a step", () => {
    setup();
    const form = screen.getByRole("form");
    expect(form.tagName).toBe("FORM");
    fireEvent.submit(form);
    expect(screen.getByText("Step 2 of 8")).toBeTruthy();
  });
});

describe("EditAnswersScreen on the shadcn components", () => {
  const slotOf = (node: Element | null) => node?.getAttribute("data-slot");
  const noOldClasses = (container: HTMLElement) =>
    expectNoModuleClasses(container);

  it("shows a refusal as a destructive Alert that takes focus on its heading", async () => {
    const { container } = setup({
      save: async (): Promise<SaveAnswersOutcome> => ({
        ok: false,
        reason: "conflict",
        currentVersion: 5,
      }),
    });
    await submit();
    const notice = screen.getByTestId("answers-notice");
    expect(slotOf(notice)).toBe("alert");
    expect(notice.className).toContain("text-destructive");
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: UI.conflict.title }),
    );
    expect(slotOf(screen.getByRole("button", { name: UI.conflict.load }))).toBe(
      "button",
    );
    noOldClasses(container);
  });

  it("keeps the one live line, hidden from sight, and tells it in words", async () => {
    const { container } = setup();
    await submit();
    const live = screen.getByRole("status");
    expect(live.className).toContain("sr-only");
    expect(live.textContent).toBe(UI.saved.status(3));
    noOldClasses(container);
  });

  it("draws the saved panel and the none panel with tokens", async () => {
    const saved = setup();
    await submit();
    const section = screen.getByRole("region", { name: UI.saved.title });
    expect(section.className).toContain("flex");
    expect(
      slotOf(screen.getByRole("button", { name: UI.saved.editAgain })),
    ).toBe("button");
    // The note is advice, not an alert.
    expect(
      screen.getByText(UI.saved.notKept).closest("[role=note]"),
    ).toBeTruthy();
    noOldClasses(saved.container);
    saved.unmount();
    const none = setup({ answers: null });
    expect(
      screen.getByRole("heading", { name: UI.none.title }).className,
    ).toContain("font-heading");
    noOldClasses(none.container);
  });
});

describe("EditAnswersScreen: the booking and shop links (P3.24)", () => {
  it("adds a link, saves it, and removes it again", async () => {
    const { save } = setup({
      answers: edited(bakery(), (a) => {
        a.audience.goals = ["book"];
      }),
    });
    click(/Audience/);
    const field = screen.getByLabelText(/^Booking link/) as HTMLInputElement;
    expect(field.value).toBe("");
    fireEvent.change(field, {
      target: { value: "https://book.example/visit" },
    });
    click(/^Review/);
    await act(async () => click(UI.submit));
    expect(save.mock.calls[0]?.[0].answers.audience).toMatchObject({
      goals: ["book"],
      bookingLink: "https://book.example/visit",
    });
  });

  it("opens a saved link, and saves it empty as no link at all", async () => {
    const { save, container } = setup({
      answers: edited(bakery(), (a) => {
        a.audience.goals = ["buy"];
        a.audience.shopLink = "https://shop.example/";
      }),
    });
    click(/Audience/);
    const field = screen.getByLabelText(/^Shop link/) as HTMLInputElement;
    expect(field.value).toBe("https://shop.example/");
    await expectNoA11yViolations(container);
    fireEvent.change(field, { target: { value: "" } });
    click(/^Review/);
    await act(async () => click(UI.submit));
    expect(save.mock.calls[0]?.[0].answers.audience).not.toHaveProperty(
      "shopLink",
    );
  });

  it("opens answers saved before the links, and saves them unchanged", async () => {
    const { save } = setup();
    expect(screen.queryByLabelText(/^Booking link/)).toBeNull();
    click(/^Review/);
    await act(async () => click(UI.submit));
    expect(save.mock.calls[0]?.[0].answers).toEqual(
      edited(bakery(), (a) => {
        delete a.brand.logoUrl;
      }),
    );
  });
});
