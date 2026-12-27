import {
  mockFontCss,
  oflText,
  woff2Bytes,
} from "../tests/helpers/font-fetcher";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { unzipSync } from "fflate";
import { expect, test, type Page } from "@playwright/test";
import { createSite } from "../src/crm/site-repository";
import type { Database } from "../src/types/database.types";
import {
  E2E_AUTHOR_ID,
  E2E_ORGANISATION_ID,
  E2E_COMPANY_ID,
  removeTestOrganisation,
  requireLocalStack,
  seedTestOrganisation,
  type LocalStack,
} from "./support/e2e-stack";
import { blockOtherHosts } from "./support/questionnaire";
import { signInOnce } from "./support/sign-in";

/**
 * Export (P9.8b) in a real browser, against the real server and the real local
 * database: the administrator exports at any time and the zip has the layout
 * the README promises; a client cannot, asks, is let in, and exports; a team
 * member cannot; the history records every export. The media come from a tiny
 * server on this machine (`EXPORT_TEST_MEDIA_ORIGIN`, `playwright.config.ts`).
 */

const SERVER = "http://localhost:3100";
const MEDIA_PORT = 3191;
const ADMIN_STATE = "test-results/e2e-state-export-admin.json";
const CLIENT_EMAIL = "e2e-export-client@e2e.invalid";
const CLIENT_PASSWORD = "e2e-client-password-1";
const CLIENT_STATE = "test-results/e2e-state-export-client.json";
const TEAM_EMAIL = "e2e-export-team@e2e.invalid";
const TEAM_PASSWORD = "e2e-team-password-1";
const TEAM_STATE = "test-results/e2e-state-export-team.json";
const EXPORT_URL = `/companies/${E2E_COMPANY_ID}/export`;

test.describe.configure({ mode: "serial" });

let stack: LocalStack;
let mediaServer: Server;
let siteId: string;

async function makeMember(
  service: ReturnType<typeof createClient<Database>>,
  email: string,
  password: string,
  role: "client" | "team",
) {
  const made = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (made.error) throw made.error;
  const id = made.data.user.id;
  const member = await service.from("memberships").insert({
    organisation_id: E2E_ORGANISATION_ID,
    user_id: id,
    role,
  });
  if (member.error) throw member.error;
  const assigned = await service.from("company_assignments").insert({
    organisation_id: E2E_ORGANISATION_ID,
    company_id: E2E_COMPANY_ID,
    user_id: id,
  });
  if (assigned.error) throw assigned.error;
}

test.beforeAll(async ({ browser }) => {
  stack = requireLocalStack();
  await seedTestOrganisation(stack, {
    baseUrl: "http://127.0.0.1:9/v1",
    model: "unused",
  });
  const service = createClient<Database>(stack.apiUrl, stack.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  // Every picture the studio fixture holds is answered with a few bytes.
  // The fonts too (P9.10): `/fonts-test/...` stands in for Google's CSS API,
  // `fonts.gstatic.com` and the licence files, so nothing leaves this machine.
  mediaServer = createServer((req, res) => {
    const url = req.url ?? "/";
    if (url.startsWith("/fonts-test/css2?")) {
      res.writeHead(200, { "content-type": "text/css" });
      res.end(
        mockFontCss(`https://fonts.googleapis.com/css2?${url.split("?")[1]}`),
      );
    } else if (url.startsWith("/fonts-test/gstatic/")) {
      res.writeHead(200, { "content-type": "font/woff2" });
      res.end(Buffer.from(woff2Bytes(url)));
    } else if (url.startsWith("/fonts-test/ofl/")) {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end(oflText("E2E Family"));
    } else {
      res.writeHead(200, { "content-type": "application/octet-stream" });
      res.end(Buffer.from("e2e media bytes"));
    }
  });
  await new Promise<void>((done) =>
    mediaServer.listen(MEDIA_PORT, "127.0.0.1", done),
  );
  // The fixture's pictures live on a `.example` host; keep them on the media
  // origin's paths so nothing leaves this machine.
  const spec: unknown = JSON.parse(
    readFileSync(
      join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
      "utf8",
    ).replaceAll("https://assets.studio-north.example/", "/media/"),
  );
  const site = await createSite(service, {
    organisationId: E2E_ORGANISATION_ID,
    companyId: E2E_COMPANY_ID,
    authorId: E2E_AUTHOR_ID,
    spec,
    changeSummary: "First draft",
  });
  siteId = site.id;
  await makeMember(service, CLIENT_EMAIL, CLIENT_PASSWORD, "client");
  await makeMember(service, TEAM_EMAIL, TEAM_PASSWORD, "team");
  await signInOnce(browser, SERVER, ADMIN_STATE);
  await signInOnce(
    browser,
    SERVER,
    CLIENT_STATE,
    CLIENT_EMAIL,
    CLIENT_PASSWORD,
  );
  await signInOnce(browser, SERVER, TEAM_STATE, TEAM_EMAIL, TEAM_PASSWORD);
});

test.afterAll(async () => {
  await new Promise<void>((done) =>
    mediaServer ? mediaServer.close(() => done()) : done(),
  );
  if (stack) await removeTestOrganisation(stack);
});

async function axeViolations(page: Page) {
  await page.addScriptTag({ path: require.resolve("axe-core") });
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: typeof import("axe-core") }).axe;
    const results = await axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      },
    });
    return results.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target.join(" ")),
    }));
  });
}

