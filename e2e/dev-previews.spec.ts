import { expect, test } from "@playwright/test";

/**
 * P3.8: the /dev preview pages (`/dev/generation/<state>`, `/dev/site/...`,
 * and since P7.5 `/dev/site-import/<state>`) exist only with
 * ENABLE_DEV_PREVIEWS=true.
 *
 * One build, two servers (`playwright.config.ts`): the default server has the
 * flag on, so every other e2e and screenshot test can open the previews; the
 * second one serves the same build on port 3101 with the flag off. That also
 * covers the case a build alone cannot: a build made WITH the flag, served
 * without it, still answers 404. A build made without the flag prerenders no
 * preview; that is checked by hand (docs/testing.md), because it needs a
 * second build.
 */

const FLAG_OFF = "http://localhost:3101";

const PREVIEWS = [
  "/dev/generation/done",
  "/dev/generation/working",
  "/dev/site/valid-studio",
  "/dev/site/valid-studio/services",
  "/dev/site-import/suggested",
  "/dev/import-screen/done",
  "/dev/ui-button",
  "/dev/ui-feedback",
  "/dev/ui-navigation",
  "/dev/ui-form-pattern",
];

test.describe("with the flag on", () => {
  for (const path of PREVIEWS) {
    test(`${path} is served`, async ({ request }) => {
      expect((await request.get(path)).status()).toBe(200);
    });
  }

  // Bug fix: `state in PREVIEW_STATES` found `constructor` and `toString` on
  // the prototype and tried to render them as a state.
  for (const name of ["constructor", "toString", "hasOwnProperty", "nope"]) {
    test(`/dev/generation/${name} is a 404, not a state`, async ({
      request,
    }) => {
      const response = await request.get(`/dev/generation/${name}`);
      expect(response.status()).toBe(404);
      expect(await response.text()).toContain("could not be found");
    });
  }

  test("an unknown fixture and page are still a 404", async ({ request }) => {
    expect((await request.get("/dev/site/nope")).status()).toBe(404);
    expect((await request.get("/dev/site/valid-studio/nope")).status()).toBe(
      404,
    );
  });
});

test.describe("with the flag off", () => {
  test.use({ baseURL: FLAG_OFF });

  for (const path of [...PREVIEWS, "/dev/generation/constructor", "/dev"]) {
    test(`${path} is a 404`, async ({ request }) => {
      expect((await request.get(path)).status()).toBe(404);
    });
  }

  test("the 404 page is shown to a browser, and the rest of the app still works", async ({
    page,
  }) => {
    const response = await page.goto("/dev/generation/done");
    expect(response?.status()).toBe(404);
    await expect(page.getByText("could not be found")).toBeVisible();
    expect((await page.goto("/"))?.status()).toBe(200);
  });
});
