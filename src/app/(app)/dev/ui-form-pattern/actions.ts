"use server";

import { z } from "zod";
import { fieldErrors } from "@/components/forms/form-state";
import type { ContactState } from "./contact-state";
import { contactStrings } from "./strings";

const contactSchema = z.object({
  name: z.string().trim().min(1, contactStrings.nameRequired),
  email: z.email(contactStrings.emailInvalid),
  message: z.string(),
});

function text(data: FormData, key: string): string {
  const value = data.get(key);
  return typeof value === "string" ? value : "";
}

/** The pattern's server action: Zod at the boundary, one message per field, the typed values sent back. It saves nothing. */
export async function submitContactAction(
  _previous: ContactState,
  data: FormData,
): Promise<ContactState> {
  const values = {
    name: text(data, "name"),
    email: text(data, "email").trim(),
    message: text(data, "message"),
  };
  const result = contactSchema.safeParse(values);
  if (!result.success) {
    return { status: "error", errors: fieldErrors(result.error), values };
  }
  return { status: "saved", errors: {}, values: { ...values } };
}
