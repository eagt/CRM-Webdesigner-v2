import { describe, expect, it } from "vitest";
import {
  endpointProblem,
  ownDomainProblem,
  siteSpecSchema,
  specBlocks,
} from "@/spec";
import { at, brokenSpec, validSpec } from "./helpers";

/** Issues of a spec as `path: message`, for readable assertions. */
function issues(input: unknown): { path: string; message: string }[] {
  const result = siteSpecSchema.safeParse(input);
  if (result.success) return [];
  return result.error.issues.map((i) => ({
    path: i.path.join("."),
    message: i.message,
  }));
}

/** The fixture with form 0 pointed at `endpoint`, and optionally `meta.domain`. */
function specWithEndpoint(endpoint: string, domain?: string) {
  return brokenSpec((s) => {
    at(s, "forms", 0).endpoint = endpoint;
    if (domain !== undefined) at(s, "meta").domain = domain;
  });
}

describe("third-party endpoints are accepted", () => {
  it.each([
    "https://formspree.io/f/xyzabcde",
    "https://usebasin.com/f/0123456789ab",
    "https://api.web3forms.com/submit",
    "https://getform.io/f/some-id",
    "https://forms.example-agency.co.uk/submit?site=1",
    "https://formspree.io:8443/f/xyzabcde",
    "HTTPS://FORMSPREE.IO/f/xyzabcde",
    "https://formspree.io./f/xyzabcde",
    "https://xn--bcher-kva.example/submit",
    // Vercel hosts that are not ours: a client's own function is third-party.
    "https://my-forms.vercel.app/api/submit",
    // A Supabase-looking name that is not under supabase.co.
    "https://notsupabase.co/submit",
  ])("accepts %s", (endpoint) => {
    expect(endpointProblem(endpoint)).toBeNull();
    expect(siteSpecSchema.safeParse(specWithEndpoint(endpoint)).success).toBe(
      true,
    );
  });

  it("the fixture endpoint is accepted and the fixture still validates", () => {
    expect(siteSpecSchema.safeParse(validSpec()).success).toBe(true);
  });

  it("accepts a form service when the site has its own domain", () => {
    const spec = specWithEndpoint(
      "https://api.web3forms.com/submit",
      "bakery.example",
    );
    expect(siteSpecSchema.safeParse(spec).success).toBe(true);
  });

  it("does not match the site domain by suffix text alone", () => {
    expect(
      ownDomainProblem("https://notbakery.example/f", "bakery.example"),
    ).toBeNull();
    expect(
      ownDomainProblem(
        "https://bakery.example.formspree.io/f",
        "bakery.example",
      ),
    ).toBeNull();
  });
});

describe("first-party endpoints are rejected", () => {
  it.each([
    // Our Vercel deployments: production, per-deployment and per-branch previews.
    ["our production host", "https://crm-webdesigner.vercel.app/api/forms"],
    [
      "a preview deployment",
      "https://crm-webdesigner-3femsvix-tonys-projects-2334a993.vercel.app/api/f",
    ],
    [
      "a branch preview",
      "https://crm-webdesigner-git-p1-4-forms-tonys-projects-2334a993.vercel.app/f",
    ],
    [
      "another project of our Vercel team",
      "https://other-app-tonys-projects-2334a993.vercel.app/f",
    ],
    // Our Supabase project and its subdomains.
    ["our Supabase host", "https://abcdefghij.supabase.co/functions/v1/form"],
    ["a Supabase subdomain", "https://a.b.supabase.co/rest/v1/forms"],
    // Local and private names.
    ["localhost", "https://localhost/form"],
    ["localhost with a port", "https://localhost:3000/api/form"],
    ["a .localhost name", "https://app.localhost/form"],
    ["a .local name", "https://printer.local/form"],
    ["a .internal name", "https://forms.internal/form"],
    ["a single-label host", "https://intranet/form"],
    // IP literals: loopback, private, link-local, unspecified, public.
    ["127.0.0.1", "https://127.0.0.1/form"],
    ["127.0.0.1 with a port", "https://127.0.0.1:54621/form"],
    ["another loopback address", "https://127.1.2.3/form"],
    ["::1", "https://[::1]/form"],
    ["::", "https://[::]/form"],
    ["a 10.x address", "https://10.0.0.5/form"],
    ["a 172.16.x address", "https://172.16.0.1/form"],
    ["a 192.168.x address", "https://192.168.1.10/form"],
    ["a link-local address", "https://169.254.169.254/latest/meta-data"],
    ["0.0.0.0", "https://0.0.0.0/form"],
    ["a public IP address", "https://93.184.216.34/form"],
    ["a unique-local IPv6 address", "https://[fd00::1]/form"],
    ["an IPv4-mapped IPv6 address", "https://[::ffff:127.0.0.1]/form"],
  ])("rejects %s", (_name, endpoint) => {
    expect(endpointProblem(endpoint)).not.toBeNull();
    expect(
      issues(specWithEndpoint(endpoint)).some(
        (i) => i.path === "forms.0.endpoint",
      ),
    ).toBe(true);
  });
});

