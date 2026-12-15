import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { answersToDraft } from "@/crm/questionnaire/draft";
import { Questionnaire } from "@/crm/questionnaire/Questionnaire";
import { questionnaireAnswersSchema, TEMPLATES } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import bakery from "../fixtures/questionnaire/bakery.json";

// P10.2: the look is picked on the brand step, before the site is written.

const full = () => answersToDraft(questionnaireAnswersSchema.parse(bakery));
const next = () =>
  fireEvent.click(
    screen.getByRole("button", { name: /^(Next|Review Answers)$/ }),
  );

function onBrandStep() {
  const onComplete = vi.fn();
  render(<Questionnaire onComplete={onComplete} initialDraft={full()} />);
  for (let i = 0; i < 5; i += 1) next();
  return onComplete;
}

const group = () => screen.getByRole("group", { name: /which look/i });

describe("the template picker on the brand step", () => {
  it("lists every template with its description, the default chosen", () => {
    onBrandStep();
    const radios = within(group()).getAllByRole("radio");
    expect(
      radios.map((r) => (r as HTMLInputElement).labels?.[0]?.textContent),
    ).toEqual(TEMPLATES.map((t) => expect.stringContaining(t.name)));
    for (const template of TEMPLATES) {
      expect(within(group()).getByText(template.description)).toBeTruthy();
    }
    expect(
      (
        within(group()).getByRole("radio", {
          name: /Essential/,
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);
  });

  it("puts the picked template in the answers", () => {
    const onComplete = onBrandStep();
    fireEvent.click(within(group()).getByRole("radio", { name: /Heritage/ }));
    next(); // review
    fireEvent.click(
      screen.getByRole("button", { name: /Write My Site|Save|Finish|Submit/i }),
    );
    expect(onComplete.mock.calls[0]?.[0].brand.template).toBe("heritage");
  });

  it("leaves the default out of the answers", () => {
    const onComplete = onBrandStep();
    next();
    fireEvent.click(
      screen.getByRole("button", { name: /Write My Site|Save|Finish|Submit/i }),
    );
    expect(onComplete.mock.calls[0]?.[0].brand).not.toHaveProperty("template");
  });

  it("shows the look on the review", () => {
    onBrandStep();
    fireEvent.click(within(group()).getByRole("radio", { name: /Quiet/ }));
    next();
    expect(screen.getByText("Look").nextElementSibling?.textContent).toBe(
      "Quiet",
    );
  });

  it("has no accessibility violations", async () => {
    const { container } = render(
      <Questionnaire onComplete={vi.fn()} initialDraft={full()} />,
    );
    for (let i = 0; i < 5; i += 1) next();
    await expectNoA11yViolations(container);
  });
});
