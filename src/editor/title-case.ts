/**
 * Title Case for button labels (CLAUDE.md, "Coding rules"), also for the
 * names that data puts inside a label ("Add Top Banner"): every main word
 * starts with a capital, short connecting words stay lowercase, and the first
 * word always starts with a capital.
 */
/** Verbs whose particle is part of the verb ("Sign In", "Turn On"), so it keeps its capital. */
const PHRASAL_VERBS = new Set([
  "sign",
  "signing",
  "log",
  "logging",
  "turn",
  "turning",
  "switch",
  "switching",
]);

export const CONNECTING_WORDS = new Set([
  "a",
  "an",
  "the",
  "in",
  "on",
  "of",
  "to",
  "for",
  "and",
  "as",
  "into",
  "via",
  "or",
  "with",
  "at",
  "by",
  "from",
]);

/**
 * The label as it should read. A piece inside a longer label ("an image or
 * video" in "Choose an Image or Video") passes `false`, so its first word is
 * not forced to a capital.
 */
export function toTitleCase(label: string, startsLabel = true): string {
  return label
    .split(/(\s+)/)
    .map((part, index, parts) => {
      if (/^\s*$/.test(part)) return part;
      const first =
        startsLabel && parts.findIndex((p) => !/^\s*$/.test(p)) === index;
      const bare = part.replace(/^[^\p{L}]+/u, "");
      if (bare === "") return part; // "×", "…", numbers
      const lead = part.slice(0, part.length - bare.length);
      const lower = bare.toLowerCase();
      const word = lower.replace(/[^\p{L}]+$/u, "");
      const before = parts
        .slice(0, index)
        .filter((p) => !/^\s*$/.test(p))
        .pop();
      const particle =
        before !== undefined &&
        PHRASAL_VERBS.has(before.toLowerCase().replace(/[^\p{L}]/gu, ""));
      if (!first && !particle && CONNECTING_WORDS.has(word)) {
        return lead + lower;
      }
      return lead + bare[0]!.toUpperCase() + bare.slice(1);
    })
    .join("");
}

/** `null` when the label is in Title Case, otherwise what it should be. */
export function titleCaseFix(label: string): string | null {
  const fixed = toTitleCase(label);
  return fixed === label ? null : fixed;
}
