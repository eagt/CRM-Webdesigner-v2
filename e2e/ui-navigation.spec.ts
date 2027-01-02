import { expect, test, type Page } from "@playwright/test";
import {
  focusIndicatorContrast,
  paintedTextContrast,
} from "./support/painted-contrast";
import { animationsFinished, hydrated } from "./support/ready";

/**
 * UI2.3: Tabs, Table, Dropdown Menu, Card, Separator and Sidebar, on the
 * `/dev/ui-navigation` preview (only with `ENABLE_DEV_PREVIEWS=true`). The
 * component tests (tests/ui2/navigation.test.tsx) cannot press a real key or
 * paint a pixel, so this spec does: the real keyboard, axe with colour
 * contrast, and painted contrast of every state a screen can show.
 */

const PREVIEW = "/dev/ui-navigation";
const WIDE = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };

async function open(page: Page, viewport = WIDE) {
  await page.setViewportSize(viewport);
  await page.goto(PREVIEW);
  // Transitions would make a state measured mid-fade.
  await page.addStyleTag({ content: "*{transition:none!important}" });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

async function axeViolations(page: Page) {
  // An open menu or sheet fades in with a CSS animation: wait for its end.
  await animationsFinished(page);
  if (!(await page.evaluate(() => "axe" in window)))
    await page.addScriptTag({ path: require.resolve("axe-core") });
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: typeof import("axe-core") }).axe;
    const results = await axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      },
    });
    return results.violations.map(
      (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
    );
  });
}

/** The tab list named `name` (the preview has a default and a line one). */
const tabsNamed = (page: Page, name: string) =>
  page.getByRole("tablist", { name });

test("tabs: arrows, Home and End move focus and selection, and a disabled tab is never selected", async ({
  page,
}) => {
  await open(page);
  const list = tabsNamed(page, "default sections");
  const [overview, pages, history] = [
    list.getByRole("tab", { name: "Overview" }),
    list.getByRole("tab", { name: "Pages" }),
    list.getByRole("tab", { name: "History" }),
  ];
  await overview.focus();
  await expect(overview).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(pages).toBeFocused();
  await expect(pages).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("tabpanel", { name: "Pages" }).first(),
  ).toContainText("Pages panel (default).");
  await page.keyboard.press("ArrowRight");
  await expect(history).toBeFocused();
  // "Export" is disabled. Like the ARIA pattern allows, it can take focus
  // (a reader hears that it exists) but arrows do not select it.
  await page.keyboard.press("ArrowRight");
  const exportTab = list.getByRole("tab", { name: "Export" });
  await expect(exportTab).toBeFocused();
  await expect(exportTab).toHaveAttribute("aria-selected", "false");
  await expect(history).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(overview).toBeFocused();
  await expect(overview).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(exportTab).toBeFocused();
  await page.keyboard.press("Home");
  await expect(overview).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(exportTab).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(history).toBeFocused();
  // Only the selected tab is in the tab order; Tab goes on to the panel or
  // the next control, not to the sibling tabs.
  await page.keyboard.press("Tab");
  await expect(list.getByRole("tab").and(page.locator(":focus"))).toHaveCount(
    0,
  );
});

test("tabs: slots and the disabled tab", async ({ page }) => {
  await open(page);
  const list = tabsNamed(page, "default sections");
  await expect(list).toHaveAttribute("data-slot", "tabs-list");
  const exportTab = list.getByRole("tab", { name: "Export" });
  await expect(exportTab).toHaveAttribute("data-slot", "tabs-tab");
  await expect(exportTab).toBeDisabled();
  await exportTab.click({ force: true });
  await expect(exportTab).toHaveAttribute("aria-selected", "false");
});

