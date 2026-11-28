import { describe, expect, it } from "vitest";
import { DEFAULT_NEXT, safeNext } from "@/crm/auth/safe-next";

// P5.1: the place to go after signing in comes from the address bar, so only a
// path on this site may be followed (no open redirect after a password is typed).

describe("safeNext", () => {
  it.each([
    "/questionnaire",
    "/account?password=saved",
    "/sites/11111111-1111-4111-8111-111111111111/editor",
    "/sites/x/answers#top",
  ])("follows the path %s", (path) => {
    expect(safeNext(path)).toBe(path);
  });

  it.each([
    ["another host", "https://evil.example/x"],
    ["a protocol-relative address", "//evil.example"],
    ["a protocol-relative address with a slash first", "///evil.example"],
    ["a backslash host", "/\\evil.example"],
    ["a backslash anywhere", "/ok\\evil"],
    ["an encoded backslash", "/%5Cevil.example"],
    ["an encoded slash after the slash", "/%2fevil.example"],
    ["a javascript: address", "javascript:alert(1)"],
    ["no leading slash", "account"],
    ["a control character", "/ok\n/evil"],
    ["a tab", "/\t/evil.example"],
    ["an empty string", ""],
    ["a very long string", `/${"a".repeat(600)}`],
    ["not a string", 42],
    ["nothing", undefined],
  ])("falls back for %s", (_name, value) => {
    expect(safeNext(value)).toBe(DEFAULT_NEXT);
  });

  it("uses the fallback it is given", () => {
    expect(safeNext("//evil.example", "/home")).toBe("/home");
  });
});
