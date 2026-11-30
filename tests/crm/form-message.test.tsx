import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { FormMessage, type FormMessageState } from "@/crm/review/FormMessage";
import { expectNoA11yViolations } from "../helpers/axe";

// The result line under the notes and comment forms: a success closes by
// itself after 5 seconds, both kinds have a close button.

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
    fireEvent.click(screen.getByRole("button", { name: "Close message" }));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps an error until it is closed, and is accessible", async () => {
    const { container } = render(
      <Host initial={{ kind: "error", text: "Failed.", id: 1 }} />,
    );
    act(() => void vi.advanceTimersByTime(60_000));
    expect(screen.getByRole("alert").textContent).toContain("Failed.");
    vi.useRealTimers();
    await expectNoA11yViolations(container);
  });
});
