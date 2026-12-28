import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CompanyHeader } from "@/crm/portal/CompanyHeader";

// P11.5: the link to the text-edit screen sits in the company header, only
// when the page says the person has something to do there.

const company = { id: "11111111-1111-4111-8111-111111111111", name: "Acme" };
afterEach(cleanup);

describe("CompanyHeader and the text-edit link", () => {
  it("has no link by default, for any role", () => {
    for (const role of ["admin", "team", "client"] as const) {
      render(<CompanyHeader company={company} role={role} />);
      expect(screen.queryByRole("link", { name: "Text Edits" })).toBeNull();
      cleanup();
    }
  });

  it("links to the company's text-edit screen when asked, for a client too", () => {
    for (const role of ["admin", "team", "client"] as const) {
      render(<CompanyHeader company={company} role={role} textEdits />);
      expect(
        screen.getByRole("link", { name: "Text Edits" }).getAttribute("href"),
      ).toBe(`/companies/${company.id}/text`);
      cleanup();
    }
  });

  it("does not give a client the team's buttons", () => {
    render(<CompanyHeader company={company} role="client" textEdits />);
    expect(screen.queryByRole("link", { name: "Import Site" })).toBeNull();
  });
});
