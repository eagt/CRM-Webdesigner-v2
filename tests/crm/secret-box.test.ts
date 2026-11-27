import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  canEncrypt,
  decryptSecret,
  encryptSecret,
  ENCRYPTION_SECRET_ENV,
  SecretBoxError,
} from "@/crm/secret-box";

// P3.7a: the encryption of an AI service key at rest.

const env = (bytes = 32) => ({
  [ENCRYPTION_SECRET_ENV]: randomBytes(bytes).toString("base64"),
});
const ORG = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";
const KEY = "sk-or-v1-0123456789abcdef";

describe("secret box", () => {
  it("round-trips a secret and never stores it in the clear", () => {
    const e = env();
    const stored = encryptSecret(KEY, ORG, e);
    expect(stored).toMatch(/^v1:[\w-]+:[\w-]+:[\w-]+$/);
    expect(stored).not.toContain(KEY);
    expect(decryptSecret(stored, ORG, e)).toBe(KEY);
  });

  it("uses a new IV every time, so the same key encrypts differently", () => {
    const e = env();
    expect(encryptSecret(KEY, ORG, e)).not.toBe(encryptSecret(KEY, ORG, e));
  });

  it("handles non-ASCII and long values", () => {
    const e = env();
    const value = "ключ-🔑-".repeat(100);
    expect(decryptSecret(encryptSecret(value, ORG, e), ORG, e)).toBe(value);
  });

  it("does not decrypt for another organisation, with another secret, or when changed", () => {
    const e = env();
    const stored = encryptSecret(KEY, ORG, e);
    const attempts = [
      () => decryptSecret(stored, OTHER, e),
      () => decryptSecret(stored, ORG, env()),
      () => decryptSecret(stored.slice(0, -2) + "AA", ORG, e),
      () => decryptSecret("v1:a:b", ORG, e),
      () => decryptSecret("v2:a:b:c", ORG, e),
      () => decryptSecret("", ORG, e),
    ];
    for (const attempt of attempts) {
      try {
        attempt();
        throw new Error("expected a failure");
      } catch (error) {
        expect(error).toBeInstanceOf(SecretBoxError);
        expect((error as SecretBoxError).code).toBe("cannot_decrypt");
        expect((error as Error).message).not.toContain(KEY);
      }
    }
  });

  it.each([
    ["missing", {}],
    ["blank", { [ENCRYPTION_SECRET_ENV]: "  " }],
    ["too short", env(16)],
    ["too long", env(33)],
  ])("refuses when the encryption secret is %s", (_name, e) => {
    expect(canEncrypt(e)).toBe(false);
    expect(() => encryptSecret(KEY, ORG, e)).toThrow(SecretBoxError);
    expect(() => decryptSecret("v1:a:b:c", ORG, e)).toThrow(SecretBoxError);
  });

  it("accepts a good secret", () => {
    expect(canEncrypt(env())).toBe(true);
  });
});
