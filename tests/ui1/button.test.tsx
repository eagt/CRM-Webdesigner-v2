import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button } from "@/components/ui/button";
import { expectNoA11yViolations } from "../helpers/axe";

// UI1.4: the first shadcn component, added with the CLI (preset base ui-sdk).
// This is the smoke test that proves the setup: Vitest, jsdom, axe and the
// `@/components/ui` alias work with a UI SDK component. jsdom cannot paint, so
// colour contrast is measured in a browser (see the plan, UI1.4).

afterEach(cleanup);

describe("Button", () => {
  it("has an accessible name and is a native button", () => {
    render(<Button>Save Changes</Button>);
    const button = screen.getByRole("button", { name: "Save Changes" });
    expect(button.tagName).toBe("BUTTON");
    // A bare button must not submit a form it happens to sit in.
    expect(button.getAttribute("type")).toBe("button");
  });

  it("keeps data-slot, which the crm-restore layer relies on", () => {
    render(<Button>Save Changes</Button>);
    expect(
      screen.getByRole("button", { name: "Save Changes" }).dataset.slot,
    ).toBe("button");
  });

  it("calls onClick once per click", () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save Changes</Button>);
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("can be reached and left with the keyboard", () => {
    render(
      <div>
        <Button>First</Button>
        <Button>Second</Button>
      </div>,
    );
    const first = screen.getByRole("button", { name: "First" });
    const second = screen.getByRole("button", { name: "Second" });
    // jsdom has no tab key, so check what the browser's tab order reads: a
    // button is focusable and is not taken out of the order.
    expect(first.tabIndex).toBe(0);
    expect(second.tabIndex).toBe(0);
    first.focus();
    expect(document.activeElement).toBe(first);
    second.focus();
    expect(document.activeElement).toBe(second);
  });

  it("does not call onClick when disabled", () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Save Changes
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Save Changes" });
    expect(button.hasAttribute("disabled")).toBe(true);
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("passes axe in every variant and size, and when disabled", async () => {
    const variants = [
      "default",
      "outline",
      "secondary",
      "ghost",
      "destructive",
      "link",
    ] as const;
    const sizes = [
      "default",
      "xs",
      "sm",
      "lg",
      "icon",
      "icon-xs",
      "icon-sm",
      "icon-lg",
    ] as const;
    const { container } = render(
      <div>
        {variants.flatMap((variant) =>
          sizes.map((size) => (
            <Button
              key={`${variant}-${size}`}
              variant={variant}
              size={size}
              aria-label={`${variant} ${size}`}
            />
          )),
        )}
        <Button disabled>Disabled Button</Button>
      </div>,
    );
    // The shared helper leaves colour contrast out (jsdom cannot paint).
    await expectNoA11yViolations(container);
  });
});
