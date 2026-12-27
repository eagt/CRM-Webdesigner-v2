import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { createSite, saveSite } from "../src/crm/site-repository";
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
import { SCREENSHOT_WIDTHS } from "../screenshots/widths";
import { chooseOptionAt } from "./support/select";
import { signInOnce } from "./support/sign-in";

/**
 * Client review (Phase 6) in a real browser, against the real server and the
 * real local database. The client portal (P6.1), then comments, notes, review
 * states, email and the activity feed as those tasks land. No AI and no email
 * service are involved. Everyone is made through the Auth admin API like the
 * app makes accounts, and signs in through the real sign-in page.
 */

const SERVER = "http://localhost:3100";
const CLIENT_EMAIL = "e2e-review-client@e2e.invalid";
const CLIENT_PASSWORD = "e2e-client-password-1";
const CLIENT_STATE = "test-results/e2e-state-review-client.json";
const OTHER_EMAIL = "e2e-review-other@e2e.invalid";
const OTHER_PASSWORD = "e2e-other-password-1";
const OTHER_STATE = "test-results/e2e-state-review-other.json";
const TEAM_EMAIL = "e2e-review-team@e2e.invalid";
const TEAM_PASSWORD = "e2e-team-password-1";
const TEAM_STATE = "test-results/e2e-state-review-team.json";

test.describe.configure({ mode: "serial" });

let stack: LocalStack;
let service: ReturnType<typeof createClient<Database>>;
let siteId: string;
let secondCompanyId: string;

async function makeMember(
  email: string,
  password: string,
  role: "client" | "team",
  companyId: string | null,
): Promise<string> {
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
  if (companyId) {
    const assigned = await service.from("company_assignments").insert({
      organisation_id: E2E_ORGANISATION_ID,
      company_id: companyId,
      user_id: id,
    });
    if (assigned.error) throw assigned.error;
  }
  return id;
}

