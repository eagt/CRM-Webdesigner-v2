import { expect, test, type Page } from "@playwright/test";

/**
 * P2.10: layout bugs the screenshots exposed, which jsdom cannot see. Each test
 * failed before its CSS fix. They open the `variants` dev site
 * (`/dev/site/variants/<type>-<variant>`), at 1280px, with no network to other
 * hosts.
 */
test.use({ viewport: { width: 1280, height: 900 } });

async function open(page: Page, slug: string) {
  await page.route(
    (url) => url.hostname !== "localhost" && url.hostname !== "127.0.0.1",
    (route) => route.abort(),
  );
  await page.goto(`/dev/site/variants/${slug}`);
}

const boxes = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((els) =>
    els.map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y, width, height };
    }),
  );

test("services grid: cards have a gap between them", async ({ page }) => {
  await open(page, "services-grid");
  const [first, second] = await boxes(page, ".services--grid .services__item");
  expect(first && second).toBeTruthy();
  // Same row: the second card starts at least 16px after the first ends.
  expect(second!.x - (first!.x + first!.width)).toBeGreaterThanOrEqual(16);
});

test("services list: one service per row, full width", async ({ page }) => {
  await open(page, "services-list");
  const items = await boxes(page, ".services--list .services__item");
  expect(items.length).toBeGreaterThan(1);
  for (const item of items) {
    expect(item.x).toBeCloseTo(items[0]!.x, 0);
    expect(item.width).toBeCloseTo(items[0]!.width, 0);
  }
});

test("contact split: the details follow the intro, not the bottom of the form", async ({
  page,
}) => {
  await open(page, "contact-split");
  const [intro] = await boxes(page, ".contact--split .contact__intro");
  const [details] = await boxes(page, ".contact--split .contact__details");
  const gap = details!.y - (intro!.y + intro!.height);
  // The grid gap is 32px; the form is taller than both, so any extra would be
  // spread over the rows.
  expect(gap).toBeLessThanOrEqual(48);
});
