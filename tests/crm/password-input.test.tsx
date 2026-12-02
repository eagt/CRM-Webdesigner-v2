import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PasswordInput } from "@/crm/auth/PasswordInput";
import { SignInForm } from "@/crm/auth/SignInForm";
import { expectNoA11yViolations } from "../helpers/axe";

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

    fireEvent.click(screen.getByRole("button", { name: "Show Password" }));
    expect(input.type).toBe("text");
    const hide = screen.getByRole("button", { name: "Hide Password" });
    expect(hide.getAttribute("aria-pressed")).toBe("true");
    await expectNoA11yViolations(container);

    fireEvent.click(hide);
    expect(input.type).toBe("password");
  });

  it("is on the sign-in form, and the toggle does not submit it", () => {
    render(<SignInForm next="/" />);
    expect(screen.getByRole("button", { name: "Show Password" })).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: "Show Password" })
        .getAttribute("type"),
    ).toBe("button");
  });
});