describe("bypass attempts do not get through", () => {
  it.each([
    ["an upper-case host", "https://LOCALHOST/form"],
    ["a mixed-case Vercel host", "https://CRM-WebDesigner.Vercel.App/f"],
    ["a trailing dot", "https://localhost./form"],
    ["a trailing dot on our host", "https://crm-webdesigner.vercel.app./f"],
    ["several trailing dots", "https://localhost.../form"],
    ["a trailing dot on a subdomain of ours", "https://x.supabase.co./f"],
    ["a decimal IP", "https://2130706433/form"],
    ["a hex IP", "https://0x7f000001/form"],
    ["a dotted hex IP", "https://0x7f.0x0.0x0.0x1/form"],
    ["an octal IP", "https://0177.0.0.1/form"],
    ["a short IP", "https://127.1/form"],
    ["a decimal private IP", "https://3232235777/form"],
    ["percent-escapes in the host", "https://%6c%6fcalhost/form"],
    ["a full-width dot IP", "https://127。0。0。1/form"],
    ["http instead of https", "http://formspree.io/f/xyz"],
    ["http to a first-party host", "http://crm-webdesigner.vercel.app/f"],
  ])("rejects %s", (_name, endpoint) => {
    expect(endpointProblem(endpoint)).not.toBeNull();
    expect(
      issues(specWithEndpoint(endpoint)).some(
        (i) => i.path === "forms.0.endpoint",
      ),
    ).toBe(true);
  });

  it.each([
    ["a username", "https://user@formspree.io/f/xyz"],
    ["a username and password", "https://user:secret@formspree.io/f/xyz"],
    [
      "a first-party host hidden in the user part",
      "https://localhost@formspree.io/f",
    ],
    ["an empty username with a password", "https://:secret@formspree.io/f/xyz"],
  ])("rejects credentials: %s", (_name, endpoint) => {
    expect(endpointProblem(endpoint)).toMatch(/username or password/);
  });

  it("judges the host the browser would use, not the text before an @ or backslash", () => {
    // The browser requests evil.example here, so the host is evil.example.
    expect(endpointProblem("https://localhost\\@evil.example/f")).toMatch(
      /host|local/i,
    );
    // The browser requests formspree.io here (backslash ends the host).
    expect(endpointProblem("https://formspree.io\\@localhost/f")).toBeNull();
  });

  it("never puts the password in an error message", () => {
    const message = endpointProblem("https://user:hunter2@formspree.io/f");
    expect(message).not.toContain("hunter2");
  });

  it("allows a non-default port on a third-party host, and rejects it on ours", () => {
    expect(endpointProblem("https://formspree.io:8443/f/x")).toBeNull();
    expect(
      endpointProblem("https://crm-webdesigner.vercel.app:8443/f"),
    ).not.toBeNull();
  });
});

