import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { publishSiteFor, unpublishSiteFor } from "../src/crm/publish-site";
import { createSite, getSite, saveSite } from "../src/crm/site-repository";
import type { Database } from "../src/types/database.types";
import {
  E2E_AUTHOR_ID,
  E2E_COMPANY_ID,
  E2E_ORGANISATION_ID,
  removeTestOrganisation,
  requireLocalStack,
  seedTestOrganisation,
  type LocalStack,
} from "./support/e2e-stack";

/**
 * P11.2 in a real browser, against the real server and database: a site that
 * is published opens at /live/<site id>/ for a visitor with no sign-in; the
 * live version is what shows, not a newer draft; an unpublished site is a 404;
 * and the server that has the switch off (PUBLIC_SITES_ENABLED) serves nothing.
 */

const ON = "http://localhost:3100";
const OFF = "http://localhost:3101";

test.describe.configure({ mode: "serial" });

let stack: LocalStack;
let siteId: string;
let actor: Parameters<typeof publishSiteFor>[0];

test.beforeAll(async () => {
  stack = requireLocalStack();
  await seedTestOrganisation(stack, {
    baseUrl: "http://127.0.0.1:9/v1",
    model: "unused",
  });
  const db = createClient<Database>(stack.apiUrl, stack.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const spec = JSON.parse(
    readFileSync(
      join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
      "utf8",
    ),
  );
  // The fixture's warning colour is a hair under AA, which the gate blocks.
  spec.design.tokens.colors.states.warning = "#8f4d00";
  spec.meta.name = "Live Studio Name";
  const site = await createSite(db, {
    organisationId: E2E_ORGANISATION_ID,
    companyId: E2E_COMPANY_ID,
    authorId: E2E_AUTHOR_ID,
    spec,
    changeSummary: "First draft",
  });
  siteId = site.id;
  actor = {
    db,
    organisationId: E2E_ORGANISATION_ID,
    companyId: E2E_COMPANY_ID,
    authorId: E2E_AUTHOR_ID,
  };
});

test.afterAll(async () => {
  if (stack) await removeTestOrganisation(stack);
});

test("nothing is served before the site is published", async ({ request }) => {
  const res = await request.get(`${ON}/live/${siteId}/`);
  expect(res.status()).toBe(404);
  expect(res.headers()["cache-control"]).toBe("no-store");
});

test("a published site opens for a visitor with no sign-in, as its live version", async ({
  page,
  request,
}) => {
  const published = await publishSiteFor(actor, { siteId, version: 1 });
  expect(published.ok).toBe(true);
  // A newer version is edited afterwards: it must not show.
  const now = await getSite(actor.db, {
    organisationId: E2E_ORGANISATION_ID,
    siteId,
  });
  const newer = structuredClone(now.current.spec);
  newer.meta.name = "Newer Draft Name";
  await saveSite(actor.db, {
    organisationId: E2E_ORGANISATION_ID,
    siteId,
    baseVersion: now.current.version,
    spec: newer,
    authorId: E2E_AUTHOR_ID,
    changeSummary: "Draft",
  });

  const res = await request.get(`${ON}/live/${siteId}/`);
  expect(res.status()).toBe(200);
  expect(res.headers()["cache-control"]).toContain("s-maxage=30");
  expect(res.headers()["content-type"]).toContain("text/html");
  const html = await res.text();
  expect(html).toContain("Live Studio Name");
  expect(html).not.toContain("Newer Draft Name");

  await page.goto(`${ON}/live/${siteId}/`);
  await expect(page.locator("main")).toBeVisible();
  // A page that is not the site's is a 404.
  expect(
    (await request.get(`${ON}/live/${siteId}/no-such-page/`)).status(),
  ).toBe(404);
});

test("a published site has its canonical address, sitemap, robots.txt and redirects (P11.4)", async ({
  request,
}) => {
  const base = `${ON}/live/${siteId}`;
  const home = await (await request.get(`${base}/`)).text();
  expect(home).toContain(`<link rel="canonical" href="${base}"/>`);

  const sitemap = await request.get(`${base}/sitemap.xml`);
  expect(sitemap.status()).toBe(200);
  expect(sitemap.headers()["content-type"]).toContain("application/xml");
  const xml = await sitemap.text();
  expect(xml).toContain(`<loc>${base}</loc>`);
  expect(xml).toContain(`<loc>${base}/services</loc>`);

  const robots = await request.get(`${base}/robots.txt`);
  expect(robots.status()).toBe(200);
  expect(robots.headers()["content-type"]).toContain("text/plain");
  expect(await robots.text()).toContain(`Sitemap: ${base}/sitemap.xml`);

  // The fixture redirects /old-services to /services: a 301 under the site.
  const moved = await request.get(`${base}/old-services`, {
    maxRedirects: 0,
  });
  expect(moved.status()).toBe(301);
  expect(moved.headers()["location"]).toBe(`/live/${siteId}/services`);
});

test("unpublishing stops serving at once", async ({ request }) => {
  expect((await unpublishSiteFor(actor, { siteId })).ok).toBe(true);
  const res = await request.get(`${ON}/live/${siteId}/`);
  expect(res.status()).toBe(404);
});

test("the server with the switch off serves nothing, even a published site", async ({
  request,
}) => {
  expect((await publishSiteFor(actor, { siteId, version: 1 })).ok).toBe(true);
  expect((await request.get(`${OFF}/live/${siteId}/`)).status()).toBe(404);
  expect((await request.get(`${ON}/live/${siteId}/`)).status()).toBe(200);
});
