import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Questionnaire } from "@/crm/questionnaire/Questionnaire";
import { expectNoA11yViolations } from "../helpers/axe";

describe("business details", () => {
  it("explains an unsafe social link accessibly", async () => {
    const { container } = render(<Questionnaire onComplete={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/^Business name/), {
      target: { value: "Example" },
    });
    fireEvent.change(screen.getByLabelText(/^What does the business do/), {
      target: { value: "Makes things" },
    });
    fireEvent.change(screen.getByLabelText(/^Contact email/), {
      target: { value: "a@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^Facebook/), {
      target: { value: "http://example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(
      screen.getAllByText(/Enter a valid https:\/\/ link/).length,
    ).toBeGreaterThan(0);
    await expectNoA11yViolations(container);
  });
  it("offers optional fields and is accessible", async () => {
    const { container } = render(<Questionnaire onComplete={vi.fn()} />);
    for (const label of [
      "Full address",
      "Opening hours",
      "Facebook",
      "Instagram",
      "Current website",
    ]) {
      expect(screen.getByLabelText(new RegExp(label))).toBeTruthy();
    }
    await expectNoA11yViolations(container);
  });
  it("asks for the full address before the town", () => {
    render(<Questionnaire onComplete={vi.fn()} />);
    const address = screen.getByLabelText(/^Full address/);
    const town = screen.getByLabelText(/^Where are you based/);
    expect(
      address.compareDocumentPosition(town) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
