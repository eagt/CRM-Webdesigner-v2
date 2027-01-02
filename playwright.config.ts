import { defineConfig, devices } from "@playwright/test";
import { localStack } from "./e2e/support/e2e-stack";
import { SCREENSHOT_HEIGHT, SCREENSHOT_WIDTHS } from "./screenshots/widths";

const PORT = 3100;
// A second server for the same build with the /dev previews switched off (P3.8),
// so e2e/dev-previews.spec.ts can see the 404s without a second build.
const PORT_PREVIEWS_OFF = 3101;
// The local Supabase stack, if it is running (`pnpm db:start`). Without it the
// server still starts (sign-in then says it is not set up) and the specs that
// need the database say why they cannot run.
const stack = localStack();
// `pnpm run deploy` (DEPLOY_CHECK) must test its own build of its own commit,
// never a server that happens to be running from the working folder.
const reuseExistingServer = !process.env.CI && !process.env.DEPLOY_CHECK;

// The specs that write to the one seeded organisation (fixed ids): each seeds
// it before it runs and removes it after, so two of them must never run at the
// same time. They are one project each, chained with `dependencies`, which is
// how Playwright runs projects one after another. A new spec that uses the
// seeded organisation goes at the end of the chain (and into `ORG_SPECS`).
const ORG_SPECS = [
  /questionnaire-to-site\.spec\.ts$/, // P3.9
  /editor-shell\.spec\.ts$/, // P4.1
  /edit-answers\.spec\.ts$/, // P4.11
  /keep-team-work\.spec\.ts$/, // P4.12
  /auth\.spec\.ts$/, // P5.1
  /admin\.spec\.ts$/, // P5.6
  /review\.spec\.ts$/, // P6.1 to P6.6
  /site-import\.spec\.ts$/, // P7.10
  /export\.spec\.ts$/, // P9.8b
  /company-lifecycle\.spec\.ts$/, // company create, rename, delete, restore
  /security-headers\.spec\.ts$/, // X.3d
  /public-site\.spec\.ts$/, // P11.2
  /text-edits\.spec\.ts$/, // P11.5, P11.6
  /questionnaire-link\.spec\.ts$/, // P3.24
  /questionnaire-business-details\.spec\.ts$/, // P3.26
  /questionnaire-proof\.spec\.ts$/, // P3.25a
];

