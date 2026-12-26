import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendTestEmailAction } from "@/crm/admin/actions";
import { IDLE, NOT_ADMIN, type AdminFormState } from "@/crm/admin/form-state";
import { TestEmailForm } from "@/crm/admin/TestEmailForm";
import { renderTestEmail } from "@/crm/email/templates";
import { expectNoA11yViolations } from "../helpers/axe";

// P6.5b: the admin "send test email" action and button. No network: the
// sender, the settings and the outbox are mocked.

const mocks = vi.hoisted(() => ({
  resolveAdminContext: vi.fn(),
  getOrganisationSettings: vi.fn(),
  drainOutbox: vi.fn(),
  send: vi.fn(),
  getUserById: vi.fn(),
  env: { EMAIL_PROVIDER: "smtp" as string | undefined },
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/crm/admin/context", () => ({
  resolveAdminContext: mocks.resolveAdminContext,
}));
vi.mock("@/crm/organisation-settings-repository", () => ({
  getOrganisationSettings: mocks.getOrganisationSettings,
}));
vi.mock("@/crm/email/outbox", () => ({ drainOutbox: mocks.drainOutbox }));
vi.mock("@/crm/email/registry", () => ({
  senderFromEnv: () => {
    const p = mocks.env.EMAIL_PROVIDER;
    if (!p) return { ok: false, reason: "off", message: "x" };
    if (p === "bad") return { ok: false, reason: "invalid", message: "x" };
    return { ok: true, sender: { name: "smtp", send: mocks.send } };
  },
}));

const SETTINGS = {
  agencyName: "Solart",
  emailSenderName: "Solart",
  emailSenderAddress: "notifications@solartltd.uk",
  supportEmail: null,
};
const DRAINED = { sent: 2, retry: 1, failed: 0 };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.env.EMAIL_PROVIDER = "smtp";
  mocks.getUserById.mockResolvedValue({
    data: { user: { email: "boss@example.com" } },
  });
  mocks.resolveAdminContext.mockResolvedValue({
    db: { auth: { admin: { getUserById: mocks.getUserById } } },
    organisationId: "org",
    adminId: "boss",
  });
  mocks.getOrganisationSettings.mockResolvedValue(SETTINGS);
  mocks.drainOutbox.mockResolvedValue(DRAINED);
  mocks.send.mockResolvedValue({ ok: true, messageId: "m1" });
});

const run = () => sendTestEmailAction(IDLE, new FormData());

