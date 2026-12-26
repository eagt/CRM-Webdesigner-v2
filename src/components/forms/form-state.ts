import type { ZodError } from "zod";

/** One message per field name. A field with no entry is valid. */
export type FieldErrors = Record<string, string>;

/**
 * Turns a Zod error into one message per field: the first issue for each
 * top-level field, in schema order. The messages come from the schema, so each
 * screen keeps them in its own strings file. Issues with no field (a
 * whole-object `refine`) are left to the screen to report as a form message.
 */
export function fieldErrors(error: ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const name = issue.path[0];
    if (typeof name !== "string" || name in out) continue;
    out[name] = issue.message;
  }
  return out;
}
