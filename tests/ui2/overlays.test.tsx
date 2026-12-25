import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Toaster, toast } from "@/components/ui/toast";
import { expectNoA11yViolations } from "../helpers/axe";

afterEach(cleanup);

it("exposes a named dialog and its trigger", async () => {
  const { container } = render(
    <Dialog defaultOpen>
      <DialogTrigger>Open Dialog</DialogTrigger>
      <DialogContent>
        <DialogTitle>Confirm action</DialogTitle>
        <DialogDescription>Check the details.</DialogDescription>
      </DialogContent>
    </Dialog>,
  );
  const dialog = document.querySelector('[data-slot="dialog-content"]');
  expect(dialog?.getAttribute("aria-labelledby")).toBe(
    screen.getByText("Confirm action").id,
  );
  expect(dialog?.getAttribute("role")).toBe("dialog");
  await expectNoA11yViolations(container);
});

it("exposes a tooltip trigger and toast API", async () => {
  const { container } = render(
    <>
      <Tooltip>
        <TooltipTrigger>Help</TooltipTrigger>
        <TooltipContent>Helpful details</TooltipContent>
      </Tooltip>
      <Toaster />
    </>,
  );
  expect(screen.getByRole("button", { name: "Help" })).toBeTruthy();
  expect(toast).toBeDefined();
  await expectNoA11yViolations(container);
});

it("renders each toast type with its title, description and slots", async () => {
  const { act } = await import("@testing-library/react");
  const { container } = render(<Toaster />);
  for (const type of [
    "success",
    "info",
    "warning",
    "error",
    "loading",
  ] as const) {
    await act(async () => {
      toast[type](`${type} message`, {
        description: "Details",
        duration: Infinity,
      });
    });
    const title = await screen.findByText(`${type} message`);
    expect(title.dataset.slot).toBe("toast-title");
    expect(
      title
        .closest('[data-slot="toast"]')
        ?.querySelector("button")
        ?.getAttribute("aria-label"),
    ).toBe("Close Toast");
    expect(
      title.closest('[data-slot="toast"]')?.getAttribute("data-type"),
    ).toBe(type);
    expect(
      title
        .closest('[data-slot="toast"]')
        ?.querySelector('[data-slot="toast-description"]')?.textContent,
    ).toBe("Details");
    await expectNoA11yViolations(container);
    await act(async () => {
      toast.dismiss();
    });
  }
  await expectNoA11yViolations(container);
});
