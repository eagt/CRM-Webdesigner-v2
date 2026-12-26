import type { FieldErrors } from "@/components/forms/form-state";

export interface ContactValues {
  name: string;
  email: string;
  message: string;
}

/** What the form shows after its action ran. Not in `actions.ts`: a server-action file may export only functions. */
export interface ContactState {
  status: "idle" | "saved" | "error";
  errors: FieldErrors;
  values: ContactValues;
}

export const INITIAL_CONTACT: ContactState = {
  status: "idle",
  errors: {},
  values: { name: "", email: "", message: "" },
};
