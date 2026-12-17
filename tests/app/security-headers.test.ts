import { describe, expect, it } from "vitest";
import { securityHeaders } from "@/app/security-headers";

const headersFor = (env: Record<string, string | undefined>) =>
  Object.fromEntries(securityHeaders(env).map((h) => [h.key, h.value]));

const production = { NODE_ENV: "production", VERCEL_ENV: "production" };
const notProduction = [
  ["a local build", { NODE_ENV: "production" }],
  ["a Vercel preview", { NODE_ENV: "production", VERCEL_ENV: "preview" }],
  ["the dev server", { NODE_ENV: "development" }],
] as const;

describe("securityHeaders (X.3d)", () => {
  describe.each([["production", production] as const, ...notProduction])(
    "%s",
    (_name, env) => {
      const headers = headersFor(env);

      it("enforces that nothing may frame the app, and nothing else yet", () => {
        expect(headers["Content-Security-Policy"]).toBe(
          "frame-ancestors 'none'",
        );
      });

      it("has the script rules as report-only, with Turnstile allowed", () => {
        const policy = headers["Content-Security-Policy-Report-Only"];
        expect(policy).toMatch(
          /^script-src 'self' 'unsafe-inline'( 'unsafe-eval')? https:\/\/challenges\.cloudflare\.com$/,
        );
      });

      it("sets nosniff and the referrer policy", () => {
        expect(headers["X-Content-Type-Options"]).toBe("nosniff");
        expect(headers["Referrer-Policy"]).toBe(
          "strict-origin-when-cross-origin",
        );
      });

      it("switches off browser features the app does not use", () => {
        expect(headers["Permissions-Policy"]).toBe(
          "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
        );
      });
    },
  );

  it("sets HSTS on production, for this host only and without preload", () => {
    expect(headersFor(production)["Strict-Transport-Security"]).toBe(
      "max-age=63072000",
    );
  });

  it.each(notProduction)("sets no HSTS on %s", (_name, env) => {
    expect(headersFor(env)).not.toHaveProperty("Strict-Transport-Security");
  });

  it("allows eval in the report-only rules only on the dev server", () => {
    const key = "Content-Security-Policy-Report-Only";
    expect(headersFor({ NODE_ENV: "development" })[key]).toContain(
      "'unsafe-eval'",
    );
    expect(headersFor(production)[key]).not.toContain("'unsafe-eval'");
  });
});
