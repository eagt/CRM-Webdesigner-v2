import { expect, it } from "vitest";
import { z } from "zod";
import { fieldErrors } from "@/components/forms/form-state";
import { submitContactAction } from "@/app/(app)/dev/ui-form-pattern/actions";
import { INITIAL_CONTACT } from "@/app/(app)/dev/ui-form-pattern/contact-state";
import { contactStrings } from "@/app/(app)/dev/ui-form-pattern/strings";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
}

it("fieldErrors keeps the first message per field, in schema order", () => {
  const schema = z.object({
    name: z.string().min(1, "Name needed").min(3, "Name too short"),
    email: z.email("Email bad"),
  });
  const result = schema.safeParse({ name: "", email: "x" });
  if (result.success) throw new Error("expected a failure");
  expect(fieldErrors(result.error)).toEqual({
    name: "Name needed",
    email: "Email bad",
  });
});

it("the action returns a Zod message per field and keeps what was typed", async () => {
  const state = await submitContactAction(
    INITIAL_CONTACT,
    form({ name: "", email: "nope", message: "hi" }),
  );
  expect(state.status).toBe("error");
  expect(state.errors).toEqual({
    name: contactStrings.nameRequired,
    email: contactStrings.emailInvalid,
  });
  expect(state.values).toEqual({ name: "", email: "nope", message: "hi" });
});

it("the action accepts valid input", async () => {
  const state = await submitContactAction(
    INITIAL_CONTACT,
    form({ name: "Ada", email: "ada@example.com", message: "" }),
  );
  expect(state.status).toBe("saved");
  expect(state.errors).toEqual({});
});
