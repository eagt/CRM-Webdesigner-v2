import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NoCompanyNotice } from "@/crm/generation/NoCompanyNotice";
import { expectNoA11yViolations } from "../helpers/axe";

// X.7: shown in place of the questionnaire and the import form.

describe("NoCompanyNotice", () => {
  it("sends an administrator or team member to create a company", async () => {
    const { container } = render(
      <main>
        <NoCompanyNotice code="no_company" />
      </main>,
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Create a company first" }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Create a Company" })
        .getAttribute("href"),
    ).toBe("/companies");
    await expectNoA11yViolations(container);
  });

  it("tells a client to ask an administrator, with no create link", async () => {
    const { container } = render(
      <main>
        <NoCompanyNotice code="no_company_client" />
      </main>,
    );
    expect(screen.getByText(/Ask an administrator/)).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
    await expectNoA11yViolations(container);
  });
});