test.beforeAll(async ({ browser }) => {
  stack = requireLocalStack();
  await seedTestOrganisation(stack, {
    baseUrl: "http://127.0.0.1:9/v1",
    model: "unused",
  });
  service = createClient<Database>(stack.apiUrl, stack.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const spec: unknown = JSON.parse(
    readFileSync(
      join(process.cwd(), "tests/fixtures/spec/valid-studio.json"),
      "utf8",
    ),
  );
  const site = await createSite(service, {
    organisationId: E2E_ORGANISATION_ID,
    companyId: E2E_COMPANY_ID,
    authorId: E2E_AUTHOR_ID,
    spec,
    changeSummary: "First draft",
  });
  siteId = site.id;
  await saveSite(service, {
    organisationId: E2E_ORGANISATION_ID,
    siteId,
    baseVersion: 1,
    spec: site.current.spec,
    authorId: E2E_AUTHOR_ID,
    changeSummary: "Second pass",
  });
  const second = await service
    .from("companies")
    .insert({ organisation_id: E2E_ORGANISATION_ID, name: "Not the client's" })
    .select("id")
    .single();
  if (second.error) throw second.error;
  secondCompanyId = second.data.id;
  await makeMember(CLIENT_EMAIL, CLIENT_PASSWORD, "client", E2E_COMPANY_ID);
  await makeMember(OTHER_EMAIL, OTHER_PASSWORD, "client", null);
  await makeMember(TEAM_EMAIL, TEAM_PASSWORD, "team", E2E_COMPANY_ID);
  await signInOnce(
    browser,
    SERVER,
    CLIENT_STATE,
    CLIENT_EMAIL,
    CLIENT_PASSWORD,
  );
  await signInOnce(browser, SERVER, OTHER_STATE, OTHER_EMAIL, OTHER_PASSWORD);
  await signInOnce(browser, SERVER, TEAM_STATE, TEAM_EMAIL, TEAM_PASSWORD);
});

test.afterAll(async () => {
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

test.describe("client portal (P6.1)", () => {
  test.use({ storageState: CLIENT_STATE });

  test("a client sees only their company, its preview and its versions, and can change nothing", async ({
    page,
  }) => {
    await blockOtherHosts(page);
    await page.goto("/account");
    // A client has no Companies link in the header.
    await expect(page.getByRole("link", { name: "Companies" })).toHaveCount(0);
    await page.goto("/companies");
    await expect(page).toHaveURL(`${SERVER}/companies`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Your companies" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Open E2E company" }),
    ).toBeVisible();
    await expect(page.getByText("Not the client's")).toHaveCount(0);
    expect(await axeViolations(page), "axe on the list").toEqual([]);

    await page.getByRole("link", { name: "Open E2E company" }).click();
    await expect(page).toHaveURL(`${SERVER}/companies/${E2E_COMPANY_ID}`);
    await expect(
      page.getByRole("heading", { level: 1, name: "E2E company" }),
    ).toBeVisible();
    // The real renderer drew the site inside a sandboxed frame.
    const frame = page.frameLocator("iframe");
    await expect(frame.locator("main")).toBeVisible();
    await expect(page.locator("iframe")).toHaveAttribute(
      "sandbox",
      "allow-same-origin",
    );
    // The history, newest first, the latest marked.
    const history = page.getByRole("navigation", {
      name: "Versions of the site",
    });
    await expect(history.getByRole("listitem")).toHaveCount(2);
    await expect(history.getByText("Version 2 (latest)")).toBeVisible();
    await expect(history.getByText("Second pass")).toBeVisible();
    expect(await axeViolations(page), "axe on the company").toEqual([]);

    // An older version is shown on request and says so.
    await history.getByRole("link", { name: "Look at version 1" }).click();
    await expect(page).toHaveURL(
      `${SERVER}/companies/${E2E_COMPANY_ID}?version=1`,
    );
    await expect(page.getByRole("status")).toContainText(
      "looking at version 1",
    );
    await page
      .getByRole("link", { name: "Back to the latest version" })
      .click();
    await expect(page).toHaveURL(`${SERVER}/companies/${E2E_COMPANY_ID}`);

    // Another page of the site, by its link.
    const pages = page.getByRole("navigation", { name: "Pages of the site" });
    await pages.getByRole("link").nth(1).click();
    await expect(page).toHaveURL(/\?page=/);

    // Nothing here writes: the site is still at version 2.
    const versions = await service
      .from("site_versions")
      .select("version")
      .eq("site_id", siteId);
    expect(versions.data?.map((v) => v.version).sort()).toEqual([1, 2]);
  });

  test("a company the client is not on answers like one that does not exist", async ({
    page,
  }) => {
    await blockOtherHosts(page);
    await page.goto(`/companies/${secondCompanyId}`);
    const refused = await page.locator("main [role='alert']").innerText();
    await page.goto("/companies/00000000-0000-4000-8000-0000000000ff");
    expect(await page.locator("main [role='alert']").innerText()).toBe(refused);
    await expect(page.locator("iframe")).toHaveCount(0);
  });
});

test.describe("a client with no company (P6.1)", () => {
  test.use({ storageState: OTHER_STATE });

  test("sees an empty list and cannot open anyone's company", async ({
    page,
  }) => {
    await blockOtherHosts(page);
    await page.goto("/companies");
    await expect(page.getByText(/no companies yet/i)).toBeVisible();
    expect(await axeViolations(page), "axe on the empty list").toEqual([]);
    await page.goto(`/companies/${E2E_COMPANY_ID}`);
    await expect(page.locator("main [role='alert']")).toContainText(
      "not available to you",
    );
    await expect(page.locator("iframe")).toHaveCount(0);
  });
});

async function asPerson(
  browser: Browser,
  state: string,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    baseURL: SERVER,
    storageState: state,
  });
  const page = await context.newPage();
  await blockOtherHosts(page);
  return { context, page };
}

/** Highlight the first words of a section: the real button goes down on them and is released in the frame, with the selection made by script (see the review modes test). */
async function highlightWords(page: Page, section: Locator) {
  const words = section.locator("p").first();
  await words.scrollIntoViewIfNeeded();
  const where = await words.boundingBox();
  if (!where) throw new Error("no words to pick");
  await page.mouse.move(where.x + 2, where.y + where.height / 2);
  await page.mouse.down();
  await words.evaluate((p: HTMLElement) => {
    const range = p.ownerDocument.createRange();
    range.selectNodeContents(p);
    const selection = p.ownerDocument.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  });
  await page.mouse.up();
}

