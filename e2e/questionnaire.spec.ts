import { expect, test, type Page } from "@playwright/test";
import {
  next,
  openQuestionnaire,
  QUESTIONNAIRE_PATH,
  STEP_FILLERS,
} from "./support/questionnaire";

/**
 * P3.1: the questionnaire in a real browser, with nothing from other hosts
 * (no fonts, no images, no scripts): the flow end to end, the keyboard,
 * validation, the colour and font feedback, and the accessibility checks
 * jsdom cannot make (contrast, reflow, target size), with axe-core running in
 * the page.
 */

const WIDTHS = [320, 390, 1280];

/** Run axe (WCAG 2.2 A and AA, with colour contrast) on the page and return what it found. */
async function axeViolations(page: Page) {
  await page.addScriptTag({ path: require.resolve("axe-core") });
  return page.evaluate(async () => {
    // axe-core adds itself to window.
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

async function walkSteps(page: Page, until: number) {
  for (const step of STEP_FILLERS.slice(0, until)) {
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      step.heading,
    );
    await step.fill(page);
    await next(page);
  }
}

test.describe("questionnaire flow", () => {
  test("the browser Back button goes back one step at a time and keeps the answers", async ({
    page,
  }) => {
    await openQuestionnaire(page);
    await walkSteps(page, 3);
    const heading = page.getByRole("heading", { level: 2 });
    await expect(heading).toHaveText(STEP_FILLERS[3]!.heading);
    for (const step of [2, 1, 0]) {
      await page.goBack();
      await expect(heading).toHaveText(STEP_FILLERS[step]!.heading);
    }
    await expect(page).toHaveURL(new RegExp(`${QUESTIONNAIRE_PATH}$`));
    await expect(page.getByLabel(/business name/i)).toHaveValue(
      "Fennel & Flour Bakery",
    );
    await next(page);
    await expect(heading).toHaveText(STEP_FILLERS[1]!.heading);
  });

  test("a person completes every step and finishes, with no request to another host", async ({
    page,
  }) => {
    const attempts = await openQuestionnaire(page);
    await walkSteps(page, STEP_FILLERS.length);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText("Review");
    await expect(page.getByText("Fennel & Flour Bakery")).toBeVisible();
    await expect(
      page.getByText("Home, About, Services, Contact"),
    ).toBeVisible();
    await expect(page.getByText("English (UK)")).toBeVisible();
    await page.getByRole("button", { name: "Finish Questionnaire" }).click();
    await expect(
      page.getByRole("heading", { name: "Your answers are complete" }),
    ).toBeVisible();
    expect(attempts).toEqual([]);
  });

  test("asking for the site with no sign-in and no AI key says so in plain words, keeps the answers and never leaves the machine (P3.6)", async ({
    page,
  }) => {
    const attempts = await openQuestionnaire(page);
    await walkSteps(page, STEP_FILLERS.length);
    await page.getByRole("button", { name: "Finish Questionnaire" }).click();
    await page.getByRole("button", { name: "Write My Site" }).click();
    // The real server action answers; until auth exists (P5) nobody is signed in.
    const heading = page.getByRole("heading", { level: 2 });
    await expect(heading).toHaveText("You are not signed in");
    await expect(heading).toBeFocused();
    await expect(page.getByText(/nothing was saved/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Try Again" })).toBeVisible();
    // Nothing is lost: back to the form, with the values still in it.
    await page.getByRole("button", { name: "Edit Answers" }).click();
    await expect(page.getByLabel(/^Business name/)).toHaveValue(
      "Fennel & Flour Bakery",
    );
    expect(attempts).toEqual([]);
  });

  test("Back keeps the answers; Edit on the review changes one step", async ({
    page,
  }) => {
    await openQuestionnaire(page);
    await walkSteps(page, 2);
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      "Services",
    );
    await expect(page.getByLabel(/^Service 3 name/)).toHaveValue("Wholesale");
    await next(page);
    await walkSteps2(page);
    await page.getByRole("button", { name: "Edit Services" }).click();
    await page.getByLabel(/^Service 2 name/).fill("Wedding cakes");
    for (let i = 0; i < 5; i += 1) await next(page);
    await expect(page.getByText("Wedding cakes")).toBeVisible();
  });

  test("the whole questionnaire works with the keyboard alone", async ({
    page,
  }) => {
    await openQuestionnaire(page);
    await page.getByLabel(/^Business name/).focus();
    await page.keyboard.type("Ash Plumbing");
    await page.keyboard.press("Tab");
    await page.keyboard.type("Plumbing for homes.");
    // An email or a phone number is needed (P3.23): the phone alone is enough.
    await page.getByLabel(/^Contact email/).focus();
    await page.keyboard.press("Tab");
    await expect(page.getByLabel(/^Contact phone/)).toBeFocused();
    await page.keyboard.type("+44 117 496 0123");
    // Enter in a one-line field submits the step; the description is a textarea.
    await page.getByLabel(/^Tagline/).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      "Services",
    );
    await expect(page.getByRole("heading", { level: 2 })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByLabel(/^Service 1 name/)).toBeFocused();
    await page.keyboard.type("Boiler repair");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      "Audience",
    );
    await page.getByLabel(/^Who are your customers/).focus();
    await page.keyboard.type("Homeowners");
    // Checkboxes: Tab through the group, Space ticks. Several can be ticked.
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Space");
    await expect(page.getByLabel(/^Book a visit/)).toBeChecked();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Space");
    await expect(page.getByLabel(/^Get in touch/)).toBeChecked();
    await expect(page.getByLabel(/^Book a visit/)).toBeChecked();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      "Tone of Voice",
    );
  });
});

