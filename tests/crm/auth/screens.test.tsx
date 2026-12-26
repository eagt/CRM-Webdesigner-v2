import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { FormState, InviteState } from "@/crm/auth/actions";
import { AuthPage } from "@/crm/auth/AuthPage";
import { InviteForm, INVITE_PROBLEM } from "@/crm/auth/InviteForm";
import { SetPasswordForm } from "@/crm/auth/SetPasswordForm";
import { SignInForm } from "@/crm/auth/SignInForm";
import { authStrings as t } from "@/crm/auth/strings";
import { expectNoA11yViolations } from "../../helpers/axe";

// P5.1: the sign-in, set-password and invitation screens: what they show,
// that they hand the server only what was typed, and that axe finds nothing.
// UI4.1: they are drawn with the shadcn components (Field, Input, Select,
// Button, Alert), their words come from `strings.ts`, and the behaviour above
// is unchanged.

async function submit(label: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: label }));
  });
}

const slot = (element: Element | null | undefined) =>
  element instanceof HTMLElement ? element.dataset.slot : undefined;

/** The form's data as the server action would receive it. */
const formData = (container: HTMLElement) =>
  new FormData(container.querySelector("form")!);

/** The second argument of an action mock's first call: the submitted form. */
const sent = (mock: { mock: { calls: unknown[][] } }) =>
  mock.mock.calls[0][1] as FormData;

/** Open a shadcn Select by its label and choose an option by its text. */
async function choose(label: string, option: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("combobox", { name: label }));
  });
  // The listbox is in a popup jsdom treats as hidden; find it anyway.
  const item = screen
    .getAllByRole("option", { hidden: true })
    .find((node) => node.textContent === option);
  expect(item, `option "${option}"`).toBeTruthy();
  await act(async () => {
    fireEvent.click(item!);
  });
}

describe("AuthPage", () => {
  it("draws the page's main, its one h1 and the intro with tokens", () => {
    render(
      <AuthPage title="Sign in" intro="Use your account.">
        <p>form</p>
      </AuthPage>,
    );
    expect(screen.getByRole("main").id).toBe("main");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByText("Use your account.").className).toContain(
      "text-muted-foreground",
    );
  });
});

describe("SignInForm", () => {
  it("is accessible, labelled, and asks for the right autocomplete", async () => {
    const { container } = render(<SignInForm next="/account" />);
    expect(
      screen.getByLabelText(t.signIn.email).getAttribute("autocomplete"),
    ).toBe("username");
    expect(
      screen.getByLabelText(t.signIn.password).getAttribute("autocomplete"),
    ).toBe("current-password");
    await expectNoA11yViolations(container);
  });

  it("uses the shadcn Field, Input and Button", () => {
    render(<SignInForm next="/account" />);
    const email = screen.getByLabelText(t.signIn.email);
    expect(slot(email)).toBe("input");
    expect(email.closest("[data-slot='field']")).toBeTruthy();
    expect(slot(screen.getByLabelText(t.signIn.password))).toBe("input");
    const button = screen.getByRole("button", { name: t.signIn.submit });
    expect(slot(button)).toBe("button");
    expect(button.getAttribute("type")).toBe("submit");
  });

  it("carries `next` as a hidden field and sends what was typed", async () => {
    const action = vi.fn(async (_p: FormState, data: FormData) => ({
      error: null,
      email: String(data.get("email")),
    }));
    render(<SignInForm next="/questionnaire" action={action} />);
    fireEvent.change(screen.getByLabelText(t.signIn.email), {
      target: { value: "a@x.test" },
    });
    fireEvent.change(screen.getByLabelText(t.signIn.password), {
      target: { value: "secret-password" },
    });
    await submit(t.signIn.submit);
    const data = sent(action);
    expect(data.get("email")).toBe("a@x.test");
    expect(data.get("password")).toBe("secret-password");
    expect(data.get("next")).toBe("/questionnaire");
  });

  it("shows a refusal in a destructive Alert, keeps the email, and is still accessible", async () => {
    const action = async () => ({
      error: "The email or the password is not right.",
      email: "a@x.test",
    });
    const { container } = render(
      <SignInForm next="/account" action={action} />,
    );
    await submit(t.signIn.submit);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("The email or the password is not right.");
    expect(slot(alert)).toBe("alert");
    expect(alert.className).toContain("text-destructive");
    expect(
      (screen.getByLabelText(t.signIn.email) as HTMLInputElement).value,
    ).toBe("a@x.test");
    await expectNoA11yViolations(container);
  });

  it("shows a notice as a status Alert before anything is typed", async () => {
    const { container } = render(
      <SignInForm next="/account" notice="That link did not work." />,
    );
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("That link did not work.");
    expect(slot(status)).toBe("alert");
    expect(screen.queryByRole("alert")).toBeNull();
    await expectNoA11yViolations(container);
  });
});

describe("SetPasswordForm", () => {
  it("is accessible and says how long a password must be", async () => {
    const { container } = render(<SetPasswordForm />);
    const hint = screen.getByText(/10 to 72 characters/);
    expect(slot(hint)).toBe("field-description");
    const password = screen.getByLabelText(t.setPassword.password);
    expect(password.getAttribute("autocomplete")).toBe("new-password");
    expect(password.getAttribute("aria-describedby")).toBe(hint.id);
    expect(slot(password)).toBe("input");
    expect(slot(screen.getByLabelText(t.setPassword.confirm))).toBe("input");
    await expectNoA11yViolations(container);
  });

  it("carries `next` and sends both passwords", async () => {
    const action = vi.fn<(p: FormState, d: FormData) => Promise<FormState>>(
      async () => ({
        error: null,
      }),
    );
    render(
      <SetPasswordForm next="/companies/x/questionnaire" action={action} />,
    );
    fireEvent.change(screen.getByLabelText(t.setPassword.password), {
      target: { value: "a long password" },
    });
    fireEvent.change(screen.getByLabelText(t.setPassword.confirm), {
      target: { value: "a long password" },
    });
    await submit(t.setPassword.submit);
    const data = sent(action);
    expect(data.get("password")).toBe("a long password");
    expect(data.get("confirm")).toBe("a long password");
    expect(data.get("next")).toBe("/companies/x/questionnaire");
  });

  it("shows what the server says, in a destructive Alert", async () => {
    const action = async () => ({ error: "Use at least 10 characters." });
    const { container } = render(<SetPasswordForm action={action} />);
    await submit(t.setPassword.submit);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("Use at least 10 characters.");
    expect(slot(alert)).toBe("alert");
    await expectNoA11yViolations(container);
  });
});