/** Check the export and download it; returns the zip's file name and entries. */
async function downloadZip(page: Page) {
  await page.getByRole("button", { name: "Check Export" }).click();
  await expect(
    page.getByRole("region", { name: "Ready to download" }),
  ).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download Zip" }).click(),
  ]);
  const path = await download.path();
  const entries = unzipSync(new Uint8Array(readFileSync(path)));
  return { name: download.suggestedFilename(), entries };
}

test.describe("the administrator", () => {
  test.use({ storageState: ADMIN_STATE });

  test("exports at any time and gets the layout the README promises", async ({
    page,
  }) => {
    await blockOtherHosts(page);
    await page.goto(`/companies/${E2E_COMPANY_ID}`);
    await page.getByRole("link", { name: "Export Site" }).click();
    await expect(page).toHaveURL(`${SERVER}${EXPORT_URL}?site=${siteId}`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Export" }),
    ).toBeVisible();
    await expect(
      page.getByText("You can export any site of this company at any time."),
    ).toBeVisible();
    await expect(
      page.getByText("Nothing has been exported or requested yet."),
    ).toBeVisible();
    expect(await axeViolations(page), "axe on the screen").toEqual([]);

    const { name, entries } = await downloadZip(page);
    expect(name).toBe("studio-north.zip");
    const paths = Object.keys(entries);
    expect(paths[0]).toBe("README.md");
    expect(paths).toContain("site/index.html");
    expect(paths).toContain("site/site.css");
    expect(paths).toContain("data/spec.json");
    expect(paths.some((p) => p.startsWith("site/media/"))).toBe(true);
    expect(paths.some((p) => p.startsWith("site/data/"))).toBe(false);
    expect(paths.every((p) => !p.startsWith("/") && !p.includes(".."))).toBe(
      true,
    );
    // The stylesheet has the section CSS: the function really shipped it.
    expect(
      new TextDecoder().decode(entries["site/site.css"]).length,
    ).toBeGreaterThan(2000);
    // The fonts are in the site folder, with their licences, and the
    // stylesheet loads them by relative address (P9.10).
    expect(paths.some((p) => /^site\/fonts\/[a-z-]+\/.+\.woff2$/.test(p))).toBe(
      true,
    );
    expect(paths.some((p) => /^site\/fonts\/[a-z-]+\/OFL\.txt$/.test(p))).toBe(
      true,
    );
    expect(new TextDecoder().decode(entries["site/site.css"])).toMatch(
      /^@font-face\{font-family:"[^"]+";[^}]*src:url\("fonts\//,
    );
    // The bytes came from the media origin.
    const media = paths.find((p) => p.startsWith("site/media/"))!;
    expect(new TextDecoder().decode(entries[media])).toBe("e2e media bytes");

    // The audit row is written, and the screen shows it.
    await page.goto(EXPORT_URL);
    const log = page.getByRole("table", { name: "Export history" });
    await expect(log.getByRole("row")).toHaveCount(2);
    await expect(log).toContainText("Exported a site");
    await expect(log).toContainText("Administrator");
    await expect(log).toContainText("Version 1");
  });
});

