import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expectNoA11yViolations } from "../helpers/axe";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CompanyManager } from "@/crm/portal/CompanyManager";

const mocks = vi.hoisted(() => ({ action: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}));
vi.mock("@/crm/portal/company-actions", () => ({
  companyAction: mocks.action,
}));
beforeEach(() => {
  mocks.action.mockReset();
  mocks.refresh.mockReset();
});
const company = { id: "one", name: "Bakery" };
describe("company controls", () => {
  it("draws the buttons, the list and the dialog with the shadcn components (UI4.2)", async () => {
    const { container } = render(
      <CompanyManager
        companies={[company]}
        deleted={[{ id: "two", name: "Florist" }]}
      />,
    );
    for (const name of [
      "Create Company",
      "Edit Bakery",
      "Delete Bakery",
      "Restore Florist",
    ]) {
      const button = screen.getByRole("button", { name });
      expect(button.getAttribute("data-slot"), name).toBe("button");
      expect(button.className, name).not.toMatch(
        /primaryButton|secondaryButton/,
      );
    }
    expect(container.querySelectorAll('[data-slot="card"]')).toHaveLength(2);
    expect(
      screen.getByRole("link", { name: "Open Bakery" }).className,
    ).not.toMatch(/link_/);
    fireEvent.click(screen.getByRole("button", { name: "Edit Bakery" }));
    const dialog = document.querySelector('[data-slot="dialog-content"]');
    expect(dialog?.getAttribute("role")).toBe("dialog");
    expect(dialog?.getAttribute("aria-labelledby")).toBe(
      screen.getByText("Edit company").id,
    );
    const input = screen.getByLabelText("Company name");
    expect(input.getAttribute("data-slot")).toBe("input");
    await expectNoA11yViolations(document.body);
  });

  it("shows a refusal as a field error tied to the input, with axe clean", async () => {
    mocks.action.mockResolvedValue({ ok: false, error: "Company changed" });
    render(<CompanyManager companies={[company]} deleted={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit Bakery" }));
    fireEvent.click(screen.getByRole("button", { name: "Save", hidden: true }));
    const alert = await screen.findByRole("alert", { hidden: true });
    expect(alert.getAttribute("data-slot")).toBe("field-error");
    const input = screen.getByLabelText("Company name");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe(alert.id);
    await expectNoA11yViolations(document.body);
  });

  it("keeps the open link named Open and the company name", () => {
    render(<CompanyManager companies={[company]} deleted={[]} />);
    expect(
      screen.getByRole("link", { name: `Open ${company.name}` }),
    ).toBeTruthy();
  });

  it("prefills the edit dialog and retains the input on failure", async () => {
    mocks.action.mockResolvedValue({ ok: false, error: "Company changed" });
    render(<CompanyManager companies={[company]} deleted={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit Bakery" }));
    const input = screen.getByLabelText("Company name") as HTMLInputElement;
    expect(input.value).toBe("Bakery");
    fireEvent.change(input, { target: { value: "New name" } });
    fireEvent.click(screen.getByRole("button", { name: "Save", hidden: true }));
    expect(
      (await screen.findByRole("alert", { hidden: true })).textContent,
    ).toContain("Company changed");
    expect(input.value).toBe("New name");
  });
  it("requires an exact deletion confirmation", async () => {
    mocks.action.mockResolvedValue({ ok: true });
    render(<CompanyManager companies={[company]} deleted={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete Bakery" }));
    const confirm = screen.getByRole("button", {
      name: "Delete Company",
      hidden: true,
    }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Company name"), {
      target: { value: "bakery" },
    });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Company name"), {
      target: { value: "Bakery" },
    });
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(mocks.action).toHaveBeenCalledWith(
        expect.objectContaining({ operation: "delete", name: "Bakery" }),
      ),
    );
    expect(mocks.refresh).toHaveBeenCalled();
  });
  it("shows deleted companies and restores them", async () => {
    mocks.action.mockResolvedValue({ ok: true });
    render(<CompanyManager companies={[]} deleted={[company]} />);
    fireEvent.click(screen.getByRole("button", { name: "Restore Bakery" }));
    await waitFor(() =>
      expect(mocks.action).toHaveBeenCalledWith({
        operation: "restore",
        companyId: "one",
      }),
    );
    expect((await screen.findByRole("status")).textContent).toContain(
      "Bakery restored.",
    );
  });
});