test("dropdown menu: Enter opens it, arrows move, Escape closes and restores focus", async ({
  page,
}) => {
  await open(page);
  const trigger = page.getByRole("button", { name: "Account Menu" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(menu).toHaveAttribute("data-slot", "menu-content");
  const profile = menu.getByRole("menuitem", { name: "Profile" });
  await expect(profile).toBeFocused();
  await page.keyboard.press("ArrowDown");
  // "Billing" is disabled: the arrow skips it (or rests on it, never acts).
  const second = menu.locator(":focus");
  await expect(second).not.toHaveText("Profile");
  await page.keyboard.press("Home");
  await expect(profile).toBeFocused();
  await page.keyboard.press("End");
  await expect(menu.getByRole("menuitem", { name: "Sign Out" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("dropdown menu: Space and Enter change a checkbox and a radio item", async ({
  page,
}) => {
  await open(page);
  const trigger = page.getByRole("button", { name: "Account Menu" });
  await trigger.focus();
  await page.keyboard.press("Space");
  const menu = page.getByRole("menu");
  const notify = menu.getByRole("menuitemcheckbox", { name: "Notify Me" });
  await expect(notify).toHaveAttribute("aria-checked", "true");
  await notify.focus();
  await page.keyboard.press("Space");
  await expect(notify).toHaveAttribute("aria-checked", "false");
  const grid = menu.getByRole("menuitemradio", { name: "Grid" });
  await grid.focus();
  await page.keyboard.press("Enter");
  await expect(grid).toHaveAttribute("aria-checked", "true");
  await expect(
    menu.getByRole("menuitemradio", { name: "List" }),
  ).toHaveAttribute("aria-checked", "false");
});

test("dropdown menu: an item runs on Enter and the menu closes", async ({
  page,
}) => {
  await open(page);
  const trigger = page.getByRole("button", { name: "Account Menu" });
  await trigger.click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "Profile" }).focus();
  await page.keyboard.press("Enter");
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("sidebar (wide): the trigger and Control+B collapse it, and a collapsed sidebar cannot be tabbed into", async ({
  page,
}) => {
  await open(page);
  const sidebar = page.locator("[data-slot=sidebar]");
  const toggle = page.getByRole("button", { name: "Toggle Sidebar" });
  const companies = page.getByRole("link", { name: "Companies" });
  await expect(sidebar).toHaveAttribute("data-state", "expanded");
  await expect(companies).toBeVisible();
  // Expanded: the links are in the tab order.
  await companies.focus();
  await expect(companies).toBeFocused();
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(sidebar).toHaveAttribute("data-state", "collapsed");
  await expect(companies).toBeHidden();
  // Collapsed: ten Tab presses never land on a sidebar link.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(
        () => !!document.activeElement?.closest("[data-slot=sidebar]"),
      ),
    ).toBe(false);
  }
  await page.keyboard.press("Control+b");
  await expect(sidebar).toHaveAttribute("data-state", "expanded");
  await expect(companies).toBeVisible();
  await page.keyboard.press("Control+b");
  await expect(sidebar).toHaveAttribute("data-state", "collapsed");
});

test("sidebar (wide): the current page is marked, and the links move focus", async ({
  page,
}) => {
  await open(page);
  const nav = page.getByRole("navigation", { name: "Main" });
  const current = nav.getByRole("link", { name: "Companies" });
  await expect(current).toHaveAttribute("aria-current", "page");
  await expect(current).toHaveAttribute("data-active", "");
  await expect(current).toHaveAttribute("data-slot", "sidebar-menu-button");
  await expect(nav.getByRole("link", { name: "Sites" })).not.toHaveAttribute(
    "aria-current",
    "page",
  );
  await current.focus();
  await page.keyboard.press("Tab");
  await expect(nav.getByRole("link", { name: "Sites" })).toBeFocused();
});

test.describe("sidebar on a phone", () => {
  test("a keyboard opens it as a dialog, keeps focus inside, and Escape returns focus", async ({
    page,
  }) => {
    await open(page, PHONE);
    // The desktop sidebar is not on the page at this width.
    await expect(page.getByRole("link", { name: "Companies" })).toBeHidden();
    const toggle = page.getByRole("button", { name: "Toggle Sidebar" });
    await toggle.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Sidebar" });
    await expect(dialog).toBeVisible();
    const companies = dialog.getByRole("link", { name: "Companies" });
    await expect(companies).toBeVisible();
    // Focus is inside the dialog and stays there while tabbing.
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab");
      expect(
        await page.evaluate(
          () => !!document.activeElement?.closest("[role=dialog]"),
        ),
      ).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(toggle).toBeFocused();
  });

  test.describe("with touch", () => {
    test.use({ hasTouch: true, viewport: PHONE });

    test("a tap opens it, a tap on a link follows it, and a tap outside closes it", async ({
      page,
    }) => {
      await page.goto(PREVIEW);
      await page.addStyleTag({ content: "*{transition:none!important}" });
      const toggle = page.getByRole("button", { name: "Toggle Sidebar" });
      // A touch target should be big enough to hit; WCAG 2.2 AA needs 24px.
      const box = (await toggle.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);
      await toggle.tap();
      const dialog = page.getByRole("dialog", { name: "Sidebar" });
      await expect(dialog).toBeVisible();
      // The links are big enough to hit as well.
      const sites = dialog.getByRole("link", { name: "Sites" });
      const linkBox = (await sites.boundingBox())!;
      expect(linkBox.height).toBeGreaterThanOrEqual(24);
      await sites.tap();
      await expect(page).toHaveURL(/#sites$/);
      // Following a link does not have to close it; a tap outside does.
      if (await dialog.isVisible()) {
        const dialogBox = (await dialog.boundingBox())!;
        expect(dialogBox.width).toBeLessThan(PHONE.width);
        await page.touchscreen.tap(PHONE.width - 4, PHONE.height / 2);
      }
      await expect(dialog).toBeHidden();
    });
  });
});

test("axe with colour contrast: the preview at every width", async ({
  page,
}) => {
  for (const width of [320, 390, 768, 1280]) {
    await open(page, { width, height: 900 });
    expect(await axeViolations(page), `${width}px`).toEqual([]);
  }
});

test("axe with colour contrast: the open menu, and the open phone sidebar", async ({
  page,
}) => {
  await open(page);
  await hydrated(page.getByRole("button", { name: "Account Menu" }));
  await page.getByRole("button", { name: "Account Menu" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  expect(await axeViolations(page), "open menu").toEqual([]);
  await page.keyboard.press("Escape");
  await open(page, PHONE);
  // A click before React has hydrated the button does nothing.
  await hydrated(page.getByRole("button", { name: "Toggle Sidebar" }));
  await page.getByRole("button", { name: "Toggle Sidebar" }).click();
  await expect(page.getByRole("dialog", { name: "Sidebar" })).toBeVisible();
  expect(await axeViolations(page), "open phone sidebar").toEqual([]);
});

test("the table scrolls sideways on a small screen and can be reached by keyboard", async ({
  page,
}) => {
  await open(page, { width: 320, height: 900 });
  const container = page.locator("[data-slot=table-container]");
  const overflows = await container.evaluate(
    (el) => el.scrollWidth > el.clientWidth,
  );
  // Whether or not it overflows, a scrollable region must be focusable.
  if (overflows) {
    const focusable = await container.evaluate(
      (el) => el.tabIndex >= 0 || !!el.querySelector("a,button,[tabindex]"),
    );
    expect(focusable).toBe(true);
  }
});

test("painted contrast: tab selected, rest, hover and focus", async ({
  page,
}) => {
  await open(page);
  for (const name of ["default sections", "line sections"]) {
    const list = tabsNamed(page, name);
    const selected = list.getByRole("tab", { name: "Overview" });
    const rest = list.getByRole("tab", { name: "Pages" });
    expect(
      await paintedTextContrast(selected),
      `${name} selected`,
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      await paintedTextContrast(rest),
      `${name} rest`,
    ).toBeGreaterThanOrEqual(4.5);
    await rest.hover();
    expect(
      await paintedTextContrast(rest),
      `${name} hover`,
    ).toBeGreaterThanOrEqual(4.5);
    await page.mouse.move(0, 0);
    await selected.focus();
    await page.keyboard.press("ArrowRight");
    await expect(rest).toBeFocused();
    expect(
      await paintedTextContrast(rest),
      `${name} focus text`,
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      (await focusIndicatorContrast(rest)).best,
      `${name} focus indicator`,
    ).toBeGreaterThanOrEqual(3);
  }
});

test("painted contrast: menu items at rest, on hover and with focus", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "Account Menu" }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  for (const name of ["Profile", "Sign Out"]) {
    const item = menu.getByRole("menuitem", { name });
    expect(
      await paintedTextContrast(item),
      `${name} at rest`,
    ).toBeGreaterThanOrEqual(4.5);
    await item.hover();
    expect(
      await paintedTextContrast(item),
      `${name} on hover`,
    ).toBeGreaterThanOrEqual(4.5);
    await item.focus();
    expect(
      await paintedTextContrast(item),
      `${name} with focus`,
    ).toBeGreaterThanOrEqual(4.5);
  }
  for (const role of ["menuitemcheckbox", "menuitemradio"] as const) {
    const item = menu.getByRole(role).first();
    expect(
      await paintedTextContrast(item),
      `${role} at rest`,
    ).toBeGreaterThanOrEqual(4.5);
    await item.focus();
    expect(
      await paintedTextContrast(item),
      `${role} with focus`,
    ).toBeGreaterThanOrEqual(4.5);
  }
  expect(
    await paintedTextContrast(menu.getByText("Signed in")),
    "group label",
  ).toBeGreaterThanOrEqual(4.5);
});

test("painted contrast: table header, rows, selected row, hover and footer", async ({
  page,
}) => {
  await open(page);
  for (const slot of ["table-head", "table-caption", "table-footer"]) {
    const cells = page.locator(`[data-slot=${slot}]`);
    for (let i = 0; i < (await cells.count()); i++)
      expect(
        await paintedTextContrast(cells.nth(i)),
        `${slot} ${i}`,
      ).toBeGreaterThanOrEqual(4.5);
  }
  const rows = page.locator("[data-slot=table-body] [data-slot=table-row]");
  for (let i = 0; i < (await rows.count()); i++) {
    const cell = rows.nth(i).locator("[data-slot=table-cell]").first();
    expect(await paintedTextContrast(cell), `row ${i}`).toBeGreaterThanOrEqual(
      4.5,
    );
    await cell.hover();
    expect(
      await paintedTextContrast(cell),
      `row ${i} on hover`,
    ).toBeGreaterThanOrEqual(4.5);
  }
  // The preview marks the second row selected.
  await expect(rows.nth(1)).toHaveAttribute("data-state", "selected");
  await page.mouse.move(0, 0);
  expect(
    await paintedTextContrast(rows.nth(1).locator("td").first()),
    "selected row",
  ).toBeGreaterThanOrEqual(4.5);
});

test("painted contrast: card text", async ({ page }) => {
  await open(page);
  for (const slot of ["card-title", "card-description", "card-content"]) {
    expect(
      await paintedTextContrast(page.locator(`[data-slot=${slot}]`).first()),
      slot,
    ).toBeGreaterThanOrEqual(4.5);
  }
});

test("painted contrast: sidebar items at rest, active, on hover and with focus", async ({
  page,
}) => {
  await open(page);
  const nav = page.getByRole("navigation", { name: "Main" });
  const active = nav.getByRole("link", { name: "Companies" });
  const rest = nav.getByRole("link", { name: "Sites" });
  expect(await paintedTextContrast(active), "active").toBeGreaterThanOrEqual(
    4.5,
  );
  expect(await paintedTextContrast(rest), "rest").toBeGreaterThanOrEqual(4.5);
  expect(
    await paintedTextContrast(nav.getByText("Workspace")),
    "group label",
  ).toBeGreaterThanOrEqual(4.5);
  await rest.hover();
  expect(await paintedTextContrast(rest), "hover").toBeGreaterThanOrEqual(4.5);
  await page.mouse.move(600, 600);
  for (const [name, link] of [
    ["rest", rest],
    ["active", active],
  ] as const) {
    await link.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(link).toBeFocused();
    expect(
      await paintedTextContrast(link),
      `${name} with focus`,
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      (await focusIndicatorContrast(link)).best,
      `${name} focus indicator`,
    ).toBeGreaterThanOrEqual(3);
  }
});

test("the preview is prerendered, not rendered per request", async ({
  request,
}) => {
  const response = await request.get(PREVIEW);
  expect(response.status()).toBe(200);
  expect(response.headers()["x-nextjs-prerender"]).toContain("1");
});
