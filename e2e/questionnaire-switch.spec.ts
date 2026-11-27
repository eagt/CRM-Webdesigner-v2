import { expect, test } from "@playwright/test";

/**
 * P3.8a: /questionnaire is served only with ENABLE_QUESTIONNAIRE=true (a
 * stopgap until P5.1 gates it behind sign-in).
 *
 * One build, two servers (`playwright.config.ts`): the default server on port
 * 3100 has the flag on, which is what every other questionnaire e2e and
 * screenshot test uses; the second one serves the same build on port 3101
 * with it off. The flag is read when serving, so no second build is needed.
 *
 * The switch hides the page only. A server action is found by its id, not by
 * the page's address, so the proxy cannot stop one; `generateSiteAction`
 * refuses anonymous callers by itself (P3.8,
 * tests/crm/generation-no-anonymous.test.ts).
 */

const FLAG_OFF = "http://localhost:3101";

test.describe("with the switch on", () => {
  test("/questionnaire is served and shows the form", async ({ page }) => {
    const response = await page.goto("/questionnaire");
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
  });
});

test.describe("with the switch off", () => {
  test.use({ baseURL: FLAG_OFF });

  for (const path of ["/questionnaire", "/questionnaire/"]) {
    test(`${path} is a 404`, async ({ request }) => {
      expect((await request.get(path)).status()).toBe(404);
    });
  }

  test("a browser sees the 404 page, and the rest of the app still works", async ({
    page,
  }) => {
    const response = await page.goto("/questionnaire");
    expect(response?.status()).toBe(404);
    await expect(page.getByText("could not be found")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Next$/ })).toHaveCount(0);
    expect((await page.goto("/"))?.status()).toBe(200);
  });
});