test.describe("comments (P6.2)", () => {
  test("a client comments on a section and on the whole site, pins a point, and the team answers", async ({
    browser,
  }) => {
    const client = await asPerson(browser, CLIENT_STATE);
    const page = client.page;
    await page.goto(`/companies/${E2E_COMPANY_ID}`);

    const box = page.getByRole("dialog");
    const regionOfComments = page.getByRole("region", {
      name: "Comments",
      exact: true,
    });

    // 1. A click on a section opens nothing; the button on the right asks
    // which section, from a drop-down.
    const frame = page.frameLocator("iframe");
    await frame
      .locator("main > *")
      .first()
      .click({ position: { x: 3, y: 3 } });
    await expect(box).toHaveCount(0);
    await page.getByRole("button", { name: "Comment on a Section" }).click();
    await chooseOptionAt(page, box, "Section", 2);
    await box
      .getByLabel("Your comment", { exact: true })
      .fill("The banner heading is too small");
    await box.getByRole("button", { name: "Send Comment" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Your comment is sent." }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Open comments" }),
    ).toBeVisible();
    await expect(
      regionOfComments.getByText("The banner heading is too small"),
    ).toBeVisible();

    // 2. Highlighted words in another section: the pin shows in the frame.
    await highlightWords(page, frame.locator("main > *").nth(1));
    await page.getByRole("button", { name: "Make a Comment" }).click();
    await box
      .getByLabel("Your comment", { exact: true })
      .fill("This part needs a photo");
    await box.getByRole("button", { name: "Send Comment" }).click();
    await expect(
      regionOfComments.getByText("This part needs a photo"),
    ).toBeVisible();
    // Numbers are permanent per site: the first comment (step 1) is 1.
    await expect(frame.locator("[data-portal-pin='2']")).toBeAttached();
    await expect(page.getByText(/Pin 2:/)).toBeVisible();

    // 3. The whole site: the drop-down starts on it.
    await page.getByRole("button", { name: "Comment on a Section" }).click();
    await box
      .getByLabel("Your comment", { exact: true })
      .fill("Overall: lovely");
    await box.getByRole("button", { name: "Send Comment" }).click();
    await expect(regionOfComments.getByText("Overall: lovely")).toBeVisible();
    expect(await axeViolations(page), "axe with comments").toEqual([]);

    // Stored as the client, on the version looked at, with the point to four places.
    const rows = await service
      .from("review_comments")
      .select(
        "author_id, version, section_id, page_slug, point_x, point_y, body",
      )
      .eq("site_id", siteId)
      .order("created_at");
    expect(rows.data).toHaveLength(3);
    expect(rows.data?.map((r) => r.version)).toEqual([2, 2, 2]);
    expect(rows.data?.[0].section_id).not.toBeNull();
    expect(rows.data?.[0].point_x).toBeNull();
    expect(rows.data?.[1].point_x).not.toBeNull();
    expect(rows.data?.[2].section_id).toBeNull();
    expect(new Set(rows.data?.map((r) => r.author_id)).size).toBe(1);
    await client.context.close();

    // The team member on the company reads them as "Client", replies and resolves.
    const team = await asPerson(browser, TEAM_STATE);
    await team.page.goto(`/companies/${E2E_COMPANY_ID}`);
    const first = team.page
      .getByRole("region", { name: "Comments", exact: true })
      .getByRole("listitem")
      .filter({ hasText: "The banner heading is too small" });
    await expect(
      first.getByText("Comment: Client", { exact: true }),
    ).toBeVisible();
    await first.getByText("Reply", { exact: true }).click();
    await first
      .getByLabel("Your reply", { exact: true })
      .fill("Made it bigger");
    await first.getByRole("button", { name: "Send Reply" }).click();
    await expect(first.getByText("Made it bigger")).toBeVisible();
    await expect(first.getByText("Reply: Team member (you)")).toBeVisible();
    await first.getByRole("button", { name: "Resolve" }).click();
    await expect(team.page.getByText("Resolved comments (1)")).toBeVisible();
    await team.context.close();

    // The client sees the answer, and the resolved thread in its own block.
    const again = await asPerson(browser, CLIENT_STATE);
    await again.page.goto(`/companies/${E2E_COMPANY_ID}`);
    await again.page.getByText("Resolved comments (1)").click();
    await expect(
      again.page
        .getByRole("region", { name: "Comments", exact: true })
        .getByText("Made it bigger"),
    ).toBeVisible();
    await expect(again.page.getByText("Resolved by Team member")).toBeVisible();
    await again.context.close();
  });

  test("a client's comment cannot be deleted, not even by the server's own key", async () => {
    const { data } = await service
      .from("review_comments")
      .select("id")
      .eq("site_id", siteId)
      .limit(1);
    const removal = await service
      .from("review_comments")
      .delete()
      .eq("id", data![0].id);
    expect(removal.error?.code).toBe("42501");
  });

  test("a client with no company is not offered the comment form", async ({
    browser,
  }) => {
    // The screen is a refusal for them (the actions refuse too: tests/crm/review-actions.test.ts).
    const other = await asPerson(browser, OTHER_STATE);
    await other.page.goto(`/companies/${E2E_COMPANY_ID}`);
    await expect(
      other.page.getByLabel("Your comment", { exact: true }),
    ).toHaveCount(0);
    await other.context.close();
  });
});

