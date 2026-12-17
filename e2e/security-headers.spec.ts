import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  expect,
  test,
  type APIResponse,
  type Response,
} from "@playwright/test";
import {
  removeTestOrganisation,
  requireLocalStack,
  seedTestOrganisation,
  type LocalStack,
} from "./support/e2e-stack";
import { signInOnce } from "./support/sign-in";

/**
 * X.3d: the security headers, as the production build serves them (not at
 * Vercel, so without HSTS), and what a browser does with `frame-ancestors`.
 */

const SERVER = "http://localhost:3100";
const STATE = "test-results/e2e-state-security-headers.json";

test.describe.configure({ mode: "serial" });
test.use({ baseURL: SERVER, storageState: STATE });

let stack: LocalStack;

test.beforeAll(async ({ browser }) => {
  stack = requireLocalStack();
  await seedTestOrganisation(stack, {
    baseUrl: "http://127.0.0.1:9/v1",
    model: "unused",
  });
  await signInOnce(browser, SERVER, STATE);
});

test.afterAll(async () => {
  if (stack) await removeTestOrganisation(stack);
});

function expectSecurityHeaders(response: Response | APIResponse) {
  const headers = response.headers();
  expect(headers["content-security-policy"]).toBe("frame-ancestors 'none'");
  expect(headers["content-security-policy-report-only"]).toBe(
    "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
  );
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["permissions-policy"]).toBe(
    "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
  );
  expect(headers["strict-transport-security"]).toBeUndefined();
}

test.describe("a visitor", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("gets the headers on a public page", async ({ page }) => {
    const response = await page.goto("/sign-in");
    expect(response?.status()).toBe(200);
    expectSecurityHeaders(response!);
  });

  test("gets the headers on the redirect to sign-in", async ({ request }) => {
    const response = await request.get("/account", { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expectSecurityHeaders(response);
  });

  test("gets the headers on an API route", async ({ request }) => {
    expectSecurityHeaders(await request.post("/api/email/drain"));
  });
});

test("a signed-in page has the headers", async ({ page }) => {
  const response = await page.goto("/account");
  expect(response?.status()).toBe(200);
  expect(new URL(page.url()).pathname).toBe("/account");
  expectSecurityHeaders(response!);
});

test("another site cannot show the app in a frame", async ({ page }) => {
  const other: Server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html" });
    response.end(`<!doctype html><iframe src="${SERVER}/sign-in"></iframe>`);
  });
  await new Promise<void>((done) => other.listen(0, "127.0.0.1", done));
  try {
    const framed = page.waitForResponse(`${SERVER}/sign-in`);
    await page.goto(
      `http://127.0.0.1:${(other.address() as AddressInfo).port}/`,
    );
    await framed;
    // A refused document is replaced by the browser's own error page.
    await expect
      .poll(() => page.frames()[1]?.url())
      .toBe("chrome-error://chromewebdata/");
  } finally {
    other.close();
  }
});
