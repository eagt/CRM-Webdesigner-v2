import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { answersToDraft } from "@/crm/questionnaire/draft";
import { Questionnaire } from "@/crm/questionnaire/Questionnaire";
import { FIELDS, STEP_INTRO, STEP_LABELS } from "@/crm/questionnaire/strings";
import { QUESTIONNAIRE_LIMITS, questionnaireAnswersSchema } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { expectNoModuleClasses } from "../helpers/shadcn";
import bakery from "../fixtures/questionnaire/bakery.json";
import proofFixture from "../fixtures/questionnaire/proof.json";

// P3.25a: the optional "Proof and Photos" step (text and reviews; photos come
// in P3.25b). Everything on it is optional; reviews need the person's word that
// the customers agreed to be quoted.

const next = () =>
  fireEvent.click(
    screen.getByRole("button", { name: /^(Next|Review Answers)$/ }),
  );
const type = (label: RegExp | string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const heading = () => screen.getByRole("heading", { level: 2 });
const click = (name: RegExp | string) =>
  fireEvent.click(screen.getByRole("button", { name }));

/** A questionnaire filled in (the bakery), open on the Proof and Photos step. */
function atProof(answers: unknown = bakery) {
  const onComplete = vi.fn();
  const view = render(
    <Questionnaire
      onComplete={onComplete}
      initialDraft={answersToDraft(questionnaireAnswersSchema.parse(answers))}
    />,
  );
  for (let i = 0; i < 5; i += 1) next();
  expect(heading().textContent).toBe("Proof and Photos");
  return { onComplete, ...view };
}

describe("the Proof and Photos step", () => {
  it("comes after Pages and before Brand Style, with its own words", () => {
    atProof();
    expect(screen.getByText("Step 6 of 8")).toBeTruthy();
    expect(screen.getByText(STEP_INTRO.proof)).toBeTruthy();
    expect(STEP_LABELS.proof).toBe("Proof and Photos");
    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next" })).toBeTruthy();
    expectNoModuleClasses(document.body);
  });

  it("asks for nothing: Next works with every field empty", () => {
    atProof();
    next();
    expect(heading().textContent).toBe("Brand Style");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("labels each field, marks it optional and shows its limit", () => {
    atProof();
    for (const [label, max] of [
      [FIELDS.proof.difference.label, QUESTIONNAIRE_LIMITS.difference],
      [FIELDS.proof.qualifications.label, QUESTIONNAIRE_LIMITS.qualifications],
    ] as const) {
      const field = screen.getByLabelText(new RegExp(`^${label}`));
      const box = field.closest("[data-slot=field]") as HTMLElement;
      expect(box.textContent).toContain("(optional)");
      fireEvent.change(field, { target: { value: "x".repeat(max + 5) } });
      // Shown, and repeated for screen readers in a live region.
      expect(
        within(box).getAllByText(`${max + 5} of ${max} characters. Remove 5.`)
          .length,
      ).toBeGreaterThan(0);
    }
    expect(
      screen.getByLabelText(new RegExp(`^${FIELDS.proof.yearsTrading.label}`)),
    ).toBeTruthy();
  });

  it("starts with no review and no consent box, and says what happens with reviews", () => {
    atProof();
    const group = screen.getByRole("group", { name: /Customer reviews/ });
    expect(group.textContent).toContain("never rewrite a review");
    expect(group.textContent).toContain("no reviews section");
    expect(screen.queryByLabelText(/^Review 1 quote/)).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByRole("button", { name: "Add a Review" })).toBeTruthy();
  });

  it("adds a review row, moves focus to its quote, and shows the consent box", () => {
    atProof();
    click("Add a Review");
    expect(document.activeElement).toBe(
      screen.getByLabelText(/^Review 1 quote/),
    );
    expect(screen.getByLabelText(/^Review 1 name/)).toBeTruthy();
    const role = screen.getByLabelText(/^Review 1 role/);
    expect(role.closest("[data-slot=field]")?.textContent).toContain(
      "(optional)",
    );
    const consent = screen.getByRole("checkbox", {
      name: /agreed to be quoted/,
    });
    expect((consent as HTMLInputElement).getAttribute("aria-checked")).toBe(
      "false",
    );
  });

  it("removes a review, says so, and moves focus to the add button; the box goes with the last review", () => {
    atProof();
    click("Add a Review");
    click("Add a Review");
    expect(screen.getByLabelText(/^Review 2 quote/)).toBeTruthy();
    click("Remove Review 1");
    expect(screen.getByRole("status").textContent).toBe("Review 1 removed.");
    expect(screen.queryByLabelText(/^Review 2 quote/)).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Add a Review" }),
    );
    click("Remove Review 1");
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("stops at the limit of reviews and says so", () => {
    atProof();
    for (let i = 0; i < QUESTIONNAIRE_LIMITS.reviews; i += 1)
      click("Add a Review");
    const add = screen.getByRole("button", { name: "Add a Review" });
    expect((add as HTMLButtonElement).disabled).toBe(true);
    expect(
      screen.getByText(
        `You can add up to ${QUESTIONNAIRE_LIMITS.reviews} reviews.`,
      ),
    ).toBeTruthy();
  });

  it("a half-filled review blocks Next, with the error at that review and a link to it", () => {
    atProof();
    click("Add a Review");
    type(/^Review 1 quote/, "Lovely bread.");
    fireEvent.click(
      screen.getByRole("checkbox", { name: /agreed to be quoted/ }),
    );
    next();
    expect(heading().textContent).toBe("Proof and Photos");
    const summary = screen.getByRole("alert");
    expect(document.activeElement).toBe(summary);
    expect(summary.textContent).toContain("There is 1 thing to fix");
    const link = within(summary).getByRole("link", { name: /Review 1 name/ });
    fireEvent.click(link);
    expect(document.activeElement).toBe(
      screen.getByLabelText(/^Review 1 name/),
    );
    expect(
      screen.getByLabelText(/^Review 1 name/).getAttribute("aria-invalid"),
    ).toBe("true");
  });

  it("a review without the confirmation blocks Next and points at the box", () => {
    atProof();
    click("Add a Review");
    type(/^Review 1 quote/, "Lovely bread.");
    type(/^Review 1 name/, "Jo");
    next();
    const summary = screen.getByRole("alert");
    expect(summary.textContent).toContain("confirm that your customers agreed");
    fireEvent.click(within(summary).getByRole("link"));
    expect(document.activeElement).toBe(
      screen.getByRole("checkbox", { name: /agreed to be quoted/ }),
    );
    fireEvent.click(
      screen.getByRole("checkbox", { name: /agreed to be quoted/ }),
    );
    next();
    expect(heading().textContent).toBe("Brand Style");
  });

  it("says in words when the years are not a whole number", () => {
    atProof();
    type(/^Years trading/, "twelve");
    next();
    expect(screen.getByRole("alert").textContent).toContain(
      "whole number of years",
    );
    expect(heading().textContent).toBe("Proof and Photos");
  });

  it("shows saved proof, reviews word for word, and keeps a review typed with line breaks", () => {
    atProof(proofFixture);
    expect(
      (
        screen.getByLabelText(
          /^What makes you different/,
        ) as HTMLTextAreaElement
      ).value,
    ).toBe("We mill our own flour every week.");
    expect(
      (screen.getByLabelText(/^Years trading/) as HTMLInputElement).value,
    ).toBe("12");
    expect(
      (screen.getByLabelText(/^Review 1 quote/) as HTMLTextAreaElement).value,
    ).toBe("The best sourdough in Bristol.\nWorth the queue.");
    expect(
      (screen.getByLabelText(/^Review 2 name/) as HTMLInputElement).value,
    ).toBe("Priya N.");
    expect(
      screen
        .getByRole("checkbox", { name: /agreed to be quoted/ })
        .getAttribute("aria-checked"),
    ).toBe("true");
  });
});

describe("the step in the answers and the review", () => {
  it("gives no proof in the answers when nothing was typed", () => {
    const { onComplete } = atProof();
    next();
    next();
    click("Finish Questionnaire");
    expect(onComplete.mock.calls[0]?.[0]).not.toHaveProperty("proof");
  });

  it("gives the typed proof, reviews unchanged, and the review step shows it", () => {
    const { onComplete } = atProof();
    type(/^What makes you different/, "  We bake at night.  ");
    type(/^Years trading/, "5");
    click("Add a Review");
    type(/^Review 1 quote/, "  Best  bread.\nEver.  ");
    type(/^Review 1 name/, "Jo");
    type(/^Review 1 role/, "Neighbour");
    fireEvent.click(
      screen.getByRole("checkbox", { name: /agreed to be quoted/ }),
    );
    next();
    next();
    expect(heading().textContent).toBe("Review");
    const proof = screen
      .getByRole("heading", { name: "Proof and Photos" })
      .closest("section");
    expect(proof?.textContent).toContain("We bake at night.");
    expect(proof?.textContent).toContain("5");
    expect(proof?.textContent).toContain("Best  bread.\nEver.");
    expect(proof?.textContent).toContain("Jo");
    expect(proof?.textContent).toContain("Neighbour");
    click("Finish Questionnaire");
    expect(onComplete.mock.calls[0]?.[0].proof).toEqual({
      difference: "We bake at night.",
      yearsTrading: 5,
      reviews: [
        { quote: "Best  bread.\nEver.", name: "Jo", role: "Neighbour" },
      ],
      reviewsAgreed: true,
    });
  });

  it("the review step shows 'Not provided' for an empty proof and Edit goes back to the step", () => {
    atProof();
    next();
    next();
    const proof = screen
      .getByRole("heading", { name: "Proof and Photos" })
      .closest("section");
    expect(proof?.textContent).toContain("Not provided");
    fireEvent.click(
      within(proof as HTMLElement).getByRole("button", { name: /Edit/ }),
    );
    expect(heading().textContent).toBe("Proof and Photos");
  });
});

describe("the step has no accessibility problems", () => {
  it("empty, with reviews, with errors, and on the review", async () => {
    const empty = atProof();
    await expectNoA11yViolations(empty.container);
    empty.unmount();

    const filled = atProof(proofFixture);
    await expectNoA11yViolations(filled.container);
    filled.unmount();

    const broken = atProof();
    click("Add a Review");
    type(/^Review 1 quote/, "Only a quote");
    type(/^Years trading/, "abc");
    next();
    await expectNoA11yViolations(broken.container);
    broken.unmount();

    const review = atProof(proofFixture);
    next();
    next();
    await expectNoA11yViolations(review.container);
  });
});
