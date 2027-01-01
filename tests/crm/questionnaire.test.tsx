import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { answersToDraft } from "@/crm/questionnaire/draft";
import { Questionnaire } from "@/crm/questionnaire/Questionnaire";
import type { LogoHost } from "@/crm/questionnaire/logo";
import { ClientQuestionnaire } from "@/crm/questionnaire/ClientQuestionnaire";
import { QuestionnaireScreen } from "@/crm/questionnaire/QuestionnaireScreen";
import * as questionnaireStrings from "@/crm/questionnaire/strings";
import {
  QUESTIONNAIRE_LIMITS,
  QUESTIONNAIRE_STEPS,
  questionnaireAnswersSchema,
} from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import {
  choose as chooseOption,
  expectNoModuleClasses,
  isChecked,
} from "../helpers/shadcn";
import bakery from "../fixtures/questionnaire/bakery.json";

// The screen asks the server step to save the answers when the questionnaire is
// finished and to write the site only when the person presses "Write My Site"
// (tests/crm/generation-flow.test.tsx). Here it never answers.
const generate = vi.fn(() => new Promise<never>(() => undefined));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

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
    screen.getByRole("button", { name: /^(Next|Review Answers)$/ }),
  );
const back = () =>
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
const type = (label: RegExp | string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const heading = () => screen.getByRole("heading", { level: 2 });

describe("Questionnaire: navigation and progress", () => {
  it("starts on the business step, step 1 of 8, with no Back button", () => {
    setup();
    expect(heading().textContent).toBe("Your Business");
    expect(screen.getByText("Step 1 of 8")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    const items = screen
      .getAllByRole("listitem")
      .filter((li) => li.dataset.slot === "progress-item");
    expect(items).toHaveLength(8);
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
      "Your Business",
      "Services",
      "Audience",
      "Tone of Voice",
      "Pages",
      "Proof and Photos",
      "Brand Style",
    ]);
    expect(heading().textContent).toBe("Review");
    expect(screen.getByText("Step 8 of 8")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Finish Questionnaire" }),
    ).toBeTruthy();
  });

  it("marks finished steps as done for screen readers and updates aria-current", () => {
    setup(true);
    next();
    next();
    const current = document.querySelector('[aria-current="step"]');
    expect(current?.textContent).toContain("Audience");
    // Saved answers: every step but the current one is done.
    expect(screen.getAllByText("(done)", { exact: false })).toHaveLength(7);
  });

  it("Back never blocks, even with an empty step, and keeps what was typed", () => {
    setup(true);
    next();
    type(/^Service 1 name/, "Rolls");
    back();
    expect(heading().textContent).toBe("Your Business");
    expect(document.activeElement).toBe(heading());
    next();
    expect(
      (screen.getByLabelText(/^Service 1 name/) as HTMLInputElement).value,
    ).toBe("Rolls");
    // Empty a required field, go back: allowed.
    type(/^Service 1 name/, "");
    back();
    expect(heading().textContent).toBe("Your Business");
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
    expect(heading().textContent).toBe("Your Business");
    const summary = screen.getByRole("alert");
    expect(document.activeElement).toBe(summary);
    expect(summary.textContent).toContain("There are 3 things to fix");
    const links = summary.querySelectorAll("a");
    expect(links).toHaveLength(3);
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

// P3.23: an email or a phone number is needed; one is enough.
describe("Questionnaire: a way to get in touch", () => {
  const NEEDED = "Enter an email address or a phone number. One is enough.";
  const field = (label: RegExp) => screen.getByLabelText(label);
  /** The form of saved answers, with neither an email nor a phone number. */
  function withoutContact(): ReturnType<typeof setup> {
    const view = setup(true);
    type(/^Contact email/, "");
    type(/^Contact phone/, "");
    return view;
  }

  it("says so before anything is pressed, in the group the two fields share", () => {
    setup();
    expect(screen.queryByRole("alert")).toBeNull();
    const group = screen.getByRole("group", {
      name: "How can customers contact you?",
    });
    expect(within(group).getByLabelText(/^Contact email/)).toBeTruthy();
    expect(within(group).getByLabelText(/^Contact phone/)).toBeTruthy();
    expect(within(group).queryByLabelText(/based/)).toBeNull();
    const hint = document.getElementById(
      group.getAttribute("aria-describedby") ?? "",
    );
    expect(hint?.textContent).toMatch(/One is enough/);
    // Neither is called optional: one of the two is needed.
    expect(group.textContent).not.toContain("(optional)");
  });

  it("refuses a location alone: the message is on the email field and its link goes there", () => {
    withoutContact();
    expect((field(/^Where are you based/) as HTMLInputElement).value).toBe(
      "Bristol",
    );
    next();
    expect(heading().textContent).toBe("Your Business");
    const summary = screen.getByRole("alert");
    expect(summary.textContent).toContain("There is 1 thing to fix");
    const email = field(/^Contact email/);
    expect(email.getAttribute("aria-invalid")).toBe("true");
    const described = (email.getAttribute("aria-describedby") ?? "").split(" ");
    expect(
      described.map((id) => document.getElementById(id)?.textContent),
    ).toContain(NEEDED);
    fireEvent.click(within(summary).getByText(NEEDED));
    expect(document.activeElement).toBe(email);
  });

  it.each([
    [/^Contact email/, "hello@ashplumbing.example"],
    [/^Contact phone/, "+44 117 496 0123"],
  ])("goes on with %s alone", (label, value) => {
    withoutContact();
    next();
    type(label, value);
    next();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(heading().textContent).toBe("Services");
  });

  it("a jump from the progress list stops on it too", () => {
    withoutContact();
    fireEvent.click(screen.getByRole("button", { name: /^Review/ }));
    expect(heading().textContent).toBe("Your Business");
    expect(screen.getByRole("alert").textContent).toContain(NEEDED);
  });

  it("the refused step has no axe violations", async () => {
    const { container } = withoutContact();
    next();
    expect(screen.getByRole("alert").textContent).toContain(NEEDED);
    await expectNoA11yViolations(container);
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
    fireEvent.click(screen.getByRole("button", { name: "Add a Service" }));
    expect(screen.getByLabelText(/^Service 4 name/)).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByLabelText(/^Service 4 name/),
    );
  });

  it("removes a service, says so, and focuses the add button", () => {
    goToServices();
    fireEvent.click(screen.getByRole("button", { name: "Remove Service 2" }));
    expect(screen.queryByLabelText(/^Service 3 name/)).toBeNull();
    expect(
      (screen.getByLabelText(/^Service 2 name/) as HTMLInputElement).value,
    ).toBe("Wholesale");
    expect(screen.getByRole("status").textContent).toBe("Service 2 removed.");
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Add a Service" }),
    );
  });

  const field = (label: RegExp) =>
    screen.getByLabelText(label) as HTMLInputElement | HTMLTextAreaElement;
  /** The text of everything that describes the field (hint, error, counter). */
  const described = (label: RegExp) =>
    (field(label).getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" | ");

  it("says the limits in the intro", () => {
    goToServices();
    expect(
      screen.getByText(
        "What do you offer? Add the main things, one per box. Each name can be up to 80 characters and each description up to 600.",
      ),
    ).toBeTruthy();
  });

  it("counts the characters of the name and the description", () => {
    goToServices();
    type(/^Service 1 name/, "Bread");
    type(/^Service 1 description/, "Baked daily.");
    expect(described(/^Service 1 name/)).toContain("5 of 80 characters");
    expect(described(/^Service 1 description/)).toContain(
      "12 of 600 characters",
    );
  });

  it("stops typing at the limit and says so", () => {
    goToServices();
    type(/^Service 1 name/, "a".repeat(80));
    expect(described(/^Service 1 name/)).toContain(
      "You have reached the maximum of 80 characters for this field.",
    );
    type(/^Service 1 name/, "a".repeat(81));
    expect(field(/^Service 1 name/).value).toHaveLength(80);
  });

  it("keeps pasted text that is too long and says how much to remove", () => {
    goToServices();
    type(/^Service 1 description/, "b".repeat(657));
    expect(field(/^Service 1 description/).value).toHaveLength(657);
    expect(described(/^Service 1 description/)).toContain(
      "657 of 600 characters. Remove 57.",
    );
  });

  it("gives the exact numbers when it will not continue", () => {
    goToServices();
    type(/^Service 1 description/, "b".repeat(657));
    next();
    expect(screen.getByRole("alert").textContent).toContain(
      "657 of 600 characters. Remove 57.",
    );
    expect(field(/^Service 1 description/).getAttribute("aria-invalid")).toBe(
      "true",
    );
    // Said once beside the field, and gone as soon as the text fits.
    expect(
      described(/^Service 1 description/).match(/Remove 57/g),
    ).toHaveLength(1);
    type(/^Service 1 description/, "Short enough.");
    expect(
      field(/^Service 1 description/).getAttribute("aria-invalid"),
    ).toBeNull();
  });

  it("styles the remove button as a destructive action", () => {
    goToServices();
    const remove = screen.getByRole("button", { name: "Remove Service 1" });
    expect(remove.dataset.slot).toBe("button");
    expect(remove.className).toContain("text-destructive");
  });

  it("keeps the text of the other services when one is removed", () => {
    goToServices();
    type(/^Service 3 name/, "Edited third");
    fireEvent.click(screen.getByRole("button", { name: "Remove Service 1" }));
    expect(
      (screen.getByLabelText(/^Service 2 name/) as HTMLInputElement).value,
    ).toBe("Edited third");
  });

  it("offers no remove button when only one service is left", () => {
    goToServices();
    fireEvent.click(screen.getByRole("button", { name: "Remove Service 3" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Service 2" }));
    expect(
      screen.queryByRole("button", { name: /^Remove Service/ }),
    ).toBeNull();
    next();
    expect(heading().textContent).toBe("Audience");
  });

  it("stops at the limit and says why", () => {
    goToServices();
    const add = screen.getByRole("button", { name: "Add a Service" });
    for (let i = 3; i < QUESTIONNAIRE_LIMITS.services; i += 1)
      fireEvent.click(add);
    expect((add as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/up to 8 services/)).toBeTruthy();
    expect(add.getAttribute("aria-describedby")).toBeTruthy();
  });

  it("reports an empty service name at that service", () => {
    goToServices();
    fireEvent.click(screen.getByRole("button", { name: "Add a Service" }));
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
    const home = screen.getByLabelText(/^Home/);
    expect(isChecked(home)).toBe(true);
    expect((home as HTMLButtonElement).disabled).toBe(true);
    // Untick About and Contact, tick them again in the other order.
    fireEvent.click(screen.getByLabelText(/^About/));
    fireEvent.click(screen.getByLabelText(/^Contact/));
    fireEvent.click(screen.getByLabelText(/^Contact/));
    fireEvent.click(screen.getByLabelText(/^About/));
    next();
    next();
    next();
    expect(screen.getByText("Home, About, Services, Contact")).toBeTruthy();
  });
});

describe("Questionnaire: brand style", () => {
  const goToBrand = (filled = true) => {
    const view = setup(filled);
    for (let i = 0; i < 6; i += 1) next();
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
    expect(screen.getByRole("button", { name: "Clear Colour" })).toBeTruthy();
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
    fireEvent.click(screen.getByRole("button", { name: "Clear Colour" }));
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

  it("asks for a secondary, a background and a text colour too, each optional", () => {
    goToBrand();
    for (const label of [
      /^Secondary colour/,
      /^Background colour/,
      /^Text colour/,
    ]) {
      const field = screen.getByLabelText(label) as HTMLInputElement;
      expect(field.value).toBe("");
      expect(
        document.querySelector(`label[for="${field.id}"]`)?.textContent,
      ).toContain("(optional)");
    }
    expect(screen.getByLabelText("Pick a secondary colour")).toBeTruthy();
    expect(screen.getByLabelText("Pick a background colour")).toBeTruthy();
    expect(screen.getByLabelText("Pick a text colour")).toBeTruthy();
  });

  it("gives each colour its own feedback and its own Clear Colour button", () => {
    goToBrand();
    type(/^Secondary colour/, "#cccccc");
    type(/^Text colour/, "#1c1917");
    const secondary = screen
      .getByLabelText(/^Secondary colour/)
      .closest("[data-slot=field]") as HTMLElement;
    const text = screen
      .getByLabelText(/^Text colour/)
      .closest("[data-slot=field]") as HTMLElement;
    expect(within(secondary).getByRole("status").textContent).toContain(
      "We will use #",
    );
    expect(within(text).getByRole("status").textContent).toContain("#1c1917");
    fireEvent.click(
      within(secondary).getByRole("button", { name: "Clear Colour" }),
    );
    expect(
      (screen.getByLabelText(/^Secondary colour/) as HTMLInputElement).value,
    ).toBe("");
    expect(
      (screen.getByLabelText(/^Text colour/) as HTMLInputElement).value,
    ).toBe("#1c1917");
  });

  it("keeps each picker in step with its own field", () => {
    goToBrand();
    fireEvent.change(screen.getByLabelText("Pick a background colour"), {
      target: { value: "#fffbe6" },
    });
    expect(
      (screen.getByLabelText(/^Background colour/) as HTMLInputElement).value,
    ).toBe("#fffbe6");
    expect(
      (screen.getByLabelText(/^Secondary colour/) as HTMLInputElement).value,
    ).toBe("");
  });

  it("refuses a malformed secondary colour at its own field, in the summary", () => {
    goToBrand();
    type(/^Secondary colour/, "grey");
    next();
    expect(screen.getByRole("alert").textContent).toContain(
      "Secondary colourEnter a colour as #",
    );
  });

  it("sends the four colours with the answers", () => {
    const { onComplete } = setup(true);
    for (let i = 0; i < 6; i += 1) next();
    type(/^Brand colour/, "#b45309");
    type(/^Secondary colour/, "#4b5563");
    type(/^Background colour/, "#fffbe6");
    type(/^Text colour/, "#1c1917");
    next();
    fireEvent.click(
      screen.getByRole("button", { name: "Finish Questionnaire" }),
    );
    expect(onComplete.mock.calls[0]?.[0].brand).toMatchObject({
      brandColor: "#b45309",
      secondaryColor: "#4b5563",
      backgroundColor: "#fffbe6",
      textColor: "#1c1917",
    });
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
    for (let i = 0; i < 7; i += 1) next();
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
      screen.getByRole("button", { name: "Finish Questionnaire" }),
    );
    expect(onComplete).toHaveBeenCalledTimes(1);
    // Everything but the old logo link, which the form drops (P3.22).
    const brand = { ...bakery.brand, logoUrl: undefined };
    expect(onComplete).toHaveBeenCalledWith(
      questionnaireAnswersSchema.parse({ ...bakery, brand }),
    );
  });

  it("Edit goes back to that step, and the change shows on the review", () => {
    toReview();
    fireEvent.click(screen.getByRole("button", { name: "Edit Audience" }));
    expect(heading().textContent).toBe("Audience");
    expect(document.activeElement).toBe(heading());
    type(/^Who are your customers/, "Everyone nearby");
    for (let i = 0; i < 5; i += 1) next();
    expect(screen.getByText("Everyone nearby")).toBeTruthy();
  });
});

describe("QuestionnaireScreen", () => {
  it("has one main landmark and one h1", () => {
    render(<QuestionnaireScreen generate={generate} />);
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("draws the page frame and the title with tokens, not the old classes", () => {
    const { container } = render(<QuestionnaireScreen generate={generate} />);
    const main = screen.getByRole("main");
    expect(main.id).toBe("main");
    expect(main.className).toContain("max-w-");
    expect(screen.getByRole("heading", { level: 1 }).className).toContain(
      "font-heading",
    );
    noOldClasses(container);
  });

  it("saves the finished answers at once, and when that fails Edit answers returns with the values kept", async () => {
    generate.mockResolvedValueOnce({
      ok: false,
      code: "not_signed_in",
    } as never);
    render(<QuestionnaireScreen generate={generate} autoSave />);
    // Fill in the whole questionnaire through the UI.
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
    fireEvent.click(
      screen.getByRole("button", { name: "Finish Questionnaire" }),
    );
    expect(
      screen.getByRole("heading", { name: "Saving your answers…" }),
    ).toBeTruthy();
    expect(screen.queryByRole("form")).toBeNull();
    await act(async () => undefined);
    fireEvent.click(screen.getByRole("button", { name: "Edit Answers" }));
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
    expect(isChecked(screen.getByLabelText(/Buy something/))).toBe(true);
    expect(isChecked(screen.getByLabelText(/Get in touch/))).toBe(true);
    fireEvent.click(screen.getByLabelText(/Buy something/));
    expect(isChecked(screen.getByLabelText(/Buy something/))).toBe(false);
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
    for (let i = 0; i < 4; i += 1) next();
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
    for (let i = 0; i < 6; i += 1) next();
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
    expect(heading().textContent).toBe("Tone of Voice");
    for (const name of ["Audience", "Services", "Your Business"]) {
      await act(async () => {
        window.history.back();
      });
      // Back is asynchronous (popstate): wait for the step, not a fixed time,
      // which a busy machine can overrun.
      await waitFor(() => expect(heading().textContent).toBe(name));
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
      fireEvent.click(screen.getByRole("button", { name: /Your Business/ }));
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(heading().textContent).toBe("Your Business");
    expect(
      (screen.getByLabelText(/business name/i) as HTMLInputElement).value,
    ).toBe(full().business.name);
  });
});

describe("Questionnaire: going forward again through the progress list", () => {
  /**
   * Click a step in the progress list, then wait until the browser has
   * finished the move too: going back is `history.go`, whose `popstate`
   * arrives later, and a late one must not undo the next click.
   */
  const go = async (name: RegExp) => {
    fireEvent.click(screen.getByRole("button", { name }));
    const shown =
      Number(/Step (\d) of/.exec(document.body.textContent ?? "")?.[1]) - 1;
    await waitFor(() => expect(window.history.state?.qStep).toBe(shown));
  };
  /** Reach "Pages" (step 5) by Next, then go back to the first step. */
  const reachPagesThenBack = async () => {
    setup(true);
    for (let i = 0; i < 4; i += 1) next();
    expect(heading().textContent).toBe("Pages");
    await go(/Your Business/);
    expect(heading().textContent).toBe("Your Business");
  };

  const progress = () =>
    within(screen.getByRole("navigation", { name: /progress/i }));

  it("makes no step a button on a new form, where nothing has been reached", () => {
    setup();
    expect(progress().queryAllByRole("button")).toHaveLength(0);
  });

  it("opens with every step a button when it starts from saved answers (Edit answers)", () => {
    setup(true);
    expect(progress().getAllByRole("button")).toHaveLength(7);
    for (const name of [/Services/, /Review/, /Brand Style/]) {
      expect(progress().getByRole("button", { name })).toBeTruthy();
    }
    expect(
      progress().queryByRole("button", { name: /Your Business/ }),
    ).toBeNull();
  });

  it("jumps from a saved form straight to the last step, keeping the answers", async () => {
    setup(true);
    await go(/Brand Style/);
    expect(heading().textContent).toBe("Brand Style");
    await go(/Your Business/);
    expect(
      (screen.getByLabelText(/business name/i) as HTMLInputElement).value,
    ).toBe(full().business.name);
  });

  it("stops on the first invalid step when jumping from a saved form", async () => {
    setup(true);
    await go(/Services/);
    type(/^Service 1 name/, "");
    await go(/Your Business/);
    await go(/Brand Style/);
    expect(heading().textContent).toBe("Services");
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("makes the steps already reached buttons", async () => {
    await reachPagesThenBack();
    for (const name of [/Services/, /Audience/, /Tone of Voice/, /Pages/]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
  });

  it("jumps straight to step 5, keeping every answer, and moves focus to its heading", async () => {
    await reachPagesThenBack();
    type(/business name/i, "Edited bakery");
    await go(/Pages/);
    expect(heading().textContent).toBe("Pages");
    expect(screen.getByText("Step 5 of 8")).toBeTruthy();
    expect(document.activeElement).toBe(heading());
    await go(/Your Business/);
    expect(
      (screen.getByLabelText(/business name/i) as HTMLInputElement).value,
    ).toBe("Edited bakery");
  });

  it("stops on the current step, with its errors, when it is no longer valid", async () => {
    await reachPagesThenBack();
    type(/business name/i, "");
    await go(/Pages/);
    expect(heading().textContent).toBe("Your Business");
    expect(screen.getByRole("alert").textContent).toContain(
      "Enter the business name.",
    );
  });

  it("stops on the first invalid step in between, with its errors", async () => {
    await reachPagesThenBack();
    await go(/Services/);
    type(/^Service 1 name/, "");
    await go(/Your Business/);
    await go(/Pages/);
    expect(heading().textContent).toBe("Services");
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("keeps working with the browser's Back button after a jump", async () => {
    await reachPagesThenBack();
    await go(/Pages/);
    await act(async () => {
      window.history.back();
      await new Promise((r) => setTimeout(r, 20));
    });
    // One step back, as after pressing Next four times.
    expect(heading().textContent).toBe("Tone of Voice");
  });

  it("has no accessibility violations with the reached steps as buttons", async () => {
    await reachPagesThenBack();
    await expectNoA11yViolations(document.body);
  });
});

describe("Questionnaire: the four colours in review and accessibility", () => {
  const withColours = () => {
    const draft = full();
    draft.brand.brandColor = "#b45309";
    draft.brand.secondaryColor = "#cccccc"; // too faint: gets a warning
    draft.brand.backgroundColor = "#fffbe6";
    draft.brand.textColor = "#1c1917";
    return draft;
  };

  it("lists each chosen colour in the review, and 'not provided' for the others", () => {
    const draft = withColours();
    draft.brand.textColor = "";
    render(<Questionnaire onComplete={vi.fn()} initialDraft={draft} />);
    for (let i = 0; i < 7; i += 1) next();
    const row = (label: string) =>
      screen.getByText(label).closest("div")?.textContent ?? "";
    expect(row("Brand colour")).toContain("#b45309");
    expect(row("Secondary colour")).toContain("#cccccc");
    expect(row("Background colour")).toContain("#fffbe6");
    expect(row("Text colour")).toContain("Not provided");
  });

  it("has no accessibility violations on the brand step with four colours and a warning", async () => {
    const { container } = render(
      <Questionnaire onComplete={vi.fn()} initialDraft={withColours()} />,
    );
    for (let i = 0; i < 6; i += 1) next();
    expect(screen.getAllByRole("status").length).toBeGreaterThanOrEqual(4);
    await expectNoA11yViolations(container);
  });
});

describe("Questionnaire: the theme question", () => {
  const goToBrand = (draft = full()) => {
    const onComplete = vi.fn();
    render(<Questionnaire onComplete={onComplete} initialDraft={draft} />);
    for (let i = 0; i < 6; i += 1) next();
    return onComplete;
  };
  const group = () =>
    screen.getByRole("group", { name: /Which theme should the site have/ });

  it("asks which theme the site should have, as Light, Dark or Light and Dark, with Light chosen", () => {
    goToBrand();
    const radios = within(group()).getAllByRole("radio");
    expect(
      radios.map(
        (r) => document.querySelector(`label[for="${r.id}"]`)?.textContent,
      ),
    ).toEqual(["Light", "Dark", "Light and Dark"]);
    expect(within(group()).getByLabelText(/^Light(?! and)/)).toBeTruthy();
    expect(within(group()).getByLabelText(/^Dark/)).toBeTruthy();
    expect(within(group()).getByLabelText(/^Light and Dark/)).toBeTruthy();
    expect(isChecked(within(group()).getByLabelText(/^Light(?! and)/))).toBe(
      true,
    );
  });

  it("sits with the colours, directly before the Background colour", () => {
    goToBrand();
    const theme = group();
    const background = screen.getByLabelText(/^Background colour/);
    const secondary = screen.getByLabelText(/^Secondary colour/);
    expect(
      secondary.compareDocumentPosition(theme) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      theme.compareDocumentPosition(background) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("explains that the Light and Dark choice adds a switch to the top bar", () => {
    goToBrand();
    expect(group().textContent).toMatch(/Dark Theme button in the top bar/);
  });

  it("leaves the theme out of the answers for Light, and sends dark or both when chosen", () => {
    for (const [label, expected] of [
      [/^Light(?! and)/, undefined],
      [/^Dark/, "dark"],
      [/^Light and Dark/, "both"],
    ] as const) {
      const { unmount } = render(<></>);
      unmount();
      document.body.innerHTML = "";
      const onComplete = goToBrand();
      fireEvent.click(within(group()).getByLabelText(label));
      next();
      fireEvent.click(
        screen.getByRole("button", { name: "Finish Questionnaire" }),
      );
      const brand = onComplete.mock.calls[0]?.[0].brand;
      expect(brand?.theme, String(label)).toBe(expected);
      document.body.innerHTML = "";
    }
  });

  it("keeps the choice when going back and forth", () => {
    goToBrand();
    fireEvent.click(within(group()).getByLabelText(/^Dark/));
    next();
    back();
    expect(isChecked(within(group()).getByLabelText(/^Dark/))).toBe(true);
  });

  it("starts from the stored theme when answers are edited, and from Light for old answers", () => {
    const draft = full();
    expect(draft.brand.theme).toBe("light");
    draft.brand.theme = "both";
    goToBrand(draft);
    expect(isChecked(within(group()).getByLabelText(/^Light and Dark/))).toBe(
      true,
    );
  });

  it("judges the colours against a dark page when Dark is chosen", () => {
    goToBrand();
    type(/^Secondary colour/, "#4b5563");
    expect(document.querySelector('[data-feedback="ok"]')).toBeTruthy();
    fireEvent.click(within(group()).getByLabelText(/^Dark/));
    expect(
      screen
        .getByLabelText(/^Secondary colour/)
        .closest("div[class*='field']")
        ?.querySelector('[data-feedback="adjusted"]'),
    ).toBeTruthy();
  });

  it("lists the theme in the review", () => {
    const draft = full();
    draft.brand.theme = "both";
    render(<Questionnaire onComplete={vi.fn()} initialDraft={draft} />);
    for (let i = 0; i < 7; i += 1) next();
    expect(screen.getByText("Theme").closest("div")?.textContent).toContain(
      "Light and Dark",
    );
  });

  it("has no accessibility violations", async () => {
    const onComplete = vi.fn();
    const { container } = render(
      <Questionnaire onComplete={onComplete} initialDraft={full()} />,
    );
    for (let i = 0; i < 6; i += 1) next();
    await expectNoA11yViolations(container);
  });
});

describe("Questionnaire: the logo upload", () => {
  const pngFile = (name = "logo.png", type = "image/png", size = 1000) =>
    new File([new Uint8Array(size)], name, { type });

  const fakeHost = (overrides: Partial<LogoHost> = {}): LogoHost => ({
    prepare: (async (request: { files: { name: string }[] }) => ({
      ok: true,
      limitBytes: 50 * 1024 * 1024,
      uploads: request.files.map((f) => ({
        path: "p",
        signedUrl: "https://sign.example/x",
        publicUrl: `https://files.example/${f.name}`,
      })),
    })) as unknown as LogoHost["prepare"],
    send: async () => ({ ok: true }),
    readImage: async () => ({ width: 640, height: 200 }),
    makeIcon: async () =>
      new File([new Uint8Array(10)], "icon.png", { type: "image/png" }),
    ...overrides,
  });

  const toBrand = (logoHost: LogoHost | null, draft = full()) => {
    const onComplete = vi.fn();
    const view = render(
      <Questionnaire
        onComplete={onComplete}
        initialDraft={draft}
        {...(logoHost ? { logoHost } : {})}
      />,
    );
    for (let i = 0; i < 6; i += 1) next();
    return { onComplete, ...view };
  };
  const choose = async (file: File) => {
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Logo file"), {
        target: { files: [file] },
      });
    });
  };

  it("offers an Upload Logo button, the only way to give a logo", () => {
    toBrand(fakeHost());
    expect(screen.getByRole("button", { name: "Upload Logo" })).toBeTruthy();
    expectNoLogoLink();
    const input = screen.getByLabelText("Logo file") as HTMLInputElement;
    expect(input.type).toBe("file");
    expect(input.accept).toBe("image/png,image/jpeg,image/webp");
  });

  it("says plainly that uploading is not available when there is no host, and to ask the team", () => {
    toBrand(null);
    expect(screen.queryByRole("button", { name: "Upload Logo" })).toBeNull();
    expect(
      screen.getByText(/Uploading is not available here.*[Aa]sk the team/),
    ).toBeTruthy();
    expectNoLogoLink();
  });

  it("uploads the file, shows the picture with Remove Logo, and sends it with the answers", async () => {
    const { onComplete } = toBrand(fakeHost());
    await choose(pngFile());
    const img = (await screen.findByAltText(
      "Your uploaded logo",
    )) as HTMLImageElement;
    expect(img.src).toBe("https://files.example/logo.png");
    expect(screen.getByRole("button", { name: "Remove Logo" })).toBeTruthy();
    expect(document.body.textContent).toContain("Logo uploaded.");
    next();
    fireEvent.click(
      screen.getByRole("button", { name: "Finish Questionnaire" }),
    );
    expect(onComplete.mock.calls[0]?.[0].brand.logo).toEqual({
      url: "https://files.example/logo.png",
      width: 640,
      height: 200,
      icon: { url: "https://files.example/icon.png", width: 192, height: 192 },
    });
  });

  it("removes the logo from the answers with Remove Logo", async () => {
    const { onComplete } = toBrand(fakeHost());
    await choose(pngFile());
    await screen.findByAltText("Your uploaded logo");
    fireEvent.click(screen.getByRole("button", { name: "Remove Logo" }));
    expect(screen.queryByAltText("Your uploaded logo")).toBeNull();
    expect(screen.getByRole("button", { name: "Upload Logo" })).toBeTruthy();
    next();
    fireEvent.click(
      screen.getByRole("button", { name: "Finish Questionnaire" }),
    );
    expect(onComplete.mock.calls[0]?.[0].brand).not.toHaveProperty("logo");
  });

  it("keeps the logo when going back and forward", async () => {
    toBrand(fakeHost());
    await choose(pngFile());
    await screen.findByAltText("Your uploaded logo");
    next();
    back();
    expect(screen.getByAltText("Your uploaded logo")).toBeTruthy();
  });

  it("says in words why a file was refused, and keeps what was there", async () => {
    toBrand(fakeHost());
    await choose(pngFile("a.svg", "image/svg+xml"));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Use a PNG, JPEG or WebP picture.",
    );
    await choose(pngFile("big.png", "image/png", 3 * 1024 * 1024));
    expect((await screen.findByRole("alert")).textContent).toContain("2 MB");
    expect(screen.queryByAltText("Your uploaded logo")).toBeNull();
  });

  it("says when the upload failed on the way", async () => {
    toBrand(fakeHost({ send: async () => ({ ok: false }) }));
    await choose(pngFile());
    expect((await screen.findByRole("alert")).textContent).toContain(
      "could not be uploaded",
    );
  });

  it("starts from a stored logo when answers are edited, and lists it in the review", () => {
    const draft = full();
    draft.brand.logo = {
      url: "https://files.example/stored.png",
      width: 100,
      height: 50,
    };
    toBrand(fakeHost(), draft);
    expect(
      (screen.getByAltText("Your uploaded logo") as HTMLImageElement).src,
    ).toBe("https://files.example/stored.png");
    next();
    expect(screen.getByText("Logo").closest("div")?.textContent).toContain(
      "Uploaded",
    );
  });

  it("has no accessibility violations, with and without a logo", async () => {
    const { container } = toBrand(fakeHost());
    await expectNoA11yViolations(container);
    await choose(pngFile());
    await screen.findByAltText("Your uploaded logo");
    await expectNoA11yViolations(container);
  });
});

// P3.22: the logo is uploaded or left out. A link was saved but never reached
// the site, so nobody is asked for one any more.

/** No web address field is on the page, whatever it is called. */
function expectNoLogoLink() {
  expect(screen.queryByLabelText(/logo web address/i)).toBeNull();
  expect(document.querySelector('input[type="url"]')).toBeNull();
}

/** Every text in a strings module; a function is called with sample values. */
function wordsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "function") {
    return wordsOf((value as (...args: unknown[]) => unknown)(1, 2, 3));
  }
  if (typeof value === "object" && value !== null) {
    return Object.values(value).flatMap(wordsOf);
  }
  return [];
}

describe("Questionnaire: no logo web address (P3.22)", () => {
  /** Answer the required questions of a new form, up to Brand Style. */
  function answerToBrand() {
    type(/^Business name/, "Ash Plumbing");
    type(/^What does the business do/, "Plumbing for homes.");
    type(/^Contact email/, "hello@ashplumbing.example");
    next();
    type(/^Service 1 name/, "Boiler repair");
    next();
    type(/^Who are your customers/, "Homeowners");
    fireEvent.click(screen.getByLabelText(/^Get in touch/));
    next();
    fireEvent.click(screen.getByLabelText(/^Warm/));
    next();
    next();
    next();
    expect(heading().textContent).toBe("Brand Style");
  }

  it.each([
    ["the team's", <QuestionnaireScreen key="team" generate={generate} />],
    [
      "the client's",
      <ClientQuestionnaire
        key="client"
        companyId="11111111-1111-4111-8111-111111111111"
        send={vi.fn()}
      />,
    ],
  ])("is not asked for in %s questionnaire", (_, form) => {
    render(form);
    answerToBrand();
    expectNoLogoLink();
  });

  it("drops an old link from saved answers, and never shows it", async () => {
    expect(bakery.brand.logoUrl).toMatch(/^https:/);
    const { onComplete, container } = setup(true);
    for (let i = 0; i < 6; i += 1) next();
    expectNoLogoLink();
    await expectNoA11yViolations(container);
    next();
    const logo = screen.getByText("Logo", { selector: "dt" }).closest("div");
    expect(logo?.textContent).toContain("Not provided");
    expect(container.textContent).not.toContain(bakery.brand.logoUrl);
    fireEvent.click(
      screen.getByRole("button", { name: "Finish Questionnaire" }),
    );
    const { brand } = onComplete.mock.calls[0]?.[0];
    expect(brand).not.toHaveProperty("logoUrl");
    expect(brand.brandColor).toBe(bakery.brand.brandColor);
  });

  it("no message says to paste a link, or speaks of a logo link; the logo ones name the team", () => {
    // The tables of words; the helpers that look a word up are left out.
    const words = wordsOf(
      Object.values(questionnaireStrings).filter(
        (value) => typeof value !== "function",
      ),
    );
    expect(words.length).toBeGreaterThan(100);
    const asksForLink =
      /\bpast(e|ing)\b|\blogo\b.*(\blink\b|web address)|(\blink\b|web address).*\blogo\b/i;
    expect(words.filter((text) => asksForLink.test(text))).toEqual([]);
    const { FIELDS, LOGO_FAILURES, PHOTO_FAILURES, CLIENT_PROBLEM } =
      questionnaireStrings;
    for (const text of [
      FIELDS.brand.logoUpload.unavailable,
      LOGO_FAILURES.limit,
      CLIENT_PROBLEM.logo_rejected,
      FIELDS.proof.photos.unavailable,
      PHOTO_FAILURES.limit,
      CLIENT_PROBLEM.photos_rejected,
    ]) {
      expect(text).toMatch(/ask the team/i);
    }
  });
});

// UI4.4: the questionnaire on the shadcn components.

const slotOf = (node: Element | null | undefined) =>
  node instanceof HTMLElement ? node.dataset.slot : undefined;

/** No CSS-module class is left on the page (the module file is deleted, UI5.1). */
const noOldClasses = (container: HTMLElement) =>
  expectNoModuleClasses(container);

describe("Questionnaire: the shadcn components", () => {
  it("draws the Business step with the Input, Textarea, Select and Field slots", () => {
    const { container } = setup();
    const name = screen.getByLabelText(/^Business name/);
    expect(slotOf(name)).toBe("input");
    expect(slotOf(screen.getByLabelText(/^What does the business do/))).toBe(
      "textarea",
    );
    expect(slotOf(name.closest("[data-slot=field]"))).toBe("field");
    expect(
      container.querySelectorAll("[data-slot=field-description]").length,
    ).toBeGreaterThan(3);
    // Each part of the form is a Button, with no native select left.
    expect(container.querySelector("select")).toBeNull();
    noOldClasses(container);
  });

  it("has no native select: the language is the shadcn Select, controlled and posted to the answers", async () => {
    const { onComplete, container } = setup(true);
    const trigger = screen.getByRole("combobox", { name: /^Site language/ });
    expect(slotOf(trigger)).toBe("select-trigger");
    expect(trigger.textContent).toBe("English (UK)");
    await chooseOption(/^Site language/, "Spanish");
    expect(
      screen.getByRole("combobox", { name: /^Site language/ }).textContent,
    ).toBe("Spanish");
    for (let i = 0; i < QUESTIONNAIRE_STEPS.length; i += 1) next();
    fireEvent.click(
      screen.getByRole("button", { name: "Finish Questionnaire" }),
    );
    expect(onComplete.mock.calls[0]?.[0].business.language).toBe("es");
    noOldClasses(container);
  });

  it("draws the buttons as Buttons: Back is outline, Next is solid, remove is destructive", () => {
    const { container } = setup(true);
    const nextButton = screen.getByRole("button", { name: "Next" });
    expect(slotOf(nextButton)).toBe("button");
    expect((nextButton as HTMLButtonElement).type).toBe("submit");
    next();
    const backButton = screen.getByRole("button", { name: "Back" });
    expect(slotOf(backButton)).toBe("button");
    expect(backButton.className).toContain("border-border");
    expect(slotOf(screen.getByRole("button", { name: "Add a Service" }))).toBe(
      "button",
    );
    noOldClasses(container);
  });

  it("shows the progress as a list of steps, the reached ones as buttons", () => {
    const { container } = setup(true);
    const items = screen
      .getAllByRole("listitem")
      .filter((li) => li.dataset.slot === "progress-item");
    expect(items.map((li) => li.dataset.state)).toEqual([
      "current",
      "done",
      "done",
      "done",
      "done",
      "done",
      "done",
      "done",
    ]);
    const jump = within(items[1]!).getByRole("button");
    expect(slotOf(jump)).toBe("button");
    noOldClasses(container);
  });

  it("draws ticks as the shadcn Checkbox and choices as the Radio Group, with legends", () => {
    const { container } = setup(true);
    for (let i = 0; i < 2; i += 1) next();
    const group = screen.getByRole("group", {
      name: /What should a visitor do first/,
    });
    expect(group.tagName).toBe("FIELDSET");
    expect(slotOf(group)).toBe("field-set");
    const boxes = within(group).getAllByRole("checkbox");
    expect(boxes).toHaveLength(5);
    expect(boxes.every((box) => slotOf(box) === "checkbox")).toBe(true);
    for (let i = 0; i < 4; i += 1) next();
    const look = screen.getByRole("group", { name: /Which look/ });
    const radios = within(look).getAllByRole("radio");
    expect(radios.length).toBeGreaterThan(1);
    expect(radios.every((radio) => radio.tagName === "BUTTON")).toBe(true);
    expect(radios.filter(isChecked)).toHaveLength(1);
    noOldClasses(container);
  });

  it("changes the look and the theme with the Radio Group, keeping one chosen", () => {
    setup(true);
    for (let i = 0; i < 6; i += 1) next();
    const dark = screen.getByRole("radio", { name: /^Dark/ });
    fireEvent.click(dark);
    expect(isChecked(screen.getByRole("radio", { name: /^Dark/ }))).toBe(true);
    expect(isChecked(screen.getByRole("radio", { name: /^Light$/ }))).toBe(
      false,
    );
  });

  it("states a refusal as an Alert that takes focus, with field errors that do not announce twice", () => {
    const { container } = setup();
    next();
    const summary = screen.getByRole("alert");
    expect(slotOf(summary)).toBe("alert");
    expect(document.activeElement).toBe(summary);
    // The summary is the one live announcement: the field's own message is
    // text tied to the field, not a second alert.
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    const fieldError = container.querySelector("[data-slot=field-error]");
    expect(fieldError?.textContent).toContain("Enter the business name");
    expect(fieldError?.getAttribute("role")).toBeNull();
    const name = screen.getByLabelText(/^Business name/);
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(name.getAttribute("aria-describedby")).toContain(
      fieldError?.id ?? "no-id",
    );
    noOldClasses(container);
  });

  it("draws the review as Cards with an Edit button for each step", () => {
    const { container } = setup(true);
    for (let i = 0; i < QUESTIONNAIRE_STEPS.length; i += 1) next();
    const cards = container.querySelectorAll("[data-slot=card]");
    expect(cards).toHaveLength(QUESTIONNAIRE_STEPS.length);
    const edit = screen.getByRole("button", { name: /^Edit Pages$/ });
    expect(slotOf(edit)).toBe("button");
    noOldClasses(container);
  });

  it("has no axe violations on any step with the new controls, and on a refused step", async () => {
    const { container } = setup(true);
    for (let i = 0; i <= QUESTIONNAIRE_STEPS.length; i += 1) {
      await expectNoA11yViolations(container);
      if (i < QUESTIONNAIRE_STEPS.length) next();
    }
    document.body.innerHTML = "";
    const refused = setup();
    next();
    await expectNoA11yViolations(refused.container);
  });
});

describe("Questionnaire: the booking and shop links (P3.24)", () => {
  const BOOKING = /^Booking link/;
  const SHOP = /^Shop link/;
  const toAudience = (initial?: ReturnType<typeof full>) => {
    const onComplete = vi.fn();
    const view = render(
      <Questionnaire
        onComplete={onComplete}
        initialDraft={initial ?? full()}
      />,
    );
    next();
    next();
    expect(heading().textContent).toBe("Audience");
    return { onComplete, ...view };
  };
  const goalsOf = (...goals: ReturnType<typeof full>["audience"]["goals"]) => {
    const draft = full();
    draft.audience.goals = goals;
    return draft;
  };

  it("shows each link only while its goal is ticked, and hides it again", () => {
    toAudience(goalsOf("enquire"));
    expect(screen.queryByLabelText(BOOKING)).toBeNull();
    expect(screen.queryByLabelText(SHOP)).toBeNull();
    fireEvent.click(screen.getByLabelText(/Book a visit or appointment/));
    expect(screen.getByLabelText(BOOKING)).toBeTruthy();
    expect(screen.queryByLabelText(SHOP)).toBeNull();
    fireEvent.click(screen.getByLabelText(/Buy something/));
    expect(screen.getByLabelText(SHOP)).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/Book a visit or appointment/));
    expect(screen.queryByLabelText(BOOKING)).toBeNull();
    expect(screen.getByLabelText(SHOP)).toBeTruthy();
  });

  it("puts each link right under its own goal, not at the end of the list", () => {
    toAudience(goalsOf("book", "buy"));
    const row = (name: RegExp) =>
      screen.getByLabelText(name).closest('[data-slot="field"]')!
        .parentElement!;
    const book = row(/Book a visit or appointment/);
    const buy = row(/Buy something/);
    expect(book.contains(screen.getByLabelText(BOOKING))).toBe(true);
    expect(buy.contains(screen.getByLabelText(SHOP))).toBe(true);
    expect(book.contains(screen.getByLabelText(SHOP))).toBe(false);
    // The next goal after Book is Buy: the booking link sits between them.
    expect(book.nextElementSibling).toBe(buy);
  });

  it("marks the link optional, and says it must start with https://", () => {
    toAudience(goalsOf("book"));
    const field = screen.getByLabelText(BOOKING) as HTMLInputElement;
    expect(field.type).toBe("url");
    expect(field.required).toBe(false);
    expect(
      screen.getByText(/must start with https:\/\//, { exact: false }),
    ).toBeTruthy();
  });

  it("brings a typed link back when the goal is ticked again", () => {
    toAudience(goalsOf("enquire"));
    fireEvent.click(screen.getByLabelText(/Book a visit or appointment/));
    type(BOOKING, "https://book.example/visit");
    fireEvent.click(screen.getByLabelText(/Book a visit or appointment/));
    fireEvent.click(screen.getByLabelText(/Book a visit or appointment/));
    expect((screen.getByLabelText(BOOKING) as HTMLInputElement).value).toBe(
      "https://book.example/visit",
    );
  });

  it("refuses an address that is not https, tied to the field, and goes on once it is fixed", async () => {
    const { container } = toAudience(goalsOf("book"));
    type(BOOKING, "http://book.example/visit");
    next();
    expect(heading().textContent).toBe("Audience");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("starts with https://");
    expect(screen.getByLabelText(BOOKING).getAttribute("aria-invalid")).toBe(
      "true",
    );
    await expectNoA11yViolations(container);
    type(BOOKING, "https://book.example/visit");
    next();
    expect(heading().textContent).toBe("Tone of Voice");
  });

  it("lets the person go on with the link left empty", () => {
    toAudience(goalsOf("book", "buy"));
    next();
    expect(heading().textContent).toBe("Tone of Voice");
  });

  it("has no axe violations with both links shown", async () => {
    const draft = goalsOf("book", "buy");
    draft.audience.bookingLink = "https://book.example/visit";
    const { container } = toAudience(draft);
    expect(screen.getByLabelText(SHOP)).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("lists the links on the review step, and sends them in the answers", async () => {
    const draft = goalsOf("book", "buy");
    draft.audience.bookingLink = "https://book.example/visit";
    draft.audience.shopLink = "https://shop.example/";
    const onComplete = vi.fn();
    const { container } = render(
      <Questionnaire onComplete={onComplete} initialDraft={draft} />,
    );
    for (let i = 0; i < QUESTIONNAIRE_STEPS.length; i += 1) next();
    expect(screen.getByText("https://book.example/visit")).toBeTruthy();
    expect(screen.getByText("https://shop.example/")).toBeTruthy();
    await expectNoA11yViolations(container);
    fireEvent.click(
      screen.getByRole("button", { name: "Finish Questionnaire" }),
    );
    expect(onComplete.mock.calls[0]?.[0].audience).toMatchObject({
      goals: ["book", "buy"],
      bookingLink: "https://book.example/visit",
      shopLink: "https://shop.example/",
    });
  });

  it("does not list a link whose goal is not ticked, and does not send it", () => {
    const draft = goalsOf("enquire");
    draft.audience.bookingLink = "https://book.example/visit";
    const onComplete = vi.fn();
    render(<Questionnaire onComplete={onComplete} initialDraft={draft} />);
    for (let i = 0; i < QUESTIONNAIRE_STEPS.length; i += 1) next();
    expect(screen.queryByText("Booking link", { selector: "dt" })).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Finish Questionnaire" }),
    );
    expect(onComplete.mock.calls[0]?.[0].audience).not.toHaveProperty(
      "bookingLink",
    );
  });

  it.each([
    ["the team's", <QuestionnaireScreen key="team" generate={generate} />],
    [
      "the client's",
      <ClientQuestionnaire
        key="client"
        companyId="11111111-1111-4111-8111-111111111111"
        send={vi.fn()}
      />,
    ],
  ])("is asked for in %s questionnaire", (_, form) => {
    render(form);
    type(/^Business name/, "Ash Plumbing");
    type(/^What does the business do/, "Plumbers in Leeds.");
    type(/^Contact email/, "hi@ash.example");
    next();
    type(/^Service 1 name/, "Boiler repair");
    next();
    expect(heading().textContent).toBe("Audience");
    expect(screen.queryByLabelText(BOOKING)).toBeNull();
    fireEvent.click(screen.getByLabelText(/Book a visit or appointment/));
    expect(screen.getByLabelText(BOOKING)).toBeTruthy();
  });
});