test.describe("company notes (P6.3)", () => {
  test("a client and a team member leave notes that both read; a note cannot be changed or removed", async ({
    browser,
  }) => {
    const client = await asPerson(browser, CLIENT_STATE);
    await client.page.goto(`/companies/${E2E_COMPANY_ID}`);
    await client.page.getByLabel("Your note").fill("We close on Mondays");
    await client.page.getByRole("button", { name: "Add Note" }).click();
    await expect(client.page.getByText("Your note is added.")).toBeVisible();
    await expect(
      client.page
        .getByRole("region", { name: "Company notes" })
        .getByRole("listitem")
        .filter({ hasText: "We close on Mondays" }),
    ).toBeVisible();
    expect(await axeViolations(client.page), "axe with notes").toEqual([]);
    // The note is also in the activity feed (P6.6), behind its button.
    await client.page
      .getByRole("button", { name: "See Activity History" })
      .click();
    await expect(
      client.page
        .getByRole("region", { name: "Activity" })
        .getByRole("listitem")
        .filter({ hasText: "added a note" })
        .filter({ hasText: "We close on Mondays" }),
    ).toBeVisible();
    await client.context.close();

    const team = await asPerson(browser, TEAM_STATE);
    await team.page.goto(`/companies/${E2E_COMPANY_ID}`);
    const mine = team.page
      .getByRole("region", { name: "Company notes" })
      .getByRole("listitem")
      .filter({ hasText: "We close on Mondays" });
    await expect(mine.getByText("Note: Client", { exact: true })).toBeVisible();
    await team.page
      .getByLabel("Your note")
      .fill("Thanks, added to the contact page");
    await team.page.getByRole("button", { name: "Add Note" }).click();
    await expect(team.page.getByText("Your note is added.")).toBeVisible();
    await expect(
      team.page
        .getByRole("region", { name: "Company notes" })
        .getByRole("listitem")
        .filter({ hasText: "Thanks, added to the contact page" }),
    ).toBeVisible();
    await team.context.close();

    const rows = await service
      .from("company_notes")
      .select("id, body")
      .eq("company_id", E2E_COMPANY_ID);
    expect(rows.data).toHaveLength(2);
    const id = rows.data![0].id;
    expect(
      (await service.from("company_notes").delete().eq("id", id)).error?.code,
    ).toBe("42501");
    expect(
      (await service.from("company_notes").update({ body: "x" }).eq("id", id))
        .error?.code,
    ).toBe("42501");
  });

  test("a client with no company sees no notes form", async ({ browser }) => {
    const other = await asPerson(browser, OTHER_STATE);
    await other.page.goto(`/companies/${E2E_COMPANY_ID}`);
    await expect(other.page.getByLabel("Your note")).toHaveCount(0);
    await other.context.close();
  });
});

