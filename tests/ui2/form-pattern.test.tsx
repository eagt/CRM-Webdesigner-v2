import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ContactForm } from "@/app/(app)/dev/ui-form-pattern/preview";
import { contactStrings } from "@/app/(app)/dev/ui-form-pattern/strings";
import { expectNoA11yViolations } from "../helpers/axe";
import type { ContactState } from "@/app/(app)/dev/ui-form-pattern/contact-state";

afterEach(cleanup);

const failing = async (): Promise<ContactState> => ({
  status: "error",
  errors: {
    name: contactStrings.nameRequired,
    email: contactStrings.emailInvalid,
  },
  values: { name: "", email: "nope", message: "" },
});

async function submit() {
  fireEvent.click(screen.getByRole("button", { name: "Send Message" }));
  await screen.findByText(contactStrings.nameRequired);
}

it("marks each invalid control and points it at its error", async () => {
  render(<ContactForm action={failing} />);
  await submit();
  const name = screen.getByLabelText("Name");
  const error = screen.getByText(contactStrings.nameRequired);
  expect(name.getAttribute("aria-invalid")).toBe("true");
  expect(name.getAttribute("aria-describedby")).toContain(error.id);
  expect(error.getAttribute("role")).toBe("alert");
  expect(name.closest("[data-slot=field]")?.getAttribute("data-invalid")).toBe(
    "true",
  );
  expect(screen.getByLabelText("Message").hasAttribute("aria-invalid")).toBe(
    false,
  );
});

it("moves focus to the first invalid control and keeps typed values", async () => {
  render(<ContactForm action={failing} />);
  await submit();
  // The focus moves in an effect, which can run just after the message shows.
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByLabelText("Name")),
  );
  expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe(
    "nope",
  );
});

it("has no axe violations with errors showing", async () => {
  const { container } = render(<ContactForm action={failing} />);
  await submit();
  await expectNoA11yViolations(container);
});