describe("sendTestEmailAction", () => {
  it("refuses anyone who is not an administrator, and sends nothing", async () => {
    mocks.resolveAdminContext.mockResolvedValue(null);
    expect(await run()).toEqual({
      status: "error",
      message: NOT_ADMIN,
      issues: [],
    });
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.drainOutbox).not.toHaveBeenCalled();
  });

  it("sends to the admin's own address from the organisation's sender, then drains once", async () => {
    const state = await run();
    expect(state.status).toBe("saved");
    expect(state.message).toMatch(/sent to your address/);
    expect(state.message).toMatch(/2 sent, 1 to retry, 0 failed/);
    expect(mocks.send).toHaveBeenCalledTimes(1);
    const message = mocks.send.mock.calls[0][0];
    expect(message.to).toBe("boss@example.com");
    expect(message.from).toEqual({
      name: "Solart",
      address: "notifications@solartltd.uk",
    });
    expect(message.subject).toBe("Test email from Solart");
    expect(mocks.drainOutbox).toHaveBeenCalledTimes(1);
  });

  it("says email is off, and sends nothing", async () => {
    mocks.env.EMAIL_PROVIDER = undefined;
    const state = await run();
    expect(state.status).toBe("error");
    expect(state.message).toMatch(/switched off/);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("says the configuration is invalid", async () => {
    mocks.env.EMAIL_PROVIDER = "bad";
    const state = await run();
    expect(state.message).toMatch(/not valid/);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("says when the organisation has no sender address", async () => {
    mocks.getOrganisationSettings.mockResolvedValue({
      ...SETTINGS,
      emailSenderAddress: null,
    });
    const state = await run();
    expect(state.message).toMatch(/no sender address/);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("says when the admin has no address", async () => {
    mocks.getUserById.mockResolvedValue({ data: { user: { email: null } } });
    const state = await run();
    expect(state.message).toMatch(/no email address/);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("reports a failed send without the provider's error or any secret", async () => {
    mocks.send.mockResolvedValue({
      ok: false,
      retryable: true,
      error: "auth failed for user SECRET-USER pass SECRET-PASS",
    });
    const state = await run();
    expect(state.status).toBe("error");
    expect(state.message).toMatch(/could not be sent/);
    expect(JSON.stringify(state)).not.toMatch(/SECRET/);
    expect(mocks.drainOutbox).toHaveBeenCalledTimes(1);
  });

  it("shows the adapter's short code and status when that is all it holds", async () => {
    mocks.send.mockResolvedValue({
      ok: false,
      retryable: true,
      error: "SMTP EAUTH 535",
    });
    const state = await run();
    expect(state.message).toMatch(/could not be sent \(SMTP EAUTH 535\)/);
  });

  it("reports a failure when something throws, without the raw error", async () => {
    mocks.getOrganisationSettings.mockRejectedValue(new Error("db password"));
    const state = await run();
    expect(state.message).toMatch(/could not be sent/);
    expect(JSON.stringify(state)).not.toMatch(/password/);
  });
});

describe("renderTestEmail", () => {
  it("escapes the agency name and keeps the subject on one line", () => {
    const out = renderTestEmail({
      agencyName: "A<b>\nB",
      logoUrl: null,
      supportEmail: null,
    });
    expect(out.html).not.toContain("<b>");
    expect(out.subject).toBe("Test email from A<b> B");
  });
});

describe("TestEmailForm", () => {
  const slot = (element: Element | null | undefined) =>
    element instanceof HTMLElement ? element.dataset.slot : undefined;

  it("is accessible, shows the message, and calls the action on submit", async () => {
    const action = vi.fn(async (): Promise<AdminFormState> => ({
      status: "saved",
      message: "The test email was sent to your address.",
      issues: [],
    }));
    const { container } = render(<TestEmailForm action={action} />);
    await expectNoA11yViolations(container);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send Test Email" }));
    });
    expect(action).toHaveBeenCalledTimes(1);
    const status = screen.getByRole("status");
    expect(status.textContent).toMatch(/was sent/);
    expect(slot(status)).toBe("alert");
    await expectNoA11yViolations(container);
  });

  it("shows a failure as an alert", async () => {
    const action = vi.fn(async (): Promise<AdminFormState> => ({
      status: "error",
      message: "Email is switched off.",
      issues: [],
    }));
    render(<TestEmailForm action={action} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send Test Email" }));
    });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toMatch(/switched off/);
    expect(slot(alert)).toBe("alert");
    expect(alert.className).toContain("text-destructive");
  });

  it("draws the hint and the button with the shadcn components, tokens only", () => {
    const { container } = render(<TestEmailForm action={vi.fn()} />);
    const hint = screen.getByText(/Sends a test email to your own address/);
    expect(slot(hint)).toBe("field-description");
    expect(slot(screen.getByRole("button", { name: "Send Test Email" }))).toBe(
      "button",
    );
    const old = [...container.querySelectorAll("[class]")].filter((node) =>
      /(^|\s)_?(form|hint|error|success|primaryButton)_[\w-]+/.test(
        node.getAttribute("class") ?? "",
      ),
    );
    expect(old).toEqual([]);
  });

  it("says it is sending while the action runs", async () => {
    let finish: (state: AdminFormState) => void = () => {};
    const action = vi.fn(
      () => new Promise<AdminFormState>((resolve) => (finish = resolve)),
    );
    render(<TestEmailForm action={action} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send Test Email" }));
    });
    const busy = screen.getByRole("button", { name: "Sending…" });
    expect(busy.hasAttribute("disabled")).toBe(true);
    await act(async () =>
      finish({ status: "saved", message: "ok", issues: [] }),
    );
  });
});
