import { expect, test } from "@playwright/test";

const URL = "/dev/ui-form-pattern";

test("a failed submit shows one error per field and focuses the first", async ({
  page,
}) => {
  await page.goto(URL);
  await page.getByRole("button", { name: "Send Message" }).click();
  const name = page.getByLabel("Name", { exact: true });
  const email = page.getByLabel("Email");
  await expect(page.getByText("Enter your name.")).toBeVisible();
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(email).toHaveAccessibleDescription(
    /We only use it to reply\..*Enter a valid email address\./,
  );
  await expect(page.getByLabel("Message")).not.toHaveAttribute("aria-invalid");
});

test("typed values survive a failed submit; a valid submit succeeds", async ({
  page,
}) => {
  await page.goto(URL);
  await page.getByLabel("Email").fill("nope");
  await page.getByRole("button", { name: "Send Message" }).click();
  await expect(page.getByText("Enter your name.")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue("nope");
  await page.getByLabel("Name", { exact: true }).fill("Ada");
  await page.getByLabel("Email").fill("ada@example.com");
  await page.getByRole("button", { name: "Send Message" }).click();
  await expect(page.getByRole("status")).toHaveText("Message sent.");
  await expect(page.getByText("Enter your name.")).toHaveCount(0);
});

test("axe passes with errors showing", async ({ page }) => {
  await page.goto(URL);
  await page.getByRole("button", { name: "Send Message" }).click();
  await expect(page.getByText("Enter your name.")).toBeVisible();
  await page.addScriptTag({ path: require.resolve("axe-core") });
  const violations = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: typeof import("axe-core") }).axe;
    return (
      await axe.run(document, {
        runOnly: {
          type: "tag",
          values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
        },
      })
    ).violations.map(
      (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
    );
  });
  expect(violations).toEqual([]);
});
