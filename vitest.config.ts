import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Three Vitest projects. `pnpm test` runs unit + component (no external
// services). `pnpm test:integration` runs the integration project, which
// resets and seeds the local Supabase database first. See docs/testing.md.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    // The deploy check sanitizes its environment; cap it here for this machine.
    ...(process.env.DEPLOY_CHECK ? { maxWorkers: 3 } : {}),
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "node",
          include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
          exclude: ["tests/integration/**", "**/node_modules/**"],
          setupFiles: ["./tests/setup/no-network.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "component",
          environment: "jsdom",
          include: ["src/**/*.test.tsx", "tests/**/*.test.tsx"],
          exclude: ["**/node_modules/**"],
          setupFiles: [
            "./tests/setup/no-network.ts",
            "./tests/setup/component.ts",
          ],
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          environment: "node",
          include: ["tests/integration/**/*.test.ts"],
          globalSetup: ["./tests/setup/integration-global.ts"],
          setupFiles: ["./tests/setup/no-network.ts"],
          // One file at a time: every file shares the single local database.
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