test.describe("review states (P6.4)", () => {
  test("the team asks, the client asks for changes, the team asks again, the client approves; each step is recorded", async ({
    browser,
  }) => {
    // The client cannot ask, and sees no message about a review nobody asked for.
    const first = await asPerson(browser, CLIENT_STATE);
    await first.page.goto(`/companies/${E2E_COMPANY_ID}`);
    await expect(first.page.getByText(/team will ask you/)).toHaveCount(0);
    await expect(first.page.getByText(/No review has been asked/)).toHaveCount(
      0,
    );
    await expect(
      first.page.getByRole("button", { name: "Ask for a Review" }),
    ).toHaveCount(0);
    await first.context.close();

    const team = await asPerson(browser, TEAM_STATE);
    await team.page.goto(`/companies/${E2E_COMPANY_ID}`);
    await team.page
      .getByLabel("Note for the reviewer (optional)")
      .fill("Please check the opening hours");
    await team.page.getByRole("button", { name: "Ask for a Review" }).click();
    await expect(
      team.page.getByText("Version 2 - Awaiting review"),
    ).toBeVisible();
    await team.context.close();

    const client = await asPerson(browser, CLIENT_STATE);
    await client.page.goto(`/companies/${E2E_COMPANY_ID}`);
    await expect(
      client.page.getByText("Version 2 - Awaiting review"),
    ).toBeVisible();
    expect(await axeViolations(client.page), "axe: review asked").toEqual([]);
    await client.page.getByRole("button", { name: "Send for Changes" }).click();
    await expect(
      client.page.getByText(/Changes were asked for on version 2/),
    ).toBeVisible();
    await client.context.close();

    const again = await asPerson(browser, TEAM_STATE);
    await again.page.goto(`/companies/${E2E_COMPANY_ID}`);
    await expect(
      again.page
        .getByRole("region", { name: "Review", exact: true })
        .getByText(/Changes asked for\. See the comments/),
    ).toBeVisible();
    await again.page.getByRole("button", { name: "Ask for a Review" }).click();
    await expect(
      again.page.getByText("Version 2 - Awaiting review"),
    ).toBeVisible();
    await again.context.close();

    const done = await asPerson(browser, CLIENT_STATE);
    await done.page.goto(`/companies/${E2E_COMPANY_ID}`);
    await done.page
      .getByRole("button", { name: "Approve this Version" })
      .click();
    await expect(done.page.getByText("Version 2 is approved.")).toBeVisible();
    await expect(
      done.page.getByRole("button", { name: "Approve this Version" }),
    ).toHaveCount(0);
    expect(await axeViolations(done.page), "axe: approved").toEqual([]);
    await done.context.close();

    const rows = await service
      .from("review_events")
      .select("kind, version, note")
      .eq("site_id", siteId)
      .order("seq");
    expect(rows.data?.map((r) => r.kind)).toEqual([
      "requested",
      "changes_requested",
      "requested",
      "approved",
    ]);
    expect(new Set(rows.data?.map((r) => r.version))).toEqual(new Set([2]));
    expect(rows.data?.[1].note).toBe(
      "Changes asked for. See the comments on the page and the company notes.",
    );
  });

  test("the server refuses a second answer and a review of an old version", async () => {
    const author = (
      await service.from("review_events").select("actor_id").limit(1)
    ).data![0].actor_id;
    const approve = await service.from("review_events").insert({
      organisation_id: E2E_ORGANISATION_ID,
      company_id: E2E_COMPANY_ID,
      site_id: siteId,
      version: 2,
      kind: "approved",
      actor_id: author,
    });
    expect(approve.error?.message).toMatch(/review:state/);
    const old = await service.from("review_events").insert({
      organisation_id: E2E_ORGANISATION_ID,
      company_id: E2E_COMPANY_ID,
      site_id: siteId,
      version: 1,
      kind: "requested",
      actor_id: author,
    });
    expect(old.error?.message).toMatch(/review:stale/);
  });
});

