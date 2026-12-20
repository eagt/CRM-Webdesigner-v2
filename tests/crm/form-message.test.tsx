import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { FormMessage, type FormMessageState } from "@/crm/review/FormMessage";
import { expectNoA11yViolations } from "../helpers/axe";

// The result line under the review forms: every kind (success, warning,
// error) closes by itself after 5 seconds and has a close button. Success is
// green, a warning yellow, an error red.

function Host({ initial }: { initial: FormMessageState }) {
  const [m, setM] = useState<FormMessageState | null>(initial);
  return <FormMessage message={m} onClose={() => setM(null)} />;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("FormMessage", () => {
  it("closes a success after 5 seconds, not before", () => {
    render(<Host initial={{ kind: "status", text: "Done.", id: 1 }} />);
    act(() => void vi.advanceTimersByTime(4900));
    expect(screen.getByRole("status")).toBeTruthy();
    act(() => void vi.advanceTimersByTime(200));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("closes with the close button", () => {
    render(<Host initial={{ kind: "status", text: "Done.", id: 1 }} />);
    fireEvent.click(screen.getByRole("button", { name: "Close Message" }));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("closes an error and a warning after 5 seconds too", () => {
    const { unmount } = render(
      <Host initial={{ kind: "error", text: "Failed.", id: 1 }} />,
    );
    act(() => void vi.advanceTimersByTime(4900));
    expect(screen.getByRole("alert")).toBeTruthy();
    act(() => void vi.advanceTimersByTime(200));
    expect(screen.queryByRole("alert")).toBeNull();
    unmount();
    render(<Host initial={{ kind: "warning", text: "Careful.", id: 2 }} />);
    expect(screen.getByRole("status").textContent).toContain("Careful.");
    act(() => void vi.advanceTimersByTime(5100));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("has a close button on every kind", () => {
    for (const kind of ["status", "warning", "error"] as const) {
      const { unmount } = render(<Host initial={{ kind, text: "x", id: 1 }} />);
      expect(
        screen.getByRole("button", { name: "Close Message" }),
      ).toBeTruthy();
      unmount();
    }
  });

  it("marks the tone: success green, warning yellow, error red", () => {
    for (const [kind, tone] of [
      ["status", "success"],
      ["warning", "warning"],
      ["error", "error"],
    ] as const) {
      const { container, unmount } = render(
        <Host initial={{ kind, text: "x", id: 1 }} />,
      );
      expect(container.firstElementChild?.getAttribute("data-tone")).toBe(tone);
      unmount();
    }
  });

  it("is accessible", async () => {
    const { container } = render(
      <Host initial={{ kind: "error", text: "Failed.", id: 1 }} />,
    );
    vi.useRealTimers();
    await expectNoA11yViolations(container);
  });
});
