import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sectionStylesheets } from "@/sections";

/**
 * Reads the section stylesheets from disk (P2.8), in the order
 * `sectionStylesheets` lists them. Node only (a build, a test, the export
 * step): the browser bundle never imports this. The section CSS is plain
 * static text with no bundler, so a render reads the files itself.
 *
 * The folder is found from the working directory (`src/sections`), which is
 * the project root in `next build`, `vitest` and Playwright. A deployed
 * function that renders at run time (the export, P9) must ship these files
 * with it (Next's `outputFileTracingIncludes`); this folder is read only
 * when the pages are built, never per request in the live site.
 */
export function readSectionCss(root = process.cwd()): string[] {
  return sectionStylesheets.map((file) =>
    readFileSync(join(root, "src", "sections", file), "utf8"),
  );
}