test.describe("validation", () => {
  test("a step with problems stays put, announces them and focuses the summary", async ({
    page,
  }) => {
    await openQuestionnaire(page);
    await next(page);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      "Your Business",
    );
    const summary = page.getByRole("alert").filter({ hasText: "to fix" });
    await expect(summary).toBeFocused();
    await expect(summary).toContainText("There are 3 things to fix");
    await summary.getByRole("link", { name: /Business name/ }).click();
    await expect(page.getByLabel(/^Business name/)).toBeFocused();
    await expect(page.getByLabel(/^Business name/)).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });

  test("an email or a phone number is needed, and one is enough (P3.23)", async ({
    page,
  }) => {
    await openQuestionnaire(page);
    await page.getByLabel(/^Business name/).fill("Ash");
    await page.getByLabel(/^What does the business do/).fill("Plumbing");
    await page.getByLabel(/^Where are you based/).fill("Bristol");
    // Said before anything is pressed.
    await expect(
      page.getByRole("group", { name: "How can customers contact you?" }),
    ).toContainText("One is enough");
    await next(page);
    await expect(page.locator("#q-business-email-error")).toHaveText(
      "Enter an email address or a phone number. One is enough.",
    );
    await checkPage(page, "business with no contact");
    await page
      .getByRole("alert")
      .filter({ hasText: "to fix" })
      .getByRole("link", { name: /Contact email/ })
      .click();
    await expect(page.getByLabel(/^Contact email/)).toBeFocused();
    await page.getByLabel(/^Contact phone/).fill("+44 117 496 0123");
    await next(page);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      "Services",
    );
  });

  test("a wrong value is explained next to its field", async ({ page }) => {
    await openQuestionnaire(page);
    await page.getByLabel(/^Business name/).fill("Ash");
    await page.getByLabel(/^What does the business do/).fill("Plumbing");
    await page.getByLabel(/^Contact email/).fill("not-an-email");
    await next(page);
    // The message is next to the field (and repeated in the summary).
    await expect(page.locator("#q-business-email-error")).toHaveText(
      "Enter an email address such as hello@example.com.",
    );
    await expect(page.getByLabel(/^Contact email/)).toHaveAttribute(
      "aria-describedby",
      /q-business-email-error/,
    );
  });
});

test.describe("brand style feedback", () => {
  test("warns about a pale colour and an unlisted font", async ({ page }) => {
    await openQuestionnaire(page);
    await walkSteps(page, 5);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      "Brand Style",
    );
    await page.getByLabel(/^Brand colour/).fill("#ffeb3b");
    await expect(page.locator('[data-feedback="adjusted"]')).toContainText(
      "too light to read",
    );
    await page.getByLabel(/^Modern/).check();
    await page.getByLabel(/^A font you would like/).fill("Papyrus");
    await expect(page.locator('[data-feedback="unlisted"]')).toContainText(
      'We do not have "Papyrus" on our font list',
    );
    await page.getByLabel(/^A font you would like/).fill("inter");
    await expect(page.locator('[data-feedback="curated"]')).toContainText(
      "Inter is on our font list",
    );
    await page.getByLabel(/^Brand colour/).fill("#1d4ed8");
    await expect(page.locator('[data-feedback="ok"]')).toBeVisible();
  });
});

