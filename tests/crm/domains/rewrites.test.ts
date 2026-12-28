import { describe, expect, it } from "vitest";
import { customHostRewrites } from "@/crm/domains/rewrites";

// P11.3: which requests are sent to the custom-domain route. Next matches a
// `has` host value as `new RegExp("^" + value + "$")` against the host without
// its port, so the test does the same.

const rules = (env: Record<string, string | undefined> = {}) =>
  customHostRewrites(env);
const matches = (
  host: string,
  env: Record<string, string | undefined> = {},
) => {
  const [first] = rules(env);
  const has = first.has?.[0];
  if (!has || has.type !== "host") throw new Error("no host rule");
  return new RegExp(`^${has.value}$`).test(host);
};
const ENV = { APP_URL: "https://crm.example.org" };

describe("customHostRewrites", () => {
  it("sends the root and every other path to the host route", () => {
    expect(rules(ENV).map((r) => [r.source, r.destination])).toEqual([
      ["/", "/api/live-host"],
      ["/:path+", "/api/live-host/:path+"],
    ]);
  });
  it("uses the same host condition for both rules", () => {
    const [a, b] = rules(ENV);
    expect(a.has).toEqual(b.has);
  });
  it("sends a client's domain", () => {
    for (const host of [
      "www.client.example",
      "client.example",
      "x.client.co.uk",
    ]) {
      expect(matches(host, ENV), host).toBe(true);
    }
  });
  it("never takes our own address or its subdomains out of the app", () => {
    expect(matches("crm.example.org", ENV)).toBe(false);
    expect(matches("CRM.example.org".toLowerCase(), ENV)).toBe(false);
  });
  it("never takes local or hosting addresses out of the app", () => {
    for (const host of [
      "localhost",
      "127.0.0.1",
      "crm-webdesigner.vercel.app",
      "crm-git-main-team.vercel.app",
    ]) {
      expect(matches(host, ENV), host).toBe(false);
    }
  });
  it("keeps a lookalike of our address a client domain", () => {
    expect(matches("crm.example.org.evil.example", ENV)).toBe(true);
    expect(matches("notcrm.example.org", ENV)).toBe(true);
  });
  it("without APP_URL, still keeps the local and hosting addresses", () => {
    expect(matches("localhost")).toBe(false);
    expect(matches("a.vercel.app")).toBe(false);
    expect(matches("www.client.example")).toBe(true);
  });
  it("escapes the host so a strange APP_URL cannot widen the rule", () => {
    expect(
      matches("crmxexampleyorg", { APP_URL: "https://crm.example.org" }),
    ).toBe(true);
    expect(matches("anything.example", { APP_URL: "https://.*" })).toBe(true);
  });
});
