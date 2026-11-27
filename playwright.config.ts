import { defineConfig, devices } from "@playwright/test";
import { SCREENSHOT_HEIGHT, SCREENSHOT_WIDTHS } from "./screenshots/widths";

const PORT = 3100;
// A second server for the same build with the /dev previews and /questionnaire switched
// off (P3.8, P3.8a), so e2e/dev-previews.spec.ts and e2e/questionnaire-switch.spec.ts can see the 404s without a second build.
const PORT_PREVIEWS_OFF = 3101;

export default defineConfig({
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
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
  // CI builds in its own step (so the build is checked and happens once) and
  // sets PLAYWRIGHT_SKIP_BUILD to serve that build.
  //
  // The /dev preview pages (screenshots, fixtures) exist only with
  // ENABLE_DEV_PREVIEWS=true, and it must be set for the build AND the server
  // (docs/testing.md). Here it is set for both; CI sets it on the build step
  // and on the Playwright step. The second server serves the same build with
  // the flag off.
  //
  // /questionnaire (P3.8a, a stopgap until P5.1) is a 404 unless
  // ENABLE_QUESTIONNAIRE=true. It is read when serving, not when building, so
  // the first server sets it and the second one has it off.
  webServer: [
    {
      command: process.env.PLAYWRIGHT_SKIP_BUILD
        ? `pnpm exec next start --port ${PORT}`
        : `pnpm build && pnpm exec next start --port ${PORT}`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      env: { ENABLE_DEV_PREVIEWS: "true", ENABLE_QUESTIONNAIRE: "true" },
    },
    {
      command: `pnpm exec next start --port ${PORT_PREVIEWS_OFF}`,
      url: `http://localhost:${PORT_PREVIEWS_OFF}`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: { ENABLE_DEV_PREVIEWS: "", ENABLE_QUESTIONNAIRE: "" },
    },
  ],
});
