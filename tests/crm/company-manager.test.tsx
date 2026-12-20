import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
const company = { id: "one", name: "Bakery" };
describe("company controls", () => {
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
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Company changed",
    );
    expect(input.value).toBe("New name");
  });
  it("requires an exact deletion confirmation", async () => {
    mocks.action.mockResolvedValue({ ok: true });
    render(<CompanyManager companies={[company]} deleted={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete Bakery" }));
    const confirm = screen.getByRole("button", {
      name: "Delete Company",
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