test.describe("accessibility in the browser", () => {
  for (const width of WIDTHS) {
    test(`every step at ${width}px: no horizontal scroll, targets of 24px, no axe violations (contrast included)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await openQuestionnaire(page);
      for (const step of STEP_FILLERS) {
        await expect(page.getByRole("heading", { level: 2 })).toHaveText(
          step.heading,
        );
        await step.fill(page);
        await checkPage(page, `${step.id} at ${width}px`);
        await next(page);
      }
      await expect(page.getByRole("heading", { level: 2 })).toHaveText(
        "Review",
      );
      await checkPage(page, `review at ${width}px`);
    });
  }

  test("the check can fail: it reports low-contrast text it is given", async ({
    page,
  }) => {
    await openQuestionnaire(page);
    await page.evaluate(() => {
      const note = document.createElement("p");
      note.textContent = "Pale grey on white";
      note.style.color = "#cccccc";
      document.querySelector("main")?.append(note);
    });
    const found = await axeViolations(page);
    expect(found.map((v) => v.id)).toContain("color-contrast");
  });

  test("the error summary and the feedback boxes pass axe too", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await openQuestionnaire(page);
    await next(page);
    await expect(
      page.getByRole("alert").filter({ hasText: "to fix" }),
    ).toBeVisible();
    await checkPage(page, "business with errors");
    await page.goto(QUESTIONNAIRE_PATH);
    await walkSteps(page, 5);
    await page.getByLabel(/^Brand colour/).fill("#ffeb3b");
    await page.getByLabel(/^Modern/).check();
    await page.getByLabel(/^A font you would like/).fill("Papyrus");
    await checkPage(page, "brand with warnings");
  });

  test("every control shows a visible focus ring", async ({ page }) => {
    await openQuestionnaire(page);
    await page.getByLabel(/^Business name/).focus();
    for (let i = 0; i < 8; i += 1) {
      // The shadcn controls draw their ring as a box shadow (a 3px ring and a
      // solid border); links and the summary keep an outline. A Button fades
      // its ring in (`transition-all`), so poll until it is there.
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const el = document.activeElement as HTMLElement;
              const style = getComputedStyle(el);
              const outline =
                style.outlineStyle === "solid" &&
                parseFloat(style.outlineWidth) >= 2;
              const shadow =
                style.boxShadow !== "none" &&
                /\b[3-9]px\b/.test(style.boxShadow);
              return outline || shadow
                ? "ring"
                : `no ring on ${el.tagName} ${el.id || (el.textContent ?? "").trim().slice(0, 20)}`;
            }),
          { timeout: 2000 },
        )
        .toBe("ring");
      await page.keyboard.press("Tab");
    }
  });
});

/** The three browser-only checks on the current screen. */
async function checkPage(page: Page, where: string) {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow, `${where}: horizontal scroll`).toBeLessThanOrEqual(0);

  // WCAG 2.2 AA asks for 24px (2.5.8); the shadcn controls are 36 to 40px high.
  // A tick box or a radio is 16px with a wider hit area (the preset) and its
  // label beside it, so those two are left out (as in e2e/admin.spec.ts).
  const small = await page.evaluate(() => {
    const found: string[] = [];
    const controls = document.querySelectorAll<HTMLElement>(
      "button, a[href], select, textarea, input",
    );
    for (const control of controls) {
      if (["checkbox", "radio"].includes(control.getAttribute("role") ?? "")) {
        continue;
      }
      const { width, height } = control.getBoundingClientRect();
      if (width <= 1 && height <= 1) continue; // visually hidden
      if (width < 24 || height < 24) {
        found.push(
          `${control.tagName.toLowerCase()} "${(control.textContent || (control as HTMLInputElement).name || "").trim().slice(0, 30)}" ${Math.round(width)}x${Math.round(height)}`,
        );
      }
    }
    return found;
  });
  expect(small, `${where}: targets under 24px`).toEqual([]);

  expect(await axeViolations(page), `${where}: axe`).toEqual([]);
}

/** Services onward, for the Back/Edit test (the first two steps are already done). */
async function walkSteps2(page: Page) {
  for (const step of STEP_FILLERS.slice(2)) {
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      step.heading,
    );
    await step.fill(page);
    await next(page);
  }
}

test.describe("generation screen in the browser (P3.6)", () => {
  const STATES = [
    "working",
    "working-section",
    "error-ai-not-set-up",
    "error-saved-answers",
    "error-conflict",
    "done",
    "done-warnings",
  ];
  for (const width of WIDTHS) {
    test(`every state at ${width}px: no horizontal scroll, targets of 24px, no axe violations (contrast included)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const state of STATES) {
        await page.goto(`/dev/generation/${state}`);
        await expect(page.getByRole("heading", { level: 2 })).toBeVisible();
        expect(await axeViolations(page), state).toEqual([]);
        const overflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        );
        expect(overflow, `${state}: horizontal scroll`).toBeLessThanOrEqual(0);
        for (const control of await page.getByRole("button").all()) {
          const box = await control.boundingBox();
          expect(
            box?.height ?? 0,
            `${state}: button height`,
          ).toBeGreaterThanOrEqual(24);
          expect(
            box?.width ?? 0,
            `${state}: button width`,
          ).toBeGreaterThanOrEqual(24);
        }
      }
    });
  }
});