export default defineConfig({
  fullyParallel: true,
  // The end-to-end tests of a deploy check share this machine and one seeded
  // test organisation, so they run one at a time. The screenshots use neither,
  // and the deploy gives that step its own count (SCREENSHOT_WORKERS, X.38).
  ...(process.env.DEPLOY_CHECK ? { workers: 1 } : {}),
  forbidOnly: !!(process.env.CI || process.env.DEPLOY_CHECK),
  retries: process.env.CI || process.env.DEPLOY_CHECK ? 1 : 0,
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
      testIgnore: ORG_SPECS,
      use: { ...devices["Desktop Chrome"] },
    },
    // The specs that use the seeded organisation, one after the other (see above).
    // `pnpm test:e2e` runs all of them (`--project="e2e*"`).
    {
      name: "e2e-questionnaire",
      testDir: "./e2e",
      testMatch: ORG_SPECS[0],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "e2e-editor",
      testDir: "./e2e",
      testMatch: ORG_SPECS[1],
      dependencies: ["e2e-questionnaire"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "e2e-answers",
      testDir: "./e2e",
      testMatch: ORG_SPECS[2],
      dependencies: ["e2e-editor"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "e2e-keep-work",
      testDir: "./e2e",
      testMatch: ORG_SPECS[3],
      dependencies: ["e2e-answers"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "e2e-auth",
      testDir: "./e2e",
      testMatch: ORG_SPECS[4],
      dependencies: ["e2e-keep-work"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "e2e-admin",
      testDir: "./e2e",
      testMatch: ORG_SPECS[5],
      dependencies: ["e2e-auth"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "e2e-review",
      testDir: "./e2e",
      testMatch: ORG_SPECS[6],
      dependencies: ["e2e-admin"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "e2e-import",
      testDir: "./e2e",
      testMatch: ORG_SPECS[7],
      dependencies: ["e2e-review"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "e2e-export",
      testDir: "./e2e",
      testMatch: ORG_SPECS[8],
      dependencies: ["e2e-import"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "e2e-company",
      testDir: "./e2e",
      testMatch: ORG_SPECS[9],
      dependencies: ["e2e-export"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "e2e-headers",
      testDir: "./e2e",
      testMatch: ORG_SPECS[10],
      dependencies: ["e2e-company"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "e2e-public-site",
      testDir: "./e2e",
      testMatch: ORG_SPECS[11],
      dependencies: ["e2e-headers"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "e2e-text-edits",
      testDir: "./e2e",
      testMatch: ORG_SPECS[12],
      dependencies: ["e2e-public-site"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "e2e-link",
      testDir: "./e2e",
      testMatch: ORG_SPECS[13],
      dependencies: ["e2e-text-edits"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "e2e-business-details",
      testDir: "./e2e",
      testMatch: ORG_SPECS[14],
      dependencies: ["e2e-link"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "e2e-proof",
      testDir: "./e2e",
      testMatch: ORG_SPECS[15],
      dependencies: ["e2e-business-details"],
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
  // `pnpm run deploy` builds in its own step (so the build is checked and happens
  // once) and sets PLAYWRIGHT_SKIP_BUILD to serve that build.
  //
  // The /dev preview pages (screenshots, fixtures) exist only with
  // ENABLE_DEV_PREVIEWS=true, and it must be set for the build AND the server
  // (docs/testing.md). Here it is set for both; `pnpm run deploy` sets it on its build
  // step and on its Playwright steps. The second server serves the same build with
  // the flag off.
  //
  // The first server talks to the local Supabase stack (sign-in, the seeded
  // organisation) and to no AI of the internet: ANTHROPIC_API_KEY is cleared,
  // and the specs point the organisation's AI settings at a fake service on
  // this machine (AI_ALLOW_LOCAL_SERVICE lets it be saved and called).
  webServer: [
    {
      command: process.env.PLAYWRIGHT_SKIP_BUILD
        ? `pnpm exec next start --port ${PORT}`
        : `pnpm build && pnpm exec next start --port ${PORT}`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer,
      timeout: 180_000,
      env: {
        ENABLE_DEV_PREVIEWS: "true",
        // Published sites are served here (P11.2); the second server leaves
        // it off, which is the "nothing is public until opened" check.
        PUBLIC_SITES_ENABLED: "true",
        // The address the canonical tags and the sitemap are written under (P11.4).
        APP_URL: `http://localhost:${PORT}`,
        AI_ALLOW_LOCAL_SERVICE: "true",
        // The site importer reads the e2e's fixture site on this machine
        // instead of the internet (P7.10, src/crm/site-import/network.ts); the
        // address guard still checks every address it is asked for.
        IMPORT_TEST_SITE_SERVER: "http://127.0.0.1:3190",
        // The export reads the media library from the e2e's own server
        // (P9.8b, src/crm/export/origin.ts), never from the internet.
        EXPORT_TEST_MEDIA_ORIGIN: "http://127.0.0.1:3191",
        // Whatever .env.local holds, this server can never reach the real AI,
        // and it has no encryption secret of the owner's (the admin spec checks
        // what happens when keys cannot be stored).
        ANTHROPIC_API_KEY: "",
        AI_KEY_ENCRYPTION_SECRET: "",
        // The address and keys of this machine's stack, whatever .env.local
        // holds, so a run can never sign in against or write to a hosted project.
        NEXT_PUBLIC_SUPABASE_URL: stack?.apiUrl ?? "",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: stack?.publishableKey ?? "",
        SUPABASE_SECRET_KEY: stack?.secretKey ?? "",
      },
    },
    {
      command: `pnpm exec next start --port ${PORT_PREVIEWS_OFF}`,
      url: `http://localhost:${PORT_PREVIEWS_OFF}`,
      reuseExistingServer,
      timeout: 60_000,
      env: {
        ENABLE_DEV_PREVIEWS: "",
        PUBLIC_SITES_ENABLED: "",
        ANTHROPIC_API_KEY: "",
        AI_KEY_ENCRYPTION_SECRET: "",
        NEXT_PUBLIC_SUPABASE_URL: stack?.apiUrl ?? "",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: stack?.publishableKey ?? "",
        SUPABASE_SECRET_KEY: stack?.secretKey ?? "",
      },
    },
  ],
});
