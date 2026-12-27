import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, basename } from "node:path";
import { describe, expect, it } from "vitest";

// UI5.1: the old CSS is gone. Three module files stay because the page and
// editor layouts still read them; nothing else in them may be dead, and every
// `--crm-*` token in globals.css must be read somewhere. A new module file, an
// unused class or an unused token fails here.

const GLOBALS = "src/app/(app)/globals.css";

/** The module files that are still needed (layout and grid rules). */
const KEPT_MODULES = [
  "src/crm/auth/auth.module.css",
  "src/crm/portal/portal.module.css",
  "src/editor/editor.module.css",
];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

const srcFiles = walk("src");
const code = srcFiles.filter((f) => /\.(tsx?|css)$/.test(f));
const read = (file: string) => readFileSync(file, "utf8");

const stripComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("the old CSS (UI5.1)", () => {
  it("keeps only the module files that are still read", () => {
    const found = srcFiles.filter((f) => f.endsWith(".module.css")).sort();
    expect(found).toEqual([...KEPT_MODULES].sort());
  });

  it.each(KEPT_MODULES)("%s has no class nobody reads", (file) => {
    const classes = new Set(
      [...stripComments(read(file)).matchAll(/\.([A-Za-z_][\w-]*)/g)].map(
        (m) => m[1],
      ),
    );
    const used = new Set<string>();
    for (const importer of srcFiles.filter((f) => /\.tsx?$/.test(f))) {
      const text = read(importer);
      const bindings = [
        ...text.matchAll(
          new RegExp(
            `import\\s+(\\w+)\\s+from\\s+"[^"]*${basename(file).replace(".", "\\.")}"`,
            "g",
          ),
        ),
      ].map((m) => m[1]);
      for (const name of bindings) {
        for (const m of text.matchAll(
          new RegExp(`\\b${name}\\.(\\w+)|\\b${name}\\["([\\w-]+)"\\]`, "g"),
        )) {
          used.add(m[1] ?? m[2]);
        }
      }
    }
    expect([...classes].filter((c) => !used.has(c)).sort()).toEqual([]);
  });

  it("defines no `--crm-*` token that nothing reads", () => {
    const defined = [
      ...stripComments(read(GLOBALS)).matchAll(/^\s*(--crm-[\w-]+)\s*:/gm),
    ].map((m) => m[1]);
    expect(defined.length).toBeGreaterThan(0);
    const body = code
      .map((f) => {
        const text = stripComments(read(f));
        // A token's own definition is not a read.
        return f === GLOBALS
          ? text.replace(/^\s*--crm-[\w-]+\s*:.*$/gm, "")
          : text;
      })
      .join("\n");
    const unread = defined.filter(
      (token) => !new RegExp(`${token}(?![\\w-])`).test(body),
    );
    expect(unread).toEqual([]);
  });
});
