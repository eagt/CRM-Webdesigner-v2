import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { turnstileSiteKey } from "@/crm/auth/env";
import { SignInForm } from "@/crm/auth/SignInForm";
import type { FormState } from "@/crm/auth/actions";
import { CHECK_NOT_LOADED } from "@/crm/auth/turnstile-messages";
import { expectNoA11yViolations } from "../../helpers/axe";

// P5.11: the Turnstile field on the sign-in form. Cloudflare's script is
// replaced by a fake `window.turnstile`, so nothing here reaches the network.

type Options = {
  sitekey: string;
  callback: (token: string) => void;
  "expired-callback": () => void;
  "error-callback": () => void;
};

const fake = {
  options: null as Options | null,
  render: vi.fn((_container: HTMLElement, options: Options) => {
    fake.options = options;
    return "widget-1";
  }),
  reset: vi.fn(),
  remove: vi.fn(),
};

beforeEach(() => {
  fake.options = null;
  fake.render.mockClear();
  fake.reset.mockClear();
  fake.remove.mockClear();
  window.turnstile = fake;
});
afterEach(() => {
  delete window.turnstile;
});

const settle = () => act(async () => {});
const hidden = (container: HTMLElement) =>
  container.querySelector<HTMLInputElement>('input[name="captchaToken"]');

describe("turnstileSiteKey", () => {
  it("is the key when set, and null when unset or empty", () => {
    expect(turnstileSiteKey({ TURNSTILE_SITE_KEY: "0x4AAA" })).toBe("0x4AAA");
    expect(turnstileSiteKey({})).toBeNull();
    expect(turnstileSiteKey({ TURNSTILE_SITE_KEY: "" })).toBeNull();
  });
});

describe("SignInForm with a Turnstile site key", () => {
  it("shows no check and no token field without a site key", async () => {
    const { container } = render(<SignInForm next="/account" />);
    await settle();
    expect(fake.render).not.toHaveBeenCalled();
    expect(hidden(container)).toBeNull();
  });

  it("renders the widget with the site key and sends the token it gives", async () => {
    const action = vi.fn(async (...args: [FormState, FormData]) => ({
      error: null,
      email: String(args[1].get("email")),
    }));
    const { container } = render(
      <SignInForm next="/account" captchaSiteKey="site-key" action={action} />,
    );
    await settle();
    expect(fake.render).toHaveBeenCalledTimes(1);
    expect(fake.options?.sitekey).toBe("site-key");
    expect(hidden(container)?.value).toBe("");

    act(() => fake.options?.callback("tok-1"));
    expect(hidden(container)?.value).toBe("tok-1");

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "a@x.test" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "secret-password" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    });
    expect(action.mock.calls[0][1].get("captchaToken")).toBe("tok-1");
  });

  it("starts a new check after an attempt, because the token is used up", async () => {
    const action = async () => ({
      error: "The email or the password is not right.",
    });
    const { container } = render(
      <SignInForm next="/account" captchaSiteKey="site-key" action={action} />,
    );
    await settle();
    act(() => fake.options?.callback("tok-1"));
    expect(fake.reset).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    });
    expect(fake.reset).toHaveBeenCalledWith("widget-1");
    expect(hidden(container)?.value).toBe("");
  });

  it("clears the token when it expires", async () => {
    const { container } = render(
      <SignInForm next="/account" captchaSiteKey="site-key" />,
    );
    await settle();
    act(() => fake.options?.callback("tok-1"));
    act(() => fake.options?.["expired-callback"]());
    expect(hidden(container)?.value).toBe("");
  });

  it("says so, in an alert, when the check errors or its script cannot load", async () => {
    const { unmount } = render(
      <SignInForm next="/account" captchaSiteKey="site-key" />,
    );
    await settle();
    act(() => fake.options?.["error-callback"]());
    expect(screen.getByRole("alert").textContent).toBe(CHECK_NOT_LOADED);
    // UI4.1: a destructive shadcn Alert.
    expect(screen.getByRole("alert").dataset.slot).toBe("alert");
    unmount();

    delete window.turnstile;
    vi.spyOn(document.head, "appendChild").mockImplementation((node) => {
      queueMicrotask(() =>
        (node as HTMLScriptElement).onerror?.(new Event("error")),
      );
      return node;
    });
    render(<SignInForm next="/account" captchaSiteKey="site-key" />);
    await settle();
    expect(screen.getByRole("alert").textContent).toBe(CHECK_NOT_LOADED);
    vi.restoreAllMocks();
  });

  it("removes the widget when the form goes away", async () => {
    const { unmount } = render(
      <SignInForm next="/account" captchaSiteKey="site-key" />,
    );
    await settle();
    unmount();
    expect(fake.remove).toHaveBeenCalledWith("widget-1");
  });

  it("is accessible with the check in place", async () => {
    const { container } = render(
      <SignInForm next="/account" captchaSiteKey="site-key" />,
    );
    await settle();
    await expectNoA11yViolations(container);
  });
});