describe("InviteForm", () => {
  const link = (outcome: InviteState["outcome"]) => async () => ({ outcome });
  const companies = [
    { id: "11111111-1111-4111-8111-111111111111", name: "Client company" },
  ];
  const noOutcome = () =>
    vi.fn<(p: InviteState, d: FormData) => Promise<InviteState>>(async () => ({
      outcome: null,
    }));

  it("is accessible, offers the three roles on a Select, and starts on Team member", async () => {
    const { container } = render(<InviteForm />);
    const role = screen.getByRole("combobox", { name: t.invite.role });
    expect(slot(role)).toBe("select-trigger");
    expect(role.textContent).toBe(t.invite.roles.team);
    expect(formData(container).get("role")).toBe("team");
    await expectNoA11yViolations(container);
    await act(async () => {
      fireEvent.click(role);
    });
    expect(
      screen
        .getAllByRole("option", { hidden: true })
        .map((option) => option.textContent),
    ).toEqual([
      t.invite.roles.team,
      t.invite.roles.client,
      t.invite.roles.admin,
    ]);
  });

  it("sends the chosen role", async () => {
    const action = noOutcome();
    render(<InviteForm action={action} />);
    fireEvent.change(screen.getByLabelText(t.invite.email), {
      target: { value: "n@x.test" },
    });
    await choose(t.invite.role, t.invite.roles.admin);
    await submit(t.invite.submit);
    const data = sent(action);
    expect(data.get("email")).toBe("n@x.test");
    expect(data.get("role")).toBe("admin");
  });

  it("asks for a company only for a client, explains it, and sends it", async () => {
    const action = noOutcome();
    const { container } = render(
      <InviteForm action={action} companies={companies} />,
    );
    expect(
      screen.queryByRole("combobox", { name: t.invite.company }),
    ).toBeNull();
    await choose(t.invite.role, t.invite.roles.client);
    const company = screen.getByRole("combobox", { name: t.invite.company });
    expect(company.textContent).toBe(t.invite.noCompany);
    const hint = document.getElementById(
      company.getAttribute("aria-describedby") ?? "",
    );
    expect(hint?.textContent).toBe(t.invite.companyHint);
    expect(slot(hint)).toBe("field-description");
    expect(formData(container).get("companyId") ?? "").toBe("");
    await expectNoA11yViolations(container);

    await choose(t.invite.company, "Client company");
    await submit(t.invite.submit);
    const data = sent(action);
    expect(data.get("role")).toBe("client");
    expect(data.get("companyId")).toBe(companies[0].id);
  });

  it("shows the link to pass on in a status Alert, says no email was sent, and is accessible", async () => {
    const { container } = render(
      <InviteForm
        action={link({
          ok: true,
          email: "n@x.test",
          role: "client",
          path: "/auth/accept?token_hash=abc&type=invite",
        })}
      />,
    );
    await submit(t.invite.submit);
    const status = screen.getByRole("status");
    expect(slot(status)).toBe("alert");
    expect(status.textContent).toContain("Invitation ready for n@x.test.");
    expect(status.textContent).toContain("No email was sent");
    const input = screen.getByLabelText(t.invite.link) as HTMLInputElement;
    expect(slot(input)).toBe("input");
    expect(input.readOnly).toBe(true);
    expect(input.value).toBe(
      `${window.location.origin}/auth/accept?token_hash=abc&type=invite`,
    );
    expect(slot(screen.getByRole("button", { name: t.invite.copy }))).toBe(
      "button",
    );
    await expectNoA11yViolations(container);
  });

  it("copies the link", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(
      <InviteForm
        action={link({ ok: true, email: "n@x.test", role: "team", path: "/p" })}
      />,
    );
    await submit(t.invite.submit);
    await submit(t.invite.copy);
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/p`);
    expect(screen.getByRole("button", { name: t.invite.copied })).toBeTruthy();
  });

  it.each(Object.entries(INVITE_PROBLEM))(
    "says what went wrong for %s, in a destructive Alert",
    async (code, message) => {
      render(
        <InviteForm
          action={link({
            ok: false,
            code: code as keyof typeof INVITE_PROBLEM,
          })}
        />,
      );
      await submit(t.invite.submit);
      const alert = screen.getByRole("alert");
      expect(alert.textContent).toBe(message);
      expect(slot(alert)).toBe("alert");
      expect(screen.queryByLabelText(t.invite.link)).toBeNull();
    },
  );
});

describe("auth strings", () => {
  it("keep the button labels people and the e2e tests know", () => {
    expect(t.signIn.submit).toBe("Sign In");
    expect(t.setPassword.submit).toBe("Save Password");
    expect(t.invite.submit).toBe("Make Invitation Link");
    expect(t.invite.copy).toBe("Copy the Link");
    expect(t.password.show).toBe("Show Password");
    expect(t.password.hide).toBe("Hide Password");
  });
});
