/** Paragraphs of a long text: separated by a blank line (see `sections.ts` in the spec). */
export function paragraphs(text: string): string[] {
  return text
    .split(/\r?\n\s*\r?\n/)
    .map((part) => part.trim())
    .filter((part) => part !== "");
}

/** Lines of a text separated by line breaks (an address). */
export function lines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/** `tel:` address: keeps digits and a leading plus. */
export function telHref(phone: string): string {
  const digits = phone.replace(/[^0-9]/g, "");
  return `tel:${phone.trim().startsWith("+") ? "+" : ""}${digits}`;
}

/** The id of a section's heading, used by `aria-labelledby`. */
export function headingId(sectionId: string): string {
  return `${sectionId}-heading`;
}
