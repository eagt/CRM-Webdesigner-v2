import { describe, expect, it } from "vitest";
import { backoffSeconds, MAX_ATTEMPTS } from "@/crm/email/outbox";
import {
  renderNotification,
  type NotificationContext,
  type NotificationKind,
} from "@/crm/email/templates";

const base: NotificationContext = {
  kind: "review_requested",
  brand: {
    agencyName: "Acme Studio",
    logoUrl: "https://cdn.example.test/logo.png",
    supportEmail: "help@acme.test",
  },
  companyName: "Bakery site",
  actorLabel: "Acme Studio",
  siteLabel: "Site 1",
  version: 4,
  link: "https://app.example.test/companies/abc",
  excerpt: null,
};
const kinds: NotificationKind[] = [
  "review_requested",
  "comment_added",
  "review_approved",
  "changes_requested",
  "text_edit_rejected",
];

describe("renderNotification: a rejected text change (P11.6)", () => {
  const rejected: NotificationContext = {
    ...base,
    kind: "text_edit_rejected",
    excerpt: "Please keep <b>our</b> tagline.",
  };

  it("says the change was not approved, names the site and quotes the note, escaped", () => {
    const out = renderNotification(rejected);
    expect(out.subject).toBe(
      "Text change not approved: Bakery site, Site 1 (Acme Studio)",
    );
    expect(out.text).toContain(
      "Acme Studio could not approve your change to the words of Site 1 of Bakery site.",
    );
    expect(out.text).toContain("> Please keep <b>our</b> tagline.");
    expect(out.html).toContain("Please keep &lt;b&gt;our&lt;/b&gt; tagline.");
    expect(out.html).not.toContain("<b>our</b>");
  });

  it("does not mention a version", () => {
    const out = renderNotification(rejected);
    expect(out.subject).not.toMatch(/Version/);
    expect(out.text).not.toMatch(/Version 4/);
  });
});

describe("renderNotification: who, which site, which version", () => {
  it("a review request names the agency, the site and the version", () => {
    const out = renderNotification({ ...base, kind: "review_requested" });
    expect(out.subject).toBe(
      "Version 4 review requested: Bakery site, Site 1 (Acme Studio)",
    );
    expect(out.text).toContain(
      "Acme Studio has sent you a review request for Site 1 (Version 4) of Bakery site.",
    );
  });

  it("changes sent by the client name the company, the site and the version", () => {
    const out = renderNotification({
      ...base,
      kind: "changes_requested",
      actorLabel: "Bakery site",
    });
    expect(out.subject).toBe(
      "Version 4 changes requested: Bakery site, Site 1 (Acme Studio)",
    );
    expect(out.text).toContain(
      "Bakery site has sent changes for Site 1 (Version 4), for your review and implementation.",
    );
    // The company is not said twice.
    expect(
      out.text.match(/Bakery site has sent changes[^\n]*/)![0],
    ).not.toMatch(/of Bakery site/);
  });

  it.each(["comment_added", "review_approved"] as const)(
    "%s also says the site and the version",
    (kind) => {
      const out = renderNotification({ ...base, kind });
      expect(out.text).toContain("Site 1 (Version 4)");
      expect(out.subject).toContain("Site 1");
    },
  );
});

describe("renderNotification", () => {
  it.each(kinds)(
    "%s has a subject, html and text with the same facts",
    (kind) => {
      const out = renderNotification({ ...base, kind });
      expect(out.subject).toContain("Bakery site");
      expect(out.subject).toContain("Acme Studio");
      for (const part of [out.html, out.text]) {
        expect(part).toContain("Bakery site");
        expect(part).toContain("https://app.example.test/companies/abc");
        expect(part).toContain("help@acme.test");
      }
      expect(out.html).toContain('src="https://cdn.example.test/logo.png"');
      expect(out.html).toMatch(/^<!doctype html>/);
      expect(out.html).not.toContain("<script");
    },
  );

  it("escapes everything that comes from a person", () => {
    const out = renderNotification({
      ...base,
      kind: "comment_added",
      companyName: `<b>"x"</b>`,
      actorLabel: "<i>me</i>",
      excerpt: `<img src=x onerror=alert(1)> & more`,
      brand: { ...base.brand, agencyName: "A&B <Co>", logoUrl: null },
    });
    expect(out.html).not.toContain("<img src=x");
    expect(out.html).not.toContain("<b>");
    expect(out.html).toContain("&lt;img src=x onerror=alert(1)&gt; &amp; more");
    expect(out.html).toContain("A&amp;B &lt;Co&gt;");
    // The text version is plain: nothing is escaped there.
    expect(out.text).toContain("A&B <Co>");
  });

  it("keeps a subject on one line whatever the company is called", () => {
    const out = renderNotification({
      ...base,
      companyName: "Line one\r\nBcc: victim@example.test",
    });
    expect(out.subject).not.toMatch(/[\r\n]/);
  });

  it("shortens a long comment", () => {
    const out = renderNotification({
      ...base,
      kind: "comment_added",
      excerpt: "x".repeat(5000),
    });
    expect(out.text.length).toBeLessThan(1500);
    expect(out.text).toContain("…");
  });

  it("falls back to the agency name and a sign-in line without a logo or link", () => {
    const out = renderNotification({
      ...base,
      link: null,
      brand: { ...base.brand, logoUrl: null, supportEmail: null },
    });
    expect(out.html).not.toContain("<img");
    expect(out.html).not.toContain("<a ");
    expect(out.text).toContain("Sign in to Acme Studio");
    expect(out.text).not.toContain("Questions?");
  });

  it("never links or loads from a non-web address", () => {
    const out = renderNotification({
      ...base,
      link: "javascript:alert(1)",
      brand: { ...base.brand, logoUrl: "data:image/png;base64,AAAA" },
    });
    expect(out.html).not.toContain("javascript:");
    expect(out.html).not.toContain("data:image");
  });
});

describe("backoffSeconds", () => {
  it("doubles from a minute and stops at an hour", () => {
    expect([1, 2, 3, 4].map(backoffSeconds)).toEqual([60, 120, 240, 480]);
    expect(backoffSeconds(20)).toBe(3600);
    expect(backoffSeconds(0)).toBe(60);
  });
  it("allows five tries", () => expect(MAX_ATTEMPTS).toBe(5));
});
