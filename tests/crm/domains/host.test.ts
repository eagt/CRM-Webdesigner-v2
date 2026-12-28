import { describe, expect, it } from "vitest";
import {
  newVerificationToken,
  normalizeDomain,
  txtProves,
  verificationRecord,
} from "@/crm/domains/host";

// P11.3: what a typed domain is allowed to be, and the DNS record that proves
// the person controls it. Pure, no network.

const ok = (input: string, env = {}) => {
  const result = normalizeDomain(input, env);
  if (!result.ok) throw new Error(`expected ok, got ${result.reason}`);
  return result.host;
};
const why = (input: string, env = {}) => {
  const result = normalizeDomain(input, env);
  return result.ok ? "ok" : result.reason;
};

describe("normalizeDomain", () => {
  it("lower-cases, trims and drops one trailing dot", () => {
    expect(ok("  WWW.Example.COM. ")).toBe("www.example.com");
  });
  it("turns an international name into its ASCII form", () => {
    expect(ok("bücher.example")).toBe("xn--bcher-kva.example");
  });
  it("refuses an empty value", () => {
    expect(why("   ")).toBe("empty");
  });
  it.each([
    "https://example.com",
    "example.com/path",
    "example.com:8080",
    "user@example.com",
    "exa mple.com",
    "*.example.com",
    "example..com",
    "-example.com",
    "example-.com",
    "example",
    "localhost",
    "a".repeat(64) + ".com",
    `${"a.".repeat(130)}com`,
    "example.123",
  ])("refuses %s as not a domain", (value) => {
    expect(why(value)).toBe("invalid");
  });
  it.each(["203.0.113.7", "[::1]", "::1", "2001:db8::1"])(
    "refuses the address %s",
    (value) => {
      expect(["ip", "invalid"]).toContain(why(value));
    },
  );
  it.each([
    "site.localhost",
    "printer.local",
    "db.internal",
    "mysite.vercel.app",
    "mysite.vercel.dev",
  ])("refuses %s as reserved", (value) => {
    expect(why(value)).toBe("reserved");
  });
  it("refuses our own address and its subdomains", () => {
    const env = { APP_URL: "https://crm.example.org" };
    expect(why("crm.example.org", env)).toBe("own");
    expect(why("x.crm.example.org", env)).toBe("own");
    expect(why("example.org", env)).toBe("ok");
  });
});

describe("verification record", () => {
  it("is a TXT record under _webdesigner with the token", () => {
    expect(verificationRecord("www.example.com", "abc123")).toEqual({
      type: "TXT",
      name: "_webdesigner.www.example.com",
      value: "webdesigner-verify=abc123",
    });
  });
  it("makes a long random token each time", () => {
    const a = newVerificationToken();
    const b = newVerificationToken();
    expect(a).toMatch(/^[0-9a-f]{48}$/);
    expect(a).not.toBe(b);
  });
  it("is proved by a TXT value equal to the record, among others", () => {
    const value = "webdesigner-verify=abc123";
    expect(txtProves(["v=spf1 -all", value], "abc123")).toBe(true);
    expect(txtProves([` ${value} `], "abc123")).toBe(true);
  });
  it("is not proved by a near miss", () => {
    expect(txtProves([], "abc123")).toBe(false);
    expect(txtProves(["webdesigner-verify=abc1234"], "abc123")).toBe(false);
    expect(txtProves(["xwebdesigner-verify=abc123"], "abc123")).toBe(false);
    expect(txtProves(["abc123"], "abc123")).toBe(false);
  });
});