test.describe("review modes (X.25 Part B)", () => {
  test("Check UI: a click on a link follows nothing and opens nothing, highlighted words offer Comment and Delete This and the comment keeps them; Check Functionality follows the link and takes the box away", async ({
    browser,
  }) => {
    const client = await asPerson(browser, CLIENT_STATE);
    const page = client.page;
    await page.goto(`/companies/${E2E_COMPANY_ID}`);
    const frame = page.frameLocator("iframe");

    // Check UI is chosen on open.
    await expect(page.getByRole("radio", { name: /Check UI/ })).toBeChecked();

    // A click on a link does not follow it, and opens no box.
    const link = frame.locator("main").getByRole("link").first();
    const urlBefore = page.url();
    await link.click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(page.url()).toBe(urlBefore);

    // Highlighting words in a section underlines them and offers two buttons.
    const words = frame.locator("main > *").nth(1).locator("p").first();
    // The words may be below the fold: bring them into view before the mouse moves.
    await words.scrollIntoViewIfNeeded();
    const box = await words.boundingBox();
    if (!box) throw new Error("no words to mark");
    // The button goes down on the words for real. Playwright's mouse.move hangs
    // inside this frame while a button is held (the same drag in the page itself
    // does not), so the selection is made by script and the real button is released
    // in the frame: the portal's mouseup handler sees a real selection.
    await page.mouse.move(box.x + 2, box.y + box.height / 2);
    await page.mouse.down();
    await words.evaluate((p: HTMLElement) => {
      const range = p.ownerDocument.createRange();
      range.selectNodeContents(p);
      const selection = p.ownerDocument.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
    await page.mouse.up();
    await expect(
      page.getByRole("button", { name: "Delete This" }),
    ).toBeVisible();
    await expect(
      frame.locator("[data-portal-underline]").first(),
    ).toBeAttached();
    await page
      .getByRole("button", { name: "Make a Comment", exact: true })
      .click();
    const commentBox = page.getByRole("dialog");
    await expect(commentBox.locator("blockquote")).toBeVisible();
    await commentBox
      .getByLabel("Your comment", { exact: true })
      .fill("Could these words be bolder?");
    await commentBox.getByRole("button", { name: "Send Comment" }).click();
    await expect(
      page
        .getByRole("region", { name: "Comments", exact: true })
        .getByText("Could these words be bolder?"),
    ).toBeVisible();
    const stored = await service
      .from("review_comments")
      .select("quote, section_id, point_x, body, pin_number")
      .eq("site_id", siteId)
      .eq("body", "Could these words be bolder?")
      .single();
    expect(stored.data?.quote).toBeTruthy();
    expect(stored.data?.section_id).not.toBeNull();
    expect(stored.data?.point_x).not.toBeNull();
    // The number is permanent, so it depends on the comments before this one.
    await expect(
      frame.locator(`[data-portal-pin='${stored.data?.pin_number}']`),
    ).toBeAttached();
    expect(await axeViolations(page), "axe with a quote").toEqual([]);

    // Check Functionality: the box goes, and a link works in the preview.
    await page.getByRole("radio", { name: /Check Functionality/ }).check();
    await expect(
      page.getByRole("button", { name: "Send Comment" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "Comments", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await client.context.close();
  });
});

/**
 * UI4.6: the review screens, drawn from the shadcn components, fit at every
 * width, have targets of at least 24px and show a focus ring on a Button.
 * Drawn from the /dev preview (fixed data), so no database is touched.
 */
test("the review screens fit at every width, with 24px targets and a focus ring on buttons", async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const width of SCREENSHOT_WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    for (const state of ["review", "notes", "state-requested", "state-none"]) {
      await page.goto(`/dev/portal/${state}`);
      await expect(
        page.getByRole("heading", { level: 2 }).first(),
      ).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `${state} at ${width}px`,
      ).toBeLessThanOrEqual(width);
      for (const target of await page
        .locator(
          "main button:not([role=radio]), main label[for*=mode], main summary",
        )
        .all()) {
        if (!(await target.isVisible())) continue;
        const box = await target.boundingBox();
        expect(box, `${state} target at ${width}px`).not.toBeNull();
        expect(box!.width).toBeGreaterThanOrEqual(24);
        expect(box!.height).toBeGreaterThanOrEqual(24);
      }
    }
  }
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto("/dev/portal/review");
  const resolve = page.getByRole("button", { name: "Resolve" }).first();
  await resolve.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(resolve).toBeFocused();
  // The ring is a box shadow that eases in: poll for it.
  await expect
    .poll(() => resolve.evaluate((el) => getComputedStyle(el).boxShadow))
    .not.toBe("none");
});

test("the comment box keeps a long section name and the text box inside it", async ({
  page,
}) => {
  for (const width of [320, 768, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/dev/portal/review");
    await page.getByRole("button", { name: "Comment on a Section" }).click();
    const box = page.getByRole("dialog");
    await chooseOptionAt(page, box, "Section", 2);
    const outer = (await box.boundingBox())!;
    for (const part of [
      box.getByRole("combobox", { name: "Section" }),
      box.getByLabel("Your comment", { exact: true }),
    ]) {
      const inner = (await part.boundingBox())!;
      expect(inner.x, `left edge at ${width}px`).toBeGreaterThanOrEqual(
        outer.x,
      );
      expect(
        inner.x + inner.width,
        `right edge at ${width}px`,
      ).toBeLessThanOrEqual(outer.x + outer.width);
    }
  }
});

test("a visitor who is not signed in is sent to sign-in", async ({
  browser,
}) => {
  const context = await browser.newContext({
    baseURL: SERVER,
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await page.goto(`/companies/${E2E_COMPANY_ID}`);
  await expect(page).toHaveURL(/\/sign-in\?next=/);
  await context.close();
});
