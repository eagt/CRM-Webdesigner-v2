import { describe, expect, it } from "vitest";
import { LIBRARY_TYPES, starterSection } from "@/editor/section-starter";
import { PLACEHOLDER_TEXTS } from "@/spec";

// P11.1: the publish gate blocks the words a new section starts with. This
// keeps its list in step with the starters: a starter text is either on the
// list or deliberately a plain, usable heading.
const PLAIN = new Set([
  "About us",
  "Our services",
  "Why choose us",
  "What people say",
  "Questions and answers",
  "Prices",
  "Our team",
  "Gallery",
  "Get in Touch",
  "Ready to start?",
  "Get in touch",
  "Latest posts",
  "£0",
  "© Site",
  "anchor",
  "g", // the gallery id the starter points at
  "heading", // block kinds of a custom section
  "text",
  "contact",
]);

function strings(value: unknown, into: string[] = []): string[] {
  if (typeof value === "string") into.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, into));
  else if (value && typeof value === "object")
    Object.values(value).forEach((v) => strings(v, into));
  return into;
}

describe("starter text and the publish gate", () => {
  it("lists every starter text that is instructions, not content", () => {
    const missing = new Set<string>();
    for (const type of LIBRARY_TYPES) {
      const section = starterSection(type, "s", "v", "Site", "g") as {
        content: unknown;
      };
      for (const text of strings(section.content)) {
        if (!PLACEHOLDER_TEXTS.includes(text) && !PLAIN.has(text)) {
          missing.add(`${type}: ${text}`);
        }
      }
    }
    expect([...missing]).toEqual([]);
  });

  it("lists nothing that no starter has", () => {
    const all = new Set<string>();
    for (const type of LIBRARY_TYPES) {
      const section = starterSection(type, "s", "v", "Site", "g") as {
        content: unknown;
      };
      strings(section.content).forEach((t) => all.add(t));
    }
    expect(PLACEHOLDER_TEXTS.filter((t) => !all.has(t))).toEqual([]);
  });
});
