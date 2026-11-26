// P2.6: checks the style files under src/sections for hard-coded design values.
//
//   node tools/design-lint/check-css.mjs [directory]
//
// Reads every `.css` and `.module.css` file below the directory (default:
// src/sections) with `checkCss` and prints `file:line  message` for each
// problem. Exits 1 if there is any, 0 if not. `pnpm lint` runs it after ESLint,
// and `tests/lint/design-values.test.ts` runs the same function over the real
// folder, so CI enforces it twice. Style formats the check cannot read (Sass,
// Less, ...) are reported as files, so they cannot be used to skip it.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkCss } from "./design-values.mjs";

const DEFAULT_ROOT = fileURLToPath(
  new URL("../../src/sections", import.meta.url),
);
const UNSUPPORTED = /\.(?:scss|sass|less|styl|stylus|pcss|postcss)$/;

/**
 * @param {string} dir
 * @returns {string[]} every file below dir, sorted
 */
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? walk(path.join(dir, entry.name))
        : [path.join(dir, entry.name)],
    )
    .sort();
}

/**
 * @param {string} root
 * @returns {{ file: string, line: number, message: string }[]}
 */
export function checkSectionStyles(root = DEFAULT_ROOT) {
  /** @type {{ file: string, line: number, message: string }[]} */
  const problems = [];
  for (const file of walk(root)) {
    const shown = path.relative(process.cwd(), file) || file;
    if (UNSUPPORTED.test(file)) {
      problems.push({
        file: shown,
        line: 1,
        message:
          "Only plain .css and .module.css files are supported in src/sections; this format is not read by the design-value check.",
      });
    } else if (file.endsWith(".css")) {
      for (const { line, message } of checkCss(readFileSync(file, "utf8"))) {
        problems.push({ file: shown, line, message });
      }
    }
  }
  return problems;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_ROOT;
  const problems = checkSectionStyles(root);
  for (const { file, line, message } of problems) {
    console.error(`${file}:${line}  ${message}`);
  }
  if (problems.length > 0) {
    console.error(
      `\n${problems.length} hard-coded design value problem(s) in section styles. See src/sections/README.md.`,
    );
    process.exit(1);
  }
}
