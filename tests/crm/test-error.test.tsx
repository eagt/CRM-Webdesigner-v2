import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendTestErrorAction } from "@/crm/admin/actions";
import { IDLE, NOT_ADMIN, type AdminFormState } from "@/crm/admin/form-state";
import { TestErrorForm } from "@/crm/admin/TestErrorForm";
import { expectNoA11yViolations } from "../helpers/axe";

// X.2: the admin "send test error" action and button. No network: the
// reporter is mocked.

const mocks = vi.hoisted(() => ({
  resolveAdminContext: vi.fn(),
  reportError: vi.fn(),
  monitoringMode: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/crm/admin/context", () => ({
  resolveAdminContext: mocks.resolveAdminContext,
}));
vi.mock("@/monitoring", () => ({
  reportError: mocks.reportError,
  monitoringMode: mocks.monitoringMode,
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveAdminContext.mockResolvedValue({ adminId: "boss" });
  mocks.reportError.mockResolvedValue(undefined);
  mocks.monitoringMode.mockReturnValue("sentry");
});

const run = () => sendTestErrorAction(IDLE, new FormData());

describe("sendTestErrorAction", () => {
  it("refuses anyone who is not an administrator, and reports nothing", async () => {
    mocks.resolveAdminContext.mockResolvedValue(null);
    expect(await run()).toEqual({
      status: "error",
      message: NOT_ADMIN,
      issues: [],
    });
    expect(mocks.reportError).not.toHaveBeenCalled();
  });

  it("reports one fixed test error with a fixed label, and says it went to Sentry", async () => {
    const state = await run();
    expect(mocks.reportError).toHaveBeenCalledTimes(1);
    const [error, context] = mocks.reportError.mock.calls[0];
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("Test error from the admin page");
    expect(context).toEqual({ where: "admin:test-error" });
    expect(state.status).toBe("saved");
    expect(state.message).toMatch(/sent to Sentry/);
    expect(state.message).toMatch(/once a minute/);
  });

  it("says the error only reached the server log when no Sentry address is set", async () => {
    mocks.monitoringMode.mockReturnValue("log");
    const state = await run();
    expect(mocks.reportError).toHaveBeenCalledTimes(1);
    expect(state.status).toBe("saved");
    expect(state.message).toMatch(/server log only/);
    expect(state.message).toMatch(/SENTRY_DSN/);
  });
});

describe("TestErrorForm", () => {
  it("is accessible, shows the message, and calls the action on submit", async () => {
    const action = vi.fn(async (): Promise<AdminFormState> => ({
      status: "saved",
      message: "The test error was sent to Sentry.",
      issues: [],
    }));
    const { container } = render(<TestErrorForm action={action} />);
    await expectNoA11yViolations(container);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send Test Error" }));
    });
    expect(action).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toMatch(/sent to Sentry/);
    await expectNoA11yViolations(container);
  });

  it("shows a refusal as an alert", async () => {
    const action = vi.fn(async (): Promise<AdminFormState> => ({
      status: "error",
      message: NOT_ADMIN,
      issues: [],
    }));
    render(<TestErrorForm action={action} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send Test Error" }));
    });
    expect(screen.getByRole("alert").textContent).toBe(NOT_ADMIN);
  });
});