test.describe("the client", () => {
  test.use({ storageState: CLIENT_STATE });

  test("cannot export while it is closed, asks, and cannot get past the route", async ({
    page,
  }) => {
    await blockOtherHosts(page);
    await page.goto(EXPORT_URL);
    await expect(
      page.getByText(
        "Export is not open yet. Ask the agency to open it, for example when you leave your plan.",
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Check Export" }),
    ).toHaveCount(0);
    // The history shows the client nothing of the administrator's export.
    await expect(
      page.getByText("Nothing has been exported or requested yet."),
    ).toBeVisible();
    expect(await axeViolations(page), "axe, closed").toEqual([]);

    // Straight at the route: refused, sent back with the reason, nothing sent.
    const direct = await page.request.post(`${SERVER}/api/export/download`, {
      form: { companyId: E2E_COMPANY_ID, siteId },
      maxRedirects: 0,
    });
    expect(direct.status()).toBe(303);
    expect(direct.headers()["location"]).toContain("failed=not_allowed");
    await page.goto(`${EXPORT_URL}?failed=not_allowed`);
    await expect(page.locator("main [role='alert']")).toHaveText(
      "You cannot export this site.",
    );

    await page
      .getByLabel("Note for the administrator (optional)")
      .fill("We are leaving the plan");
    await page.getByRole("button", { name: "Request Export" }).click();
    await expect(
      page.getByText(
        "Your request is with the agency. They will export the site for you or open export for you.",
      ),
    ).toBeVisible();
    await expect(page.locator("main").getByRole("button")).toHaveCount(0);
  });
});

test.describe("the administrator lets the client in", () => {
  test.use({ storageState: ADMIN_STATE });

  test("sees the request, opens access, marks it done", async ({ page }) => {
    await blockOtherHosts(page);
    await page.goto(EXPORT_URL);
    await expect(
      page.getByText("The client has asked for an export."),
    ).toBeVisible();
    await expect(
      page.getByRole("table", { name: "Export history" }),
    ).toContainText("We are leaving the plan");
    await page.getByRole("button", { name: "Allow Client Export" }).click();
    await expect(
      page.getByRole("button", { name: "Stop Client Export" }),
    ).toBeVisible();
    // Declining needs a reason.
    await page.getByRole("button", { name: "Decline Request" }).click();
    await expect(page.locator("main [role='alert']")).toContainText(
      "Reason for declining",
    );
    await page.getByRole("button", { name: "Mark Done" }).click();
    await expect(
      page.getByText("The client has asked for an export."),
    ).toHaveCount(0);
    expect(await axeViolations(page), "axe on the admin screen").toEqual([]);
  });
});

test.describe("the client, once let in", () => {
  test.use({ storageState: CLIENT_STATE });

  test("exports by themselves, and it is recorded as theirs", async ({
    page,
  }) => {
    await blockOtherHosts(page);
    await page.goto(EXPORT_URL);
    await expect(
      page.getByText(
        "The agency has opened export for you. You can export now.",
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Request Export" }),
    ).toHaveCount(0);
    const { name, entries } = await downloadZip(page);
    expect(name).toBe("studio-north.zip");
    expect(Object.keys(entries)).toContain("data/spec.json");
    await page.goto(EXPORT_URL);
    const log = page.getByRole("table", { name: "Export history" });
    await expect(log).toContainText("Client");
    await expect(log).toContainText("Exported a site");
    expect(await axeViolations(page), "axe, open").toEqual([]);
  });
});

test.describe("the administrator takes it back", () => {
  test.use({ storageState: ADMIN_STATE });

  test("closing export stops the client at the route", async ({
    page,
    browser,
  }) => {
    await blockOtherHosts(page);
    await page.goto(EXPORT_URL);
    await page.getByRole("button", { name: "Stop Client Export" }).click();
    await expect(
      page.getByRole("button", { name: "Allow Client Export" }),
    ).toBeVisible();
    const context = await browser.newContext({
      baseURL: SERVER,
      storageState: CLIENT_STATE,
    });
    const refused = await context.request.post(
      `${SERVER}/api/export/download`,
      { form: { companyId: E2E_COMPANY_ID, siteId }, maxRedirects: 0 },
    );
    expect(refused.status()).toBe(303);
    expect(refused.headers()["location"]).toContain("failed=not_allowed");
    await context.close();
  });
});

test.describe("a team member", () => {
  test.use({ storageState: TEAM_STATE });

  test("has no way to export", async ({ page }) => {
    await blockOtherHosts(page);
    await page.goto(`/companies/${E2E_COMPANY_ID}`);
    await expect(page.getByRole("link", { name: "Export Site" })).toHaveCount(
      0,
    );
    await page.goto(EXPORT_URL);
    await expect(
      page.getByText(
        "Only an administrator can export. Ask one if you need the package.",
      ),
    ).toBeVisible();
    await expect(page.locator("main").getByRole("button")).toHaveCount(0);
    await expect(page.getByRole("table")).toHaveCount(0);
    const direct = await page.request.post(`${SERVER}/api/export/download`, {
      form: { companyId: E2E_COMPANY_ID, siteId },
      maxRedirects: 0,
    });
    expect(direct.status()).toBe(303);
    expect(direct.headers()["location"]).toContain("failed=not_allowed");
  });
});
