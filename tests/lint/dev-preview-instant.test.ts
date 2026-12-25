import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// X.31. A development preview decides in its page whether it exists at all (a
// 404 when ENABLE_DEV_PREVIEWS is off, or for an unknown state), so it reads
// `params` and must be a blocking route: `export const instant = false`.
// Without it, Next's instant-navigation check logs "params accessed outside
// of <Suspense>" the first time each preview is opened in `next dev`.

const ROOT = join(process.cwd(), "src/app");

function pages(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return pages(path);
    return name === "page.tsx" ? [path] : [];
  });
}

const previews = pages(ROOT)
  .map((path) => relative(process.cwd(), path))
  .filter((path) => /\/dev\//.test(path) && /\[/.test(path));

describe("dev preview pages", () => {
  it("finds the previews it should", () => {
    expect(previews.length).toBeGreaterThanOrEqual(10);
    expect(previews).toContain("src/app/(app)/dev/auth/[state]/page.tsx");
  });

  it("that read params are blocking routes (instant = false)", () => {
    const missing = previews.filter((path) => {
      const source = readFileSync(join(process.cwd(), path), "utf8");
      return (
        /await\s+params/.test(source) &&
        !/export\s+const\s+instant\s*=\s*false\b/.test(source)
      );
    });
    expect(missing).toEqual([]);
  });
});
