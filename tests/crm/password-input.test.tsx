import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PasswordInput } from "@/crm/auth/PasswordInput";
import { SignInForm } from "@/crm/auth/SignInForm";
import { authStrings } from "@/crm/auth/strings";
import { expectNoA11yViolations } from "../helpers/axe";

const t = authStrings.password;

describe("PasswordInput", () => {
  it("hides the password, shows it on request, and hides it again", async () => {
    const { container } = render(
      <>
        <label htmlFor="p">Password</label>
        <PasswordInput id="p" name="password" />
      </>,
    );
    const input = screen.getByLabelText("Password") as HTMLInputElement;
    expect(input.type).toBe("password");
    await expectNoA11yViolations(container);

    fireEvent.click(screen.getByRole("button", { name: t.show }));
    expect(input.type).toBe("text");
    const hide = screen.getByRole("button", { name: t.hide });
    expect(hide.getAttribute("aria-pressed")).toBe("true");
    await expectNoA11yViolations(container);

    fireEvent.click(hide);
    expect(input.type).toBe("password");
  });

  // UI4.1: the field is the shadcn Input and the eye is a shadcn icon Button.
  it("is a shadcn Input with a shadcn icon Button, at least 24px", () => {
    render(
      <>
        <label htmlFor="p">Password</label>
        <PasswordInput id="p" name="password" />
      </>,
    );
    expect(screen.getByLabelText("Password").dataset.slot).toBe("input");
    const eye = screen.getByRole("button", { name: t.show });
    expect(eye.dataset.slot).toBe("button");
    expect(eye.className).toMatch(/\bsize-(8|9|10)\b/);
    expect(eye.getAttribute("aria-pressed")).toBe("false");
  });

  it("is on the sign-in form, and the toggle does not submit it", () => {
    render(<SignInForm next="/" />);
    expect(
      screen.getByRole("button", { name: t.show }).getAttribute("type"),
    ).toBe("button");
  });
});
