import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { FormState, InviteState } from "@/crm/auth/actions";
import { InviteForm, INVITE_PROBLEM } from "@/crm/auth/InviteForm";
import { SetPasswordForm } from "@/crm/auth/SetPasswordForm";
import { SignInForm } from "@/crm/auth/SignInForm";
import { expectNoA11yViolations } from "../../helpers/axe";

// P5.1: the sign-in, set-password and invitation screens: what they show,
// that they hand the server only what was typed, and that axe finds nothing.

async function submit(label: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: label }));
  });
}

describe("SignInForm", () => {
  it("is accessible, labelled, and asks for the right autocomplete", async () => {
    const { container } = render(<SignInForm next="/account" />);
    expect(screen.getByLabelText("Email").getAttribute("autocomplete")).toBe(
      "username",
    );
    expect(screen.getByLabelText("Password").getAttribute("autocomplete")).toBe(
      "current-password",
    );
    await expectNoA11yViolations(container);
  });

  it("carries `next` as a hidden field and sends what was typed", async () => {
    const action = vi.fn(async (_p: FormState, data: FormData) => ({
      error: null,
      email: String(data.get("email")),
    }));
    render(<SignInForm next="/questionnaire" action={action} />);
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "a@x.test" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "secret-password" },
    });
    await submit("Sign in");
    const data = action.mock.calls[0][1];
    expect(data.get("email")).toBe("a@x.test");
    expect(data.get("password")).toBe("secret-password");
    expect(data.get("next")).toBe("/questionnaire");
  });

  it("shows a refusal in an alert, keeps the email, and is still accessible", async () => {
    const action = async () => ({
      error: "The email or the password is not right.",
      email: "a@x.test",
    });
    const { container } = render(
      <SignInForm next="/account" action={action} />,
    );
    await submit("Sign in");
    expect(screen.getByRole("alert").textContent).toBe(
      "The email or the password is not right.",
    );
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe(
      "a@x.test",
    );
    await expectNoA11yViolations(container);
  });

  it("shows a notice as a status before anything is typed", () => {
    render(<SignInForm next="/account" notice="That link did not work." />);
    expect(screen.getByRole("status").textContent).toBe(
      "That link did not work.",
    );
  });
});

describe("SetPasswordForm", () => {
  it("is accessible and says how long a password must be", async () => {
    const { container } = render(<SetPasswordForm />);
    expect(screen.getByText(/10 to 72 characters/)).toBeTruthy();
    expect(
      screen.getByLabelText("New password").getAttribute("autocomplete"),
    ).toBe("new-password");
    await expectNoA11yViolations(container);
  });

  it("shows what the server says, in an alert", async () => {
    const action = async () => ({ error: "Use at least 10 characters." });
    const { container } = render(<SetPasswordForm action={action} />);
    await submit("Save password");
    expect(screen.getByRole("alert").textContent).toBe(
      "Use at least 10 characters.",
    );
    await expectNoA11yViolations(container);
  });
});

describe("InviteForm", () => {
  const link = (outcome: InviteState["outcome"]) => async () => ({ outcome });

  it("is accessible and offers the three roles", async () => {
    const { container } = render(<InviteForm />);
    const roles = [...screen.getByLabelText("Role").querySelectorAll("option")];
    expect(roles.map((option) => option.value)).toEqual([
      "team",
      "client",
      "admin",
    ]);
    await expectNoA11yViolations(container);
  });

  it("shows the link to pass on, says no email was sent, and is accessible", async () => {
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
    await submit("Make invitation link");
    expect(screen.getByRole("status").textContent).toContain(
      "Invitation ready for n@x.test.",
    );
    expect(screen.getByRole("status").textContent).toContain(
      "No email was sent",
    );
    expect(
      (screen.getByLabelText("Invitation link") as HTMLInputElement).value,
    ).toBe(`${window.location.origin}/auth/accept?token_hash=abc&type=invite`);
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
    await submit("Make invitation link");
    await submit("Copy the link");
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/p`);
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it.each(Object.entries(INVITE_PROBLEM))(
    "says what went wrong for %s",
    async (code, message) => {
      render(
        <InviteForm
          action={link({
            ok: false,
            code: code as keyof typeof INVITE_PROBLEM,
          })}
        />,
      );
      await submit("Make invitation link");
      expect(screen.getByRole("alert").textContent).toBe(message);
      expect(screen.queryByLabelText("Invitation link")).toBeNull();
    },
  );
});
