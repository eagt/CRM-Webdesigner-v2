import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

// Import boundaries between the src/ layers (see "Folder conventions" in
// CLAUDE.md). Each entry lists the folders that the folder must not import.
// Only the imports we can match by text are covered: the "@/" alias and
// relative paths that climb ("../crm"). Tested in tests/lint/.
export const importBoundaries = {
  spec: ["sections", "renderer", "editor", "crm", "ai", "export"],
  sections: ["renderer", "editor", "crm", "ai", "export"],
  renderer: ["editor", "crm", "ai", "export"],
  editor: [],
  crm: [],
  ai: ["sections", "renderer", "editor", "crm", "export"],
  export: ["editor", "crm", "ai"],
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
  globalIgnores([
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
