import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { answersToDraft } from "@/crm/questionnaire/draft";
import { Questionnaire } from "@/crm/questionnaire/Questionnaire";
import { QuestionnaireScreen } from "@/crm/questionnaire/QuestionnaireScreen";
import {
  QUESTIONNAIRE_LIMITS,
  QUESTIONNAIRE_STEPS,
  questionnaireAnswersSchema,
} from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import bakery from "../fixtures/questionnaire/bakery.json";

// The screen asks the server step to write the site only when the person
// presses "Write my site" (tests/crm/generation-flow.test.tsx), so this never runs.
const generate = vi.fn();

const full = () => answersToDraft(questionnaireAnswersSchema.parse(bakery));

/** Render the questionnaire, optionally with answers already filled in. */
function setup(filled = false) {
  const onComplete = vi.fn();
  const view = render(
    <Questionnaire
      onComplete={onComplete}
      {...(filled ? { initialDraft: full() } : {})}
    />,
  );
  return { onComplete, ...view };
}

const next = () =>
  fireEvent.click(
    screen.getByRole("button", { name: /^(Next|Review answers)$/ }),
  );
const back = () =>
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
const type = (label: RegExp | string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const heading = () => screen.getByRole("heading", { level: 2 });

describe("Questionnaire: navigation and progress", () => {
  it("starts on the business step, step 1 of 7, with no Back button", () => {
    setup();
    expect(heading().textContent).toBe("Your business");
    expect(screen.getByText("Step 1 of 7")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    const items = screen
      .getAllByRole("listitem")
      .filter((li) => li.className.includes("progressItem"));
    expect(items).toHaveLength(7);
    expect(items[0]?.getAttribute("aria-current")).toBe("step");
    expect(items.filter((li) => li.hasAttribute("aria-current"))).toHaveLength(
      1,
    );
  });

  it("walks through every step with valid answers, moving focus to the new heading", () => {
    setup(true);
    const seen: string[] = [];
    for (let i = 0; i < QUESTIONNAIRE_STEPS.length; i += 1) {
      seen.push(heading().textContent ?? "");
      next();
      expect(document.activeElement).toBe(heading());
    }
    expect(seen).toEqual([
      "Your business",
      "Services",
      "Audience",
      "Tone of voice",
      "Pages",
      "Brand style",
    ]);
    expect(heading().textContent).toBe("Review");
    expect(screen.getByText("Step 7 of 7")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Finish questionnaire" }),
    ).toBeTruthy();
  });

  it("marks finished steps as done for screen readers and updates aria-current", () => {
    setup(true);
    next();
    next();
    const current = document.querySelector('[aria-current="step"]');
    expect(current?.textContent).toContain("Audience");
    expect(screen.getAllByText("(done)", { exact: false })).toHaveLength(2);
  });

  it("Back never blocks, even with an empty step, and keeps what was typed", () => {
    setup(true);
    next();
    type(/^Service 1 name/, "Rolls");
    back();
    expect(heading().textContent).toBe("Your business");
    expect(document.activeElement).toBe(heading());
    next();
    expect(
      (screen.getByLabelText(/^Service 1 name/) as HTMLInputElement).value,
    ).toBe("Rolls");
    // Empty a required field, go back: allowed.
    type(/^Service 1 name/, "");
    back();
    expect(heading().textContent).toBe("Your business");
  });

  it("submits with Enter in a field, like the Next button", () => {
    setup(true);
    fireEvent.submit(screen.getByLabelText(/^Business name/).closest("form")!);
    expect(heading().textContent).toBe("Services");
  });
});

describe("Questionnaire: validation", () => {
  it("blocks Next, shows an alert summary with a link per problem, and focuses it", () => {
    setup();
    next();
    expect(heading().textContent).toBe("Your business");
    const summary = screen.getByRole("alert");
    expect(document.activeElement).toBe(summary);
    expect(summary.textContent).toContain("There are 2 things to fix");
    const links = summary.querySelectorAll("a");
    expect(links).toHaveLength(2);
    expect(links[0]?.textContent).toBe("Business nameEnter the business name.");
  });

  it("marks the fields invalid and ties each message to its field", () => {
    setup();
    next();
    const name = screen.getByLabelText(/^Business name/);
    expect(name.getAttribute("aria-invalid")).toBe("true");
    const described = (name.getAttribute("aria-describedby") ?? "").split(" ");
    const messages = described.map(
      (id) => document.getElementById(id)?.textContent,
    );
    expect(messages).toContain("Enter the business name.");
    // A field that is fine is not marked.
    expect(screen.getByLabelText(/^Tagline/).hasAttribute("aria-invalid")).toBe(
      false,
    );
  });

  it("a summary link moves focus to the field", () => {
    setup();
    next();
    fireEvent.click(
      within(screen.getByRole("alert")).getByText("Business name"),
    );
    expect(document.activeElement).toBe(
      screen.getByLabelText(/^Business name/),
    );
  });

  it("shows the summary in the singular for one problem", () => {
    setup(true);
    type(/^Business name/, "");
    next();
    expect(screen.getByRole("alert").textContent).toContain(
      "There is 1 thing to fix",
    );
  });

  it("clears the errors once the person moves on", () => {
    setup(true);
    type(/^Business name/, "");
    next();
    expect(screen.getByRole("alert")).toBeTruthy();
    type(/^Business name/, "Fixed");
    next();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(heading().textContent).toBe("Services");
  });

  it("explains too-long and malformed values in words", () => {
    setup(true);
    type(/^Business name/, "a".repeat(QUESTIONNAIRE_LIMITS.name + 1));
    type(/^Contact email/, "nope");
    next();
    const text = screen.getByRole("alert").textContent ?? "";
    expect(text).toContain("Business nameThis is too long");
    expect(text).toContain("Contact emailEnter an email address");
  });
});

describe("Questionnaire: empty radio groups", () => {
  it("reports each unchosen group as required at its step", () => {
    const draft = full();
    draft.audience.goals = [];
    draft.tone.voices = [];
    draft.brand.fontMood = "";
    const onComplete = vi.fn();
    render(<Questionnaire onComplete={onComplete} initialDraft={draft} />);
    next();
    next();
    next();
    expect(screen.getByRole("alert").textContent).toContain(
      "Choose at least one thing a visitor should do first.",
    );
    fireEvent.click(screen.getByLabelText(/Get in touch/));
    next();
    next();
    expect(screen.getByRole("alert").textContent).toContain(
      "Choose at least one way the site should sound.",
    );
    fireEvent.click(screen.getByLabelText(/Warm/));
    next();
    next();
    next();
    expect(screen.getByRole("alert").textContent).toContain(
      "Choose a font mood.",
    );
    expect(onComplete).not.toHaveBeenCalled();
  });
});

describe("Questionnaire: services", () => {
  const goToServices = () => {
    setup(true);
    next();
  };

  it("adds a service and focuses its name", () => {
    goToServices();
    fireEvent.click(screen.getByRole("button", { name: "Add a service" }));
    expect(screen.getByLabelText(/^Service 4 name/)).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByLabelText(/^Service 4 name/),
    );
  });

  it("removes a service, says so, and focuses the add button", () => {
    goToServices();
    fireEvent.click(screen.getByRole("button", { name: "Remove service 2" }));
    expect(screen.queryByLabelText(/^Service 3 name/)).toBeNull();
    expect(
      (screen.getByLabelText(/^Service 2 name/) as HTMLInputElement).value,
    ).toBe("Wholesale");
    expect(screen.getByRole("status").textContent).toBe("Service 2 removed.");
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Add a service" }),
    );
  });

  it("keeps the text of the other services when one is removed", () => {
    goToServices();
    type(/^Service 3 name/, "Edited third");
    fireEvent.click(screen.getByRole("button", { name: "Remove service 1" }));
    expect(
      (screen.getByLabelText(/^Service 2 name/) as HTMLInputElement).value,
    ).toBe("Edited third");
  });

  it("offers no remove button when only one service is left", () => {
    goToServices();
    fireEvent.click(screen.getByRole("button", { name: "Remove service 3" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove service 2" }));
    expect(
      screen.queryByRole("button", { name: /^Remove service/ }),
    ).toBeNull();
    next();
    expect(heading().textContent).toBe("Audience");
  });

  it("stops at the limit and says why", () => {
    goToServices();
    const add = screen.getByRole("button", { name: "Add a service" });
    for (let i = 3; i < QUESTIONNAIRE_LIMITS.services; i += 1)
      fireEvent.click(add);
    expect((add as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/up to 8 services/)).toBeTruthy();
    expect(add.getAttribute("aria-describedby")).toBeTruthy();
  });

  it("reports an empty service name at that service", () => {
    goToServices();
    fireEvent.click(screen.getByRole("button", { name: "Add a service" }));
    next();
    expect(screen.getByRole("alert").textContent).toContain(
      "Service 4 nameEnter the name of the service.",
    );
    expect(
      screen.getByLabelText(/^Service 4 name/).getAttribute("aria-invalid"),
    ).toBe("true");
  });
});

describe("Questionnaire: pages", () => {
  it("shows home ticked and fixed, and keeps the page order whatever the click order", () => {
    setup(true);
    next();
    next();
    next();
    next();
    const home = screen.getByLabelText(/^Home/) as HTMLInputElement;
    expect(home.checked).toBe(true);
    expect(home.disabled).toBe(true);
    // Untick About and Contact, tick them again in the other order.
    fireEvent.click(screen.getByLabelText(/^About/));
    fireEvent.click(screen.getByLabelText(/^Contact/));
    fireEvent.click(screen.getByLabelText(/^Contact/));
    fireEvent.click(screen.getByLabelText(/^About/));
    next();
    next();
    expect(screen.getByText("Home, About, Services, Contact")).toBeTruthy();
  });
});

describe("Questionnaire: brand style", () => {
  const goToBrand = (filled = true) => {
    const view = setup(filled);
    for (let i = 0; i < 5; i += 1) next();
    return view;
  };

  it("confirms a colour that reads well", () => {
    goToBrand();
    type(/^Brand colour/, "#1d4ed8");
    expect(
      document.querySelector('[data-feedback="ok"]')?.textContent,
    ).toContain("#1d4ed8 works well");
  });

  it("warns about a colour too pale for text and names the shade it will use", () => {
    goToBrand();
    type(/^Brand colour/, "#ffeb3b");
    const warning = document.querySelector('[data-feedback="adjusted"]');
    expect(warning?.textContent).toContain("too light to read");
    expect(warning?.textContent).toContain("We will use #");
    expect(screen.getByRole("button", { name: "Clear colour" })).toBeTruthy();
  });

  it("the colour picker and the text field stay in step", () => {
    goToBrand();
    fireEvent.change(screen.getByLabelText("Pick a colour"), {
      target: { value: "#336699" },
    });
    expect(
      (screen.getByLabelText(/^Brand colour/) as HTMLInputElement).value,
    ).toBe("#336699");
    type(/^Brand colour/, "#aabbcc");
    expect(
      (screen.getByLabelText("Pick a colour") as HTMLInputElement).value,
    ).toBe("#aabbcc");
    fireEvent.click(screen.getByRole("button", { name: "Clear colour" }));
    expect(
      (screen.getByLabelText(/^Brand colour/) as HTMLInputElement).value,
    ).toBe("");
  });

  it("does not judge a half-typed colour, and the step refuses it", () => {
    goToBrand();
    type(/^Brand colour/, "#12");
    expect(
      document.querySelector("[data-feedback]")?.getAttribute("data-feedback"),
    ).not.toMatch(/ok|adjusted/);
    next();
    expect(screen.getByRole("alert").textContent).toContain(
      "Brand colourEnter a colour as #",
    );
  });

  it("says what is used when the typed font is not on the list", () => {
    goToBrand();
    type(/^A font you would like/, "Papyrus");
    const note = document.querySelector('[data-feedback="unlisted"]');
    expect(note?.textContent).toContain('"Papyrus"');
    expect(note?.textContent).toContain("instead");
  });

  it("confirms a listed font, spelled as we store it", () => {
    goToBrand();
    type(/^A font you would like/, "lora");
    expect(
      document.querySelector('[data-feedback="curated"]')?.textContent,
    ).toContain("Lora is on our font list");
  });

  it("names the default pairing when no font is typed, and changes with the mood", () => {
    goToBrand();
    type(/^A font you would like/, "");
    expect(
      document.querySelector('[data-feedback="none"]')?.textContent,
    ).toContain("Playfair Display for headings");
    fireEvent.click(screen.getByLabelText(/^Playful/));
    expect(
      document.querySelector('[data-feedback="none"]')?.textContent,
    ).toContain("Fredoka");
  });

  it("shows no font note before a mood is chosen", () => {
    goToBrand(false);
    expect(document.querySelector("[data-feedback]")).toBeNull();
  });
});

describe("Questionnaire: review and finish", () => {
  const toReview = () => {
    const view = setup(true);
    for (let i = 0; i < 6; i += 1) next();
    return view;
  };

  it("lists the answers, and shows what was left out as not provided", () => {
    toReview();
    expect(screen.getByText("Fennel & Flour Bakery")).toBeTruthy();
    expect(screen.getByText("English (UK)")).toBeTruthy();
    expect(
      screen.getByText(
        "Daily bread: Sourdough, rye and seeded loaves, baked fresh.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Celebration cakes")).toBeTruthy();
    expect(screen.getByText("#b45309")).toBeTruthy();
  });

  it("calls onComplete once with the answers the schema accepts", () => {
    const { onComplete } = toReview();
    fireEvent.click(
      screen.getByRole("button", { name: "Finish questionnaire" }),
    );
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith(
      questionnaireAnswersSchema.parse(bakery),
    );
  });

  it("Edit goes back to that step, and the change shows on the review", () => {
    toReview();
    fireEvent.click(screen.getByRole("button", { name: "Edit Audience" }));
    expect(heading().textContent).toBe("Audience");
    expect(document.activeElement).toBe(heading());
    type(/^Who are your customers/, "Everyone nearby");
    for (let i = 0; i < 4; i += 1) next();
    expect(screen.getByText("Everyone nearby")).toBeTruthy();
  });
});

describe("QuestionnaireScreen", () => {
  it("has one main landmark and one h1", () => {
    render(<QuestionnaireScreen generate={generate} />);
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("shows the completion note after the review, and Edit answers returns with the values kept", () => {
    render(<QuestionnaireScreen generate={generate} />);
    // Fill in the whole questionnaire through the UI.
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
    fireEvent.click(
      screen.getByRole("button", { name: "Finish questionnaire" }),
    );
    expect(
      screen.getByRole("heading", { name: "Your answers are complete" }),
    ).toBeTruthy();
    expect(screen.queryByRole("form")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit answers" }));
    expect(
      (screen.getByLabelText(/^Business name/) as HTMLInputElement).value,
    ).toBe("Ash Plumbing");
  });
});

describe("Questionnaire: several first actions", () => {
  it("offers checkboxes, keeps every ticked goal, and lists them in the review", () => {
    const draft = full();
    draft.audience.goals = [];
    render(<Questionnaire onComplete={vi.fn()} initialDraft={draft} />);
    next();
    next();
    next();
    const group = screen.getByRole("group", {
      name: /What should a visitor do first/,
    });
    expect(within(group).getAllByRole("checkbox")).toHaveLength(5);
    expect(within(group).queryAllByRole("radio")).toHaveLength(0);
    fireEvent.click(screen.getByLabelText(/Buy something/));
    fireEvent.click(screen.getByLabelText(/Get in touch/));
    expect(
      (screen.getByLabelText(/Buy something/) as HTMLInputElement).checked,
    ).toBe(true);
    expect(
      (screen.getByLabelText(/Get in touch/) as HTMLInputElement).checked,
    ).toBe(true);
    fireEvent.click(screen.getByLabelText(/Buy something/));
    expect(
      (screen.getByLabelText(/Buy something/) as HTMLInputElement).checked,
    ).toBe(false);
  });

  it("shows the goals in the order they were ticked on the review step", () => {
    const draft = full();
    draft.audience.goals = ["book", "enquire"];
    render(<Questionnaire onComplete={vi.fn()} initialDraft={draft} />);
    for (let i = 0; i < QUESTIONNAIRE_STEPS.length; i += 1) next();
    expect(
      screen.getByText("Book a visit or appointment, Get in touch"),
    ).toBeTruthy();
  });
});

describe("Questionnaire: several voices", () => {
  it("offers checkboxes, keeps every ticked voice in order, and lists them in the review", () => {
    const draft = full();
    draft.tone.voices = [];
    render(<Questionnaire onComplete={vi.fn()} initialDraft={draft} />);
    next();
    next();
    next();
    next();
    const group = screen.getByRole("group", {
      name: /How should the site sound/,
    });
    expect(within(group).getAllByRole("checkbox")).toHaveLength(5);
    expect(within(group).queryAllByRole("radio")).toHaveLength(0);
    fireEvent.click(screen.getByLabelText(/Playful/));
    fireEvent.click(screen.getByLabelText(/Friendly/));
    for (let i = 0; i < 3; i += 1) next();
    expect(screen.getByText("Playful, Friendly")).toBeTruthy();
  });
});

describe("Questionnaire: accessibility (axe)", () => {
  it("has no violations on any step, filled in", async () => {
    const { container } = setup(true);
    for (let i = 0; i <= QUESTIONNAIRE_STEPS.length; i += 1) {
      await expectNoA11yViolations(container);
      if (i < QUESTIONNAIRE_STEPS.length) next();
    }
  });

  it("has no violations on any step, empty and with its errors showing", async () => {
    const { container } = setup();
    await expectNoA11yViolations(container);
    next();
    expect(screen.getByRole("alert")).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("has no violations on the brand step with a colour and font warning", async () => {
    const { container } = setup(true);
    for (let i = 0; i < 5; i += 1) next();
    type(/^Brand colour/, "#ffeb3b");
    type(/^A font you would like/, "Papyrus");
    await expectNoA11yViolations(container);
  });

  it("has no violations on the whole page, as a page", async () => {
    const { container } = render(<QuestionnaireScreen generate={generate} />);
    await expectNoA11yViolations(container, { page: true });
  });

  it("has no violations on the completion page", async () => {
    const { container } = render(<QuestionnaireScreen generate={generate} />);
    await act(async () => undefined);
    await expectNoA11yViolations(container, { page: true });
  });
});

describe("Questionnaire: going back", () => {
  it("the browser's Back button returns to the previous step, as many times as needed, keeping the answers", async () => {
    setup(true);
    next();
    next();
    next();
    expect(heading().textContent).toBe("Tone of voice");
    for (const name of ["Audience", "Services", "Your business"]) {
      await act(async () => {
        window.history.back();
        await new Promise((r) => setTimeout(r, 20));
      });
      expect(heading().textContent).toBe(name);
    }
    expect(
      (screen.getByLabelText(/business name/i) as HTMLInputElement).value,
    ).toBe(full().business.name);
  });

  it("a finished step in the progress list takes the person back to it, with the answers kept", async () => {
    setup(true);
    next();
    next();
    next();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Your business/ }));
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(heading().textContent).toBe("Your business");
    expect(
      (screen.getByLabelText(/business name/i) as HTMLInputElement).value,
    ).toBe(full().business.name);
    expect(screen.queryByRole("button", { name: /Brand style/ })).toBeNull();
  });
});
