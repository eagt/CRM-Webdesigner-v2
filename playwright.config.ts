import { defineConfig, devices } from "@playwright/test";
import { localStack } from "./e2e/support/e2e-stack";
import { SCREENSHOT_HEIGHT, SCREENSHOT_WIDTHS } from "./screenshots/widths";

const PORT = 3100;
// A second server for the same build with the /dev previews and /questionnaire switched
// off (P3.8, P3.8a), so e2e/dev-previews.spec.ts and e2e/questionnaire-switch.spec.ts can see the 404s without a second build.
const PORT_PREVIEWS_OFF = 3101;
// A third server for the same build with the end-to-end test actor on (P3.9):
// only e2e/questionnaire-to-site.spec.ts uses it. The other two never have it.
const PORT_TEST_ACTOR = 3102;
// The local Supabase stack, if it is running (`pnpm db:start`). Without it the
// third server still starts, with the actor off, and that one spec says why it
// cannot run.
const stack = localStack();

// The specs that use the test actor's one organisation (fixed ids): each seeds
// it before it runs and removes it after, so two of them must never run at the
// same time. They are one project each, chained with `dependencies`, which is
// how Playwright runs projects one after another. A new spec that uses the
// test actor goes at the end of the chain (and into `ACTOR_SPECS`).
const ACTOR_SPECS = [
  /questionnaire-to-site\.spec\.ts$/, // P3.9
  /editor-shell\.spec\.ts$/, // P4.1
  /edit-answers\.spec\.ts$/, // P4.11
  /keep-team-work\.spec\.ts$/, // P4.12
];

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
      testIgnore: ACTOR_SPECS,
      use: { ...devices["Desktop Chrome"] },
    },
    // The specs that use the test actor, one after the other (see above).
    // `pnpm test:e2e` runs all of them (`--project="e2e*"`).
    {
      name: "e2e-questionnaire",
      testDir: "./e2e",
      testMatch: ACTOR_SPECS[0],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "e2e-editor",
      testDir: "./e2e",
      testMatch: ACTOR_SPECS[1],
      dependencies: ["e2e-questionnaire"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "e2e-answers",
      testDir: "./e2e",
      testMatch: ACTOR_SPECS[2],
      dependencies: ["e2e-editor"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "e2e-keep-work",
      testDir: "./e2e",
      testMatch: ACTOR_SPECS[3],
      dependencies: ["e2e-answers"],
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
      // The test actor is cleared on purpose, even if .env.local sets it: this
      // server proves the real app still refuses (P3.8).
      env: {
        ENABLE_DEV_PREVIEWS: "true",
        ENABLE_QUESTIONNAIRE: "true",
        ENABLE_E2E_ACTOR: "",
      },
    },
    {
      command: `pnpm exec next start --port ${PORT_PREVIEWS_OFF}`,
      url: `http://localhost:${PORT_PREVIEWS_OFF}`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: {
        ENABLE_DEV_PREVIEWS: "",
        ENABLE_QUESTIONNAIRE: "",
        ENABLE_E2E_ACTOR: "",
      },
    },
    // The only server where a site can be written (P3.9): the test actor
    // (src/crm/generation/e2e-actor.ts), a database on this machine, and an AI
    // service on this machine (the spec starts a fake one and stores its
    // address in the test organisation's settings). Nothing here reaches the
    // internet.
    {
      command: `pnpm exec next start --port ${PORT_TEST_ACTOR}`,
      url: `http://localhost:${PORT_TEST_ACTOR}`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: {
        ENABLE_DEV_PREVIEWS: "true",
        ENABLE_QUESTIONNAIRE: "true",
        ENABLE_E2E_ACTOR: "true",
        AI_ALLOW_LOCAL_SERVICE: "true",
        // Whatever .env.local holds, this server can never reach the real AI.
        ANTHROPIC_API_KEY: "",
        NEXT_PUBLIC_SUPABASE_URL: stack?.apiUrl ?? "",
        SUPABASE_SECRET_KEY: stack?.secretKey ?? "",
      },
    },
  ],
});