// UI4.4b: the import screens and the confirm step, on the shadcn components.
// Fixed data on the previews: no site is read, no server, no AI. The target
// size is 24px (WCAG 2.2 AA 2.5.8), as for the other migrated screens; a tick
// or a radio (16px, wider hit area) is left out.
test.describe("import screens in the browser (UI4.4b)", () => {
  const PAGES = [
    ...[
      "address",
      "address-error",
      "reading",
      "confirm-notes",
      "failed",
      "done",
      "again-ready",
      "again-failed",
      "again-done",
    ].map((state) => `/dev/import-screen/${state}`),
    ...["suggested", "adjusted", "nothing-found"].map(
      (state) => `/dev/site-import/${state}`,
    ),
  ];
  for (const width of WIDTHS) {
    test(`every state at ${width}px: no horizontal scroll, targets of 24px, no axe violations (contrast included)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const path of PAGES) {
        await page.goto(path);
        await expect(
          page.getByRole("heading", { level: 2 }).first(),
        ).toBeVisible();
        expect(await axeViolations(page), path).toEqual([]);
        const overflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        );
        expect(overflow, `${path}: horizontal scroll`).toBeLessThanOrEqual(0);
        for (const control of [
          ...(await page.getByRole("button").all()),
          ...(await page.getByRole("link").all()),
        ]) {
          const box = await control.boundingBox();
          expect(
            box?.height ?? 0,
            `${path}: target height`,
          ).toBeGreaterThanOrEqual(24);
          expect(
            box?.width ?? 0,
            `${path}: target width`,
          ).toBeGreaterThanOrEqual(24);
        }
      }
    });
  }
});

// P3.24: the booking and shop links (the look at the seven widths is in
// screenshots/questionnaire.spec.ts).
test.describe("the booking and shop links (P3.24)", () => {
  async function toAudience(page: Page) {
    await openQuestionnaire(page);
    await walkSteps(page, 2);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      "Audience",
    );
  }

  test("each link shows only while its goal is ticked", async ({ page }) => {
    await toAudience(page);
    await expect(page.getByLabel(/^Booking link/)).toHaveCount(0);
    await expect(page.getByLabel(/^Shop link/)).toHaveCount(0);
    await page.getByLabel(/^Book a visit or appointment/).check();
    await expect(page.getByLabel(/^Booking link/)).toBeVisible();
    await expect(page.getByLabel(/^Shop link/)).toHaveCount(0);
    await page.getByLabel(/^Book a visit or appointment/).uncheck();
    await expect(page.getByLabel(/^Booking link/)).toHaveCount(0);
  });

  test("an address that is not https is refused next to the field", async ({
    page,
  }) => {
    await toAudience(page);
    await page.getByLabel(/^Who are your customers/).fill("Neighbours");
    await page.getByLabel(/^Book a visit or appointment/).check();
    await page.getByLabel(/^Booking link/).fill("http://book.example/visit");
    await next(page);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      "Audience",
    );
    await expect(page.locator("#q-audience-bookingLink-error")).toContainText(
      "starts with https://",
    );
  });

  for (const width of WIDTHS) {
    test(`audience and review steps with both links fit and pass axe at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await toAudience(page);
      await page.getByLabel(/^Who are your customers/).fill("Neighbours");
      await page.getByLabel(/^Book a visit or appointment/).check();
      await page.getByLabel(/^Buy something/).check();
      await page.getByLabel(/^Booking link/).fill("https://book.example/visit");
      await page.getByLabel(/^Shop link/).fill("https://shop.example/");
      await checkPage(page, `audience with links at ${width}px`);
      await next(page);
      for (const step of STEP_FILLERS.slice(3)) {
        await step.fill(page);
        await next(page);
      }
      await expect(page.getByRole("heading", { level: 2 })).toHaveText(
        "Review",
      );
      await expect(page.getByText("https://book.example/visit")).toBeVisible();
      await checkPage(page, `review with links at ${width}px`);
    });
  }
});
