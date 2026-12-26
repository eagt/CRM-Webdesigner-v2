import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AccountDetails, type AccountView } from "@/crm/auth/AccountDetails";
import { accountStrings as t } from "@/crm/auth/strings";
import { expectNoA11yViolations } from "../../helpers/axe";

// UI4.3: the account page (P5.1, P5.9) on the shadcn components: who is signed
// in, their role, a client's companies and the way to change the password.
// What it says and where its links go are unchanged.

const slot = (element: Element | null | undefined) =>
  element instanceof HTMLElement ? element.dataset.slot : undefined;

const view = (over: Partial<AccountView> = {}): AccountView => ({
  title: t.title,
  passwordSaved: false,
  email: "boss@example.com",
  roleText: t.roles.admin,
  companies: [],
  ...over,
});

const OLD = /(^|\s)_?(title|list|success|link|hint|page|wide)_[\w-]+/;

describe("the account words", () => {
  it("keep what the page always said", () => {
    expect(t.title).toBe("Your account");
    expect(t.passwordSaved).toBe("Your password is saved.");
    expect(t.noOrganisation).toBe(
      "No organisation yet. Ask an administrator to invite you.",
    );
    expect(t.roles).toEqual({
      admin: "Administrator",
      team: "Team member",
      client: "Client",
    });
    expect(t.changePassword).toBe("Change Your Password");
    expect(t.openQuestionnaire).toBe("Open the Questionnaire");
  });
});

describe("AccountDetails", () => {
  it("shows the email and the role under one h1, and is accessible", async () => {
    const { container } = render(<AccountDetails view={view()} />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Your account" }),
    ).toBeTruthy();
    const terms = [...container.querySelectorAll("dt")].map(
      (node) => node.textContent,
    );
    expect(terms).toEqual([t.email, t.role]);
    const details = [...container.querySelectorAll("dd")].map(
      (node) => node.textContent,
    );
    expect(details).toEqual(["boss@example.com", "Administrator"]);
    const old = [...container.querySelectorAll("[class]")].filter((node) =>
      OLD.test(node.getAttribute("class") ?? ""),
    );
    expect(old).toEqual([]);
    await expectNoA11yViolations(container);
  });

  it("draws the details in a Card", () => {
    const { container } = render(<AccountDetails view={view()} />);
    const card = container.querySelector("dl")?.closest("[data-slot=card]");
    expect(card).toBeTruthy();
  });

  it("says the password was saved in a status Alert, only after a change", async () => {
    const { container, rerender } = render(<AccountDetails view={view()} />);
    expect(screen.queryByRole("status")).toBeNull();
    rerender(<AccountDetails view={view({ passwordSaved: true })} />);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Your password is saved.");
    expect(slot(status)).toBe("alert");
    await expectNoA11yViolations(container);
  });

  it("says when the person has no organisation", () => {
    render(
      <AccountDetails
        view={view({ roleText: t.noOrganisation, email: t.noEmail })}
      />,
    );
    expect(screen.getByText(t.noOrganisation)).toBeTruthy();
    expect(screen.getByText(t.noEmail)).toBeTruthy();
  });

  it("links to the password page with a Button that is a real link", () => {
    render(<AccountDetails view={view()} />);
    const link = screen.getByRole("link", { name: t.changePassword });
    expect(link.getAttribute("href")).toBe("/auth/set-password");
    expect(slot(link)).toBe("button");
  });

  it("gives a client their company's name as the page title and a link to its questionnaire and sites", async () => {
    const { container } = render(
      <AccountDetails
        view={view({
          title: "Acme",
          roleText: t.roles.client,
          companies: [
            {
              id: "c1",
              name: "Acme",
              sites: [
                { id: "s1", label: "Site 1" },
                { id: "s2", label: "Site 2" },
              ],
            },
          ],
        })}
      />,
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Acme" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 2, name: t.companiesHeading }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Site 1" }).getAttribute("href"),
    ).toBe("/companies/c1?site=s1");
    expect(
      screen.getByRole("link", { name: "Site 2" }).getAttribute("href"),
    ).toBe("/companies/c1?site=s2");
    const questionnaire = screen.getByRole("link", {
      name: t.openQuestionnaire,
    });
    expect(questionnaire.getAttribute("href")).toBe(
      "/companies/c1/questionnaire",
    );
    expect(slot(questionnaire)).toBe("button");
    // One company: its name is the page title, not repeated in the list.
    expect(container.querySelector("li")?.textContent).not.toContain("Acme:");
    await expectNoA11yViolations(container);
  });

  it("names each company when a client has several", () => {
    render(
      <AccountDetails
        view={view({
          roleText: t.roles.client,
          companies: [
            { id: "c1", name: "Acme", sites: [] },
            {
              id: "c2",
              name: "Globex",
              sites: [{ id: "s9", label: "Site 1" }],
            },
          ],
        })}
      />,
    );
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain("Acme");
    expect(items[1].textContent).toContain("Globex");
    expect(
      screen.getAllByRole("link", { name: t.openQuestionnaire }),
    ).toHaveLength(2);
  });

  it("shows no company list to a person with none", () => {
    render(<AccountDetails view={view()} />);
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("lets a long company name and a long email wrap instead of overflowing", () => {
    const { container } = render(
      <AccountDetails
        view={view({
          email: "a-very-long-address@a-very-long-domain.example.com",
          companies: [
            {
              id: "c1",
              name: "A company with a very long name that must wrap",
              sites: [],
            },
            { id: "c2", name: "Other", sites: [] },
          ],
        })}
      />,
    );
    expect(container.querySelector("dd")?.className).toContain(
      "[overflow-wrap:anywhere]",
    );
    expect(container.querySelector("ul")?.className).toContain(
      "grid-cols-[minmax(0,1fr)]",
    );
  });
});
