import { z } from "zod";
import { brandPalette, type ChosenColors } from "./brand";
import { findCuratedFont } from "./fonts";
import { jsonObjectSchema } from "./primitives";
import { createDefaultTokens, SPACING_SCALE, tokensSchema } from "./tokens";

/** Limit work and stored report size for untrusted uploads. */
export const DESIGN_MD_MAX_LENGTH = 65536;
const text = z.string().max(512);
const entry = z.strictObject({ field: text, value: text });
const adjustment = z.strictObject({
  field: text,
  from: text,
  to: text,
  reason: text,
});
export const parsedDesignMdSchema = z.strictObject({
  format: z.literal("design-md-v1"),
  guidelines: z.array(text).max(256),
  spacing: z
    .array(
      z.strictObject({
        name: text,
        requested: z.number(),
        snapped: z.number(),
      }),
    )
    .max(256),
});
/** Legacy objects were unrestricted JSON; keep them valid and unchanged. */
export const storedDesignMdSchema = z.union([
  parsedDesignMdSchema,
  jsonObjectSchema,
]);
export const designMdResultSchema = z.strictObject({
  tokens: tokensSchema,
  designMd: parsedDesignMdSchema,
  report: z.strictObject({
    applied: z.array(entry),
    adjusted: z.array(adjustment),
    ignored: z.array(entry.extend({ reason: text })),
  }),
});
export type DesignMdResult = z.infer<typeof designMdResultSchema>;

/** Parse a bounded Markdown subset, never interpreting HTML, CSS, URLs or code. */
export function parseDesignMd(markdown: string): DesignMdResult {
  if (markdown.length > DESIGN_MD_MAX_LENGTH)
    throw new RangeError("DESIGN.md is too large");
  const tokens = createDefaultTokens();
  const designMd: DesignMdResult["designMd"] = {
    format: "design-md-v1",
    guidelines: [],
    spacing: [],
  };
  const report: DesignMdResult["report"] = {
    applied: [],
    adjusted: [],
    ignored: [],
  };
  const chosen: ChosenColors = {};
  const seen = new Set<string>();
  let section = "";
  let fenced = false;
  const safe = (s: string) =>
    s
      .replace(/[\u0000-\u001f\u007f<>]/g, "")
      .trim()
      .slice(0, 512);
  const ignored = (
    field: string,
    value: string,
    reason = "unsupported or invalid",
  ) => report.ignored.push({ field: safe(field), value: safe(value), reason });
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      ignored("code", line);
      continue;
    }
    if (fenced) {
      ignored("code", line);
      continue;
    }
    const heading = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      section = heading[1]!.toLowerCase().trim();
      continue;
    }
    const item = line.replace(/^[-*+]\s+/, "");
    if (/^(guidelines|principles)$/.test(section)) {
      if (
        /[<>]/.test(item) ||
        item.length > 512 ||
        designMd.guidelines.length >= 256
      )
        ignored("guidelines", item);
      else {
        designMd.guidelines.push(safe(item));
        report.applied.push({ field: "guidelines", value: safe(item) });
      }
      continue;
    }
    const pair = /^([^:]{1,100}):\s*(.+)$/.exec(item);
    if (!pair) {
      ignored(section || "document", line);
      continue;
    }
    const key = pair[1]!.replace(/[*_`]/g, "").trim().toLowerCase();
    const value = pair[2]!.trim().replace(/^`([^`]*)`$/, "$1");
    const field = `${section}.${key}`;
    if (seen.has(field)) {
      ignored(field, value);
      continue;
    }
    seen.add(field);
    if (/^(colou?rs|palette)$/.test(section)) {
      const colourKeys = {
        primary: "brandColor",
        secondary: "secondaryColor",
        background: "backgroundColor",
        text: "textColor",
      } as const;
      const target = colourKeys[key as keyof typeof colourKeys];
      if (target && /^#[0-9a-f]{6}$/i.test(value)) {
        chosen[target] = value.toLowerCase();
        report.applied.push({
          field: `colors.${key}`,
          value: value.toLowerCase(),
        });
      } else ignored(field, value);
    } else if (
      /^(fonts|typography)$/.test(section) &&
      (key === "heading" || key === "body")
    ) {
      const font = findCuratedFont(value);
      if (font?.roles.includes(key)) {
        tokens.fonts[key] = { family: font.family, source: "google" };
        report.applied.push({ field: `fonts.${key}`, value: font.family });
      } else
        ignored(
          `fonts.${key}`,
          value,
          font ? "font unsuitable for role" : "unlisted font",
        );
    } else if (section === "spacing") {
      const match = /^(\d+(?:\.\d+)?)px$/i.exec(value);
      const requested = Number(match?.[1]);
      if (
        !match ||
        !Number.isFinite(requested) ||
        requested > 10000 ||
        designMd.spacing.length >= 256
      ) {
        ignored(field, value);
        continue;
      }
      const snapped = SPACING_SCALE.reduce((best, step) =>
        Math.abs(step - requested) < Math.abs(best - requested) ? step : best,
      );
      designMd.spacing.push({ name: safe(key), requested, snapped });
      if (snapped !== requested)
        report.adjusted.push({
          field,
          from: value,
          to: `${snapped}px`,
          reason: "fixed spacing scale",
        });
      else report.applied.push({ field, value: `${snapped}px` });
    } else ignored(field, value);
  }
  if (Object.keys(chosen).length) {
    const palette = brandPalette(chosen);
    tokens.colors = palette.colors;
    for (const [key, change] of Object.entries(palette.adjusted)) {
      if (change) {
        report.applied = report.applied.filter(
          (item) => item.field !== `colors.${key}`,
        );
        report.adjusted.push({
          field: `colors.${key}`,
          from: change.from,
          to: change.to,
          reason: "contrast",
        });
      }
    }
  }
  return designMdResultSchema.parse({ tokens, designMd, report });
}
