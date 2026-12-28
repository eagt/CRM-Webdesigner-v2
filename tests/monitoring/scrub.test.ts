import { describe, expect, it } from "vitest";
import { eventFromError, scrubPath, scrubText } from "@/monitoring/scrub";

// X.2: nothing personal, no client text and no secret may leave for the
// monitoring service. These tests are the rule.

describe("scrubText", () => {
  it("removes email addresses", () => {
    expect(scrubText("failed for jane.doe+x@example.co.uk now")).toBe(
      "failed for <email> now",
    );
  });

  it("removes the query and fragment of an address, and its login", () => {
    expect(
      scrubText(
        "GET https://user:pw@example.com/a/b?token=abc&x=1#frag failed",
      ),
    ).toBe("GET https://example.com/a/b failed");
  });

  it("replaces ids, JWTs and long keys", () => {
    const jwt =
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnopqrstuvwxyz012345";
    const out = scrubText(
      `site 3f2b8c1e-1111-4222-8333-444455556666 jwt ${jwt} key sk_live_abcdefghijklmnop1234 hex 0123456789abcdef0123456789abcdef`,
    );
    expect(out).toBe("site <id> jwt <token> key <token> hex <token>");
  });

  it("replaces long quoted strings (client text) and keeps short ones", () => {
    expect(
      scrubText(
        `Invalid "title" value "Welcome to our bakery, the best bread in town"`,
      ),
    ).toBe(`Invalid "title" value "<text>"`);
  });

  it("cuts long text", () => {
    expect(scrubText("x".repeat(2000), 100).length).toBeLessThanOrEqual(101);
  });
});

describe("scrubPath", () => {
  it("drops the query and turns ids into :id", () => {
    expect(
      scrubPath("/live/3f2b8c1e-1111-4222-8333-444455556666/about?x=1"),
    ).toBe("/live/:id/about");
  });
  it("keeps a plain path", () => {
    expect(scrubPath("/companies")).toBe("/companies");
  });
});

describe("eventFromError", () => {
  it("builds an event from an Error", () => {
    const err = new TypeError("bad mail a@b.com");
    err.stack = `TypeError: bad mail a@b.com\n    at f (/Users/jane/dev/app/src/crm/x.ts:10:5)\n    at g (/var/task/node_modules/next/dist/a.js:1:1)`;
    const e = eventFromError(err, { where: "live:load" });
    expect(e.name).toBe("TypeError");
    expect(e.message).toBe("bad mail <email>");
    expect(e.where).toBe("live:load");
    expect(e.stack).toContain("src/crm/x.ts:10:5");
    expect(e.stack).toContain("node_modules/next/dist/a.js:1:1");
    expect(e.stack).not.toContain("/Users/jane");
    expect(e.stack).not.toContain("/var/task");
    expect(e.stack).not.toContain("a@b.com");
  });

  it("copes with a thrown string or object", () => {
    expect(eventFromError("boom oops", {}).message).toBe("boom oops");
    expect(eventFromError({ a: 1 }, {}).name).toBe("NonError");
  });

  it("scrubs the route and keeps the digest", () => {
    const e = eventFromError(new Error("x"), {
      path: "/live/3f2b8c1e-1111-4222-8333-444455556666?x=1",
      digest: "abc123",
    });
    expect(e.path).toBe("/live/:id");
    expect(e.digest).toBe("abc123");
  });
});
