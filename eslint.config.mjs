import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";
import designLint from "./tools/design-lint/eslint-plugin.mjs";

// Import boundaries between the src/ layers (see "Folder conventions" in
// CLAUDE.md). Each entry lists the folders that the folder must not import.
// Only the imports we can match by text are covered: the "@/" alias and
// relative paths that climb ("../crm"). Tested in tests/lint/.
export const importBoundaries = {
  spec: [
    "sections",
    "renderer",
    "editor",
    "crm",
    "ai",
    "export",
    "scrape",
    "components/ui",
    "monitoring",
  ],
  sections: [
    "monitoring",
    "renderer",
    "editor",
    "crm",
    "ai",
    "export",
    "scrape",
    "components/ui",
  ],
  renderer: [
    "editor",
    "crm",
    "ai",
    "export",
    "scrape",
    "components/ui",
    "monitoring",
  ],
  editor: [],
  crm: [],
  ai: ["sections", "renderer", "editor", "crm", "export", "components/ui"],
  export: ["editor", "crm", "ai", "scrape", "components/ui", "monitoring"],
  // X.2: runs on our servers only and is a leaf: it knows no other folder.
  monitoring: [
    "spec",
    "sections",
    "renderer",
    "editor",
    "crm",
    "ai",
    "export",
    "scrape",
    "components/ui",
  ],
  // P7.1: reads other sites on our servers; knows the spec at most.
  scrape: [
    "sections",
    "renderer",
    "editor",
    "crm",
    "ai",
    "export",
    "components/ui",
  ],
};

const boundaryConfigs = Object.entries(importBoundaries)
  .filter(([, forbidden]) => forbidden.length > 0)
  .map(([folder, forbidden]) => ({
    files: [`src/${folder}/**/*.{ts,tsx}`],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: forbidden.map((target) => ({
            regex: `^(@/|(\\.\\./)+)${target}(/|$)`,
            message: `src/${folder} must not import from src/${target}. See src/${folder}/README.md.`,
          })),
        },
      ],
    },
  }));

// P2.6: section components use design tokens only. This rule covers the
// TypeScript side (inline styles, style imports); the CSS files next to the
// components are read by tools/design-lint/check-css.mjs, which `pnpm lint`
// runs after ESLint. Tests are left out: they never ship. Tested in tests/lint/.
const designValueConfig = {
  files: ["src/sections/**/*.{ts,tsx}"],
  ignores: ["src/sections/**/*.{test,spec}.{ts,tsx}"],
  plugins: { design: designLint },
  rules: { "design/no-hardcoded-design-values": "error" },
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    // CLAUDE.md: no `any` without a comment explaining why. Where it is
    // unavoidable, disable this rule on that line and state the reason.
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  ...boundaryConfigs,
  designValueConfig,
  globalIgnores([
    ".claude/skills/**",
    "skills-lock.json",
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
