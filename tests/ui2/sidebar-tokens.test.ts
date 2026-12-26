import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "@/spec";
import { oklchToHex, parseHex, toHex } from "@/spec/color";

/**
 * UI2.3: the Sidebar paints with its own tokens (`--sidebar-*`), which UI1.2's
 * contrast test did not cover. The focus ring of a sidebar item (`ring-2
 * ring-sidebar-ring`, full strength) was measured in a browser at under 3:1.
 */
const stylesheet = readFileSync("src/app/(app)/globals.css", "utf8");

function variables(selector: string) {
  const block = stylesheet.match(
    new RegExp(`${selector}\\s*\\{([^}]*)\\}`),
  )?.[1];
  if (!block) throw new Error(`Missing ${selector} tokens`);
  return Object.fromEntries(
    Array.from(
      block.matchAll(/--([\w-]+):\s*(oklch\([^;]+\));/g),
      ([, key, value]) => [key, value],
    ),
  );
}

function painted(value: string, background: string, opacity = 1): string {
  const parts =
    /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)(?:\s*\/\s*([\d.]+)%)?\)$/.exec(value);
  if (!parts) throw new Error(`Invalid token: ${value}`);
  const rgb = parseHex(
    oklchToHex({ l: +parts[1], c: +parts[2], h: +parts[3] }),
  );
  const base = parseHex(background);
  const alpha = opacity * (parts[4] ? +parts[4] / 100 : 1);
  return toHex(
    rgb.map((channel, i) => channel * alpha + base[i] * (1 - alpha)) as [
      number,
      number,
      number,
    ],
  );
}

describe("sidebar tokens", () => {
  for (const [mode, selector] of [
    ["light", ":root"],
    ["dark", "\\.dark"],
  ]) {
    it(`${mode}: text, group label and focus ring meet their thresholds`, () => {
      const t = variables(selector);
      const page = painted(t.background, "#ffffff");
      const sidebar = painted(t.sidebar, page);
      const accent = painted(t["sidebar-accent"], sidebar);
      const rows = [
        // [what, colour, on, minimum]
        ["text", painted(t["sidebar-foreground"], sidebar), sidebar, 4.5],
        // The group label is `text-sidebar-foreground/70`.
        [
          "group label",
          painted(t["sidebar-foreground"], sidebar, 0.7),
          sidebar,
          4.5,
        ],
        [
          "active or hovered text",
          painted(t["sidebar-accent-foreground"], accent),
          accent,
          4.5,
        ],
        [
          "ring on the sidebar",
          painted(t["sidebar-ring"], sidebar),
          sidebar,
          3,
        ],
        [
          "ring on a hovered or active item",
          painted(t["sidebar-ring"], accent),
          accent,
          3,
        ],
      ] as const;
      for (const [what, colour, on, minimum] of rows)
        expect(
          contrastRatio(colour, on),
          `${mode}: ${what}`,
        ).toBeGreaterThanOrEqual(minimum);
    });
  }
});
