import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "@/spec";
import { oklchToHex, parseHex, toHex } from "@/spec/color";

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

describe("preset contrast", () => {
  for (const [mode, selector] of [
    ["light", ":root"],
    ["dark", "\\.dark"],
  ]) {
    it(`${mode} tokens meet their contrast thresholds`, () => {
      const t = variables(selector);
      const bg = painted(t.background, "#ffffff");
      const pairs = [
        ["foreground", "background", 4.5],
        ["primary-foreground", "primary", 4.5],
        ["muted-foreground", "muted", 4.5],
        ["destructive", "background", 4.5],
        ["border", "background", 3],
        ["ring", "background", 3],
      ] as const;
      for (const [foreground, surface, minimum] of pairs) {
        const under = painted(t[surface], bg);
        expect(
          contrastRatio(painted(t[foreground], under), under),
          `${mode}: ${foreground} on ${surface}`,
        ).toBeGreaterThanOrEqual(minimum);
      }
      if (mode === "light")
        expect(
          contrastRatio(painted(t.ring, bg, 0.5), bg),
        ).toBeGreaterThanOrEqual(3);
    });
  }
});
