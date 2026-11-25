import { defineConfig, devices } from "@playwright/test";
import { SCREENSHOT_HEIGHT, SCREENSHOT_WIDTHS } from "./screenshots/widths";

const PORT = 3100;

export default defineConfig({
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "on-first-retry",
  },
  expect: {
    toHaveScreenshot: { animations: "disabled" },
  },
  projects: [
    // End-to-end flows: `pnpm test:e2e`.
    {
      name: "e2e",
      testDir: "./e2e",
      use: { ...devices["Desktop Chrome"] },
    },
    // Screenshot tests, one project per width: `pnpm test:screenshots`.
    // Baselines are stored per project and platform next to each spec.
    ...SCREENSHOT_WIDTHS.map((width) => ({
      name: `screenshot-${width}`,
      testDir: "./screenshots",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width, height: SCREENSHOT_HEIGHT },
      },
    })),
  ],
  // Production build, not `next dev`: one fixed port, no shared dev server.
  webServer: {
    command: `pnpm build && pnpm exec next start --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
