import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

// P0.7: the import boundaries between src/ folders are enforced by ESLint
// (`importBoundaries` in eslint.config.mjs). These tests lint snippets as if
// they lived at the given path, so a missing or loosened rule fails here.

const eslint = new ESLint();

// The first lint loads the whole config and TypeScript (about 2 s on an idle
// machine, over 5 s on a busy one); later ones take milliseconds. Pay that
// once here, under its own limit, so it is never charged to the first case.
beforeAll(async () => {
  await eslint.lintText("", { filePath: "src/spec/warm-up.ts" });
}, 60_000);

// Only the boundary rule matters here; snippets may also trigger unrelated
// rules such as unused imports.
async function boundaryMessages(
  filePath: string,
  code: string,
): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages
    .filter((m) => m.ruleId === "no-restricted-imports")
    .map((m) => m.message);
}

const forbidden: [string, string][] = [
  ...["spec", "sections", "renderer", "export", "ai", "scrape"].flatMap(
    (folder): [string, string][] => [
      [
        `src/${folder}/nested/a.ts`,
        `import { x } from "@/components/ui/button";`,
      ],
      [
        `src/${folder}/nested/a.ts`,
        `import { x } from "../../components/ui/button";`,
      ],
    ],
  ),
  ["src/spec/a.ts", `import { x } from "@/sections/hero";`],
  ["src/spec/a.ts", `import { x } from "../crm/companies";`],
  ["src/spec/nested/a.ts", `import type { X } from "../../ai/client";`],
  ["src/sections/hero/Hero.tsx", `import { x } from "@/crm/db";`],
  ["src/sections/hero/Hero.tsx", `import { x } from "../../ai";`],
  ["src/sections/hero/Hero.tsx", `import { x } from "@/renderer/page";`],
  ["src/renderer/page.tsx", `import { x } from "@/crm/db";`],
  ["src/renderer/page.tsx", `import { x } from "../editor/panel";`],
  ["src/ai/map.ts", `import { x } from "@/sections/hero";`],
  ["src/ai/map.ts", `import { x } from "../crm/companies";`],
  ["src/export/build.ts", `import { x } from "@/crm/audit";`],
  ["src/export/build.ts", `import { x } from "../ai/client";`],
  // P7.1: the scraper runs on our servers only; what an export needs never uses it.
  ["src/scrape/crawl.ts", `import { x } from "@/crm/db";`],
  ["src/scrape/crawl.ts", `import { x } from "../ai/client";`],
  ["src/scrape/crawl.ts", `import { x } from "@/renderer/page";`],
  ["src/spec/a.ts", `import { x } from "@/scrape";`],
  ["src/sections/hero/Hero.tsx", `import { x } from "@/scrape";`],
  ["src/renderer/page.tsx", `import { x } from "../scrape/crawl";`],
  ["src/export/build.ts", `import { x } from "@/scrape";`],
  // X.2: monitoring is a leaf; it knows no other src folder.
  ...["spec", "crm", "ai", "renderer", "scrape", "components/ui"].map(
    (target): [string, string] => [
      "src/monitoring/report.ts",
      `import { x } from "@/${target}";`,
    ],
  ),
  ["src/monitoring/report.ts", `import { x } from "../crm/db";`],
  // What an export needs never depends on monitoring.
  ["src/spec/a.ts", `import { x } from "@/monitoring";`],
  ["src/sections/hero/Hero.tsx", `import { x } from "@/monitoring";`],
  ["src/renderer/page.tsx", `import { x } from "@/monitoring";`],
  ["src/export/build.ts", `import { x } from "../monitoring";`],
];

const allowed: [string, string][] = [
  ...["crm", "editor", "app"].map((folder): [string, string] => [
    `src/${folder}/a.ts`,
    `import { x } from "@/components/ui/button";`,
  ]),
  ["src/spec/a.ts", `import { x } from "./other";`],
  ["src/spec/a.ts", `import { z } from "zod";`],
  ["src/sections/hero/Hero.tsx", `import type { Spec } from "@/spec";`],
  ["src/sections/hero/Hero.tsx", `import { x } from "../shared/card";`],
  ["src/renderer/page.tsx", `import { Hero } from "@/sections/hero";`],
  ["src/renderer/page.tsx", `import type { Spec } from "@/spec/schema";`],
  ["src/editor/panel.tsx", `import { render } from "@/renderer/page";`],
  ["src/editor/panel.tsx", `import { x } from "@/crm/db";`],
  ["src/crm/db.ts", `import { x } from "@/spec";`],
  ["src/ai/map.ts", `import { Spec } from "@/spec";`],
  ["src/export/build.ts", `import { render } from "@/renderer/page";`],
  ["src/app/page.tsx", `import { x } from "@/crm/db";`],
  ["src/scrape/crawl.ts", `import { x } from "@/spec";`],
  ["src/ai/map.ts", `import type { ScrapedPage } from "@/scrape";`],
  ["src/crm/import.ts", `import { crawlSite } from "@/scrape";`],
  ["src/crm/public-site.ts", `import { reportError } from "@/monitoring";`],
  ["src/monitoring/report.ts", `import { x } from "./scrub";`],
];

describe("src import boundaries", () => {
  it("ignores copied skills and their lock file", async () => {
    expect(await eslint.isPathIgnored(".claude/skills/example.ts")).toBe(true);
    expect(await eslint.isPathIgnored("skills-lock.json")).toBe(true);
  });

  it.each(forbidden)("%s rejects %s", async (filePath, code) => {
    const found = await boundaryMessages(filePath, code);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("must not import from");
  });

  it.each(allowed)("%s accepts %s", async (filePath, code) => {
    expect(await boundaryMessages(filePath, code)).toEqual([]);
  });
});
