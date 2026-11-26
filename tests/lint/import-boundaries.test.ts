import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// P0.7: the import boundaries between src/ folders are enforced by ESLint
// (`importBoundaries` in eslint.config.mjs). These tests lint snippets as if
// they lived at the given path, so a missing or loosened rule fails here.

const eslint = new ESLint();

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
  ["src/spec/a.ts", `import { x } from "@/sections/hero";`],
  ["src/spec/a.ts", `import { x } from "../crm/projects";`],
  ["src/spec/nested/a.ts", `import type { X } from "../../ai/client";`],
  ["src/sections/hero/Hero.tsx", `import { x } from "@/crm/db";`],
  ["src/sections/hero/Hero.tsx", `import { x } from "../../ai";`],
  ["src/sections/hero/Hero.tsx", `import { x } from "@/renderer/page";`],
  ["src/renderer/page.tsx", `import { x } from "@/crm/db";`],
  ["src/renderer/page.tsx", `import { x } from "../editor/panel";`],
  ["src/ai/map.ts", `import { x } from "@/sections/hero";`],
  ["src/ai/map.ts", `import { x } from "../crm/projects";`],
  ["src/export/build.ts", `import { x } from "@/crm/audit";`],
  ["src/export/build.ts", `import { x } from "../ai/client";`],
];

const allowed: [string, string][] = [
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
];

describe("src import boundaries", () => {
  it.each(forbidden)("%s rejects %s", async (filePath, code) => {
    const found = await boundaryMessages(filePath, code);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("must not import from");
  });

  it.each(allowed)("%s accepts %s", async (filePath, code) => {
    expect(await boundaryMessages(filePath, code)).toEqual([]);
  });
});