describe("the site's own domain (meta.domain)", () => {
  const domain = "bakery.example";

  it.each([
    ["the domain", "https://bakery.example/api/forms"],
    ["a www host", "https://www.bakery.example/api/forms"],
    ["a subdomain", "https://forms.bakery.example/submit"],
    ["a deep subdomain", "https://a.b.bakery.example/submit"],
    ["an upper-case host", "https://BAKERY.EXAMPLE/submit"],
    ["a trailing dot", "https://bakery.example./submit"],
    ["a port", "https://bakery.example:8443/submit"],
  ])("rejects %s", (_name, endpoint) => {
    const found = issues(specWithEndpoint(endpoint, domain));
    expect(found).toHaveLength(1);
    expect(found[0]!.path).toBe("forms.0.endpoint");
    expect(found[0]!.message).toMatch(/own domain/);
  });

  it("treats meta.domain with www. as the same site, and ignores its case", () => {
    expect(
      ownDomainProblem("https://bakery.example/f", "WWW.Bakery.Example"),
    ).not.toBeNull();
    expect(
      ownDomainProblem("https://forms.bakery.example/f", "www.bakery.example"),
    ).not.toBeNull();
  });

  it("does nothing when the site has no domain", () => {
    expect(ownDomainProblem("https://bakery.example/f", undefined)).toBeNull();
    expect(
      siteSpecSchema.safeParse(specWithEndpoint("https://bakery.example/f"))
        .success,
    ).toBe(true);
  });
});

describe("how the error is reported", () => {
  it("names the path forms.N.endpoint and the problem, once", () => {
    const found = issues(specWithEndpoint("https://localhost:3000/api/form"));
    expect(found).toHaveLength(1);
    expect(found[0]!.path).toBe("forms.0.endpoint");
    expect(found[0]!.message).toMatch(/local or internal host \(localhost\)/);
  });

  it("points at the right form when there are several", () => {
    const spec = brokenSpec((s) => {
      const second = structuredClone(at(s, "forms", 0));
      second.id = "form_second";
      second.endpoint = "https://crm-webdesigner.vercel.app/api/forms";
      (s.forms as unknown[]).push(second);
    });
    const found = issues(spec);
    expect(found).toHaveLength(1);
    expect(found[0]!.path).toBe("forms.1.endpoint");
    expect(found[0]!.message).toMatch(/our own servers/);
    expect(found[0]!.message).toMatch(/Formspree/);
  });

  it("says which rule failed for each kind of problem", () => {
    expect(endpointProblem("http://formspree.io/f")).toMatch(/https/);
    expect(endpointProblem("https://10.0.0.5/f")).toMatch(/IP address/);
    expect(endpointProblem("https://u:p@formspree.io/f")).toMatch(
      /username or password/,
    );
    expect(endpointProblem("https://x.supabase.co/f")).toMatch(
      /our own servers/,
    );
  });

  it("does not add a second issue for something that is not a URL", () => {
    for (const bad of [
      "submit",
      "/api/forms",
      "//evil.example/f",
      "mailto:a@b.c",
    ]) {
      const found = issues(specWithEndpoint(bad));
      expect(found.length).toBeGreaterThan(0);
      expect(found.every((i) => i.path === "forms.0.endpoint")).toBe(true);
    }
  });

  it("rejects relative and same-origin style URLs", () => {
    for (const relative of ["/api/forms", "api/forms", "./forms", "//host/f"]) {
      expect(
        issues(specWithEndpoint(relative)).some(
          (i) => i.path === "forms.0.endpoint",
        ),
      ).toBe(true);
    }
  });
});

describe("a form checked on its own", () => {
  const form = () => structuredClone(at(validSpec(), "forms", 0));

  it("accepts a third-party endpoint", () => {
    expect(specBlocks.form.safeParse(form()).success).toBe(true);
  });

  it("rejects a first-party endpoint without the rest of the spec", () => {
    const result = specBlocks.form.safeParse({
      ...form(),
      endpoint: "https://crm-webdesigner.vercel.app/api/forms",
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["endpoint"]);
  });
});
