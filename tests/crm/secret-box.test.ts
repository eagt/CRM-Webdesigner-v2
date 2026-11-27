import { createCipheriv, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  canEncrypt,
  decryptSecret,
  encryptSecret,
  ENCRYPTION_SECRET_ENV,
  needsReencryption,
  PREVIOUS_ENCRYPTION_SECRET_ENV,
  reencryptSecret,
  SecretBoxError,
  secretKeyId,
} from "@/crm/secret-box";

// P3.7a, hardened in P3.7b: the encryption of an AI service key at rest.

const secret = (bytes = 32) => randomBytes(bytes).toString("base64");
const env = (bytes = 32) => ({ [ENCRYPTION_SECRET_ENV]: secret(bytes) });
const CONTEXT =
  '["ai_provider_settings","org-1","openai_compatible","https://a.test/v1"]';
const OTHER_CONTEXT =
  '["ai_provider_settings","org-1","openai_compatible","https://b.test/v1"]';
const KEY = "sk-or-v1-0123456789abcdef";

/** The error a call throws, so its code and message can be checked. */
function thrown(attempt: () => unknown): SecretBoxError {
  try {
    attempt();
  } catch (error) {
    expect(error).toBeInstanceOf(SecretBoxError);
    return error as SecretBoxError;
  }
  throw new Error("expected a SecretBoxError");
}

/** One part of a stored value with one byte changed (always a real change). */
function flipByte(stored: string, part: 2 | 3 | 4, index = 0): string {
  const parts = stored.split(":");
  const bytes = Buffer.from(parts[part]!, "base64url");
  bytes[index] = bytes[index]! ^ 0x01;
  parts[part] = bytes.toString("base64url");
  return parts.join(":");
}

describe("secret box", () => {
  it("round-trips a secret in the v2 form and never stores it in the clear", () => {
    const e = env();
    const stored = encryptSecret(KEY, CONTEXT, e);
    // v2 : key id (6 bytes) : IV (12 bytes) : tag (16 bytes) : body
    expect(stored).toMatch(/^v2:[\w-]{8}:[\w-]{16}:[\w-]{22}:[\w-]+$/);
    expect(stored).not.toContain(KEY);
    expect(decryptSecret(stored, CONTEXT, e)).toBe(KEY);
  });

  it("uses a new IV every time, so the same key encrypts differently", () => {
    const e = env();
    const a = encryptSecret(KEY, CONTEXT, e).split(":");
    const b = encryptSecret(KEY, CONTEXT, e).split(":");
    expect(a[1]).toBe(b[1]); // same secret, same key id
    expect(a[2]).not.toBe(b[2]); // new IV
    expect(a[4]).not.toBe(b[4]);
  });

  it("handles non-ASCII and long values", () => {
    const e = env();
    const value = "ключ-🔑-".repeat(100);
    expect(decryptSecret(encryptSecret(value, CONTEXT, e), CONTEXT, e)).toBe(
      value,
    );
  });

  it("does not decrypt in another context (another organisation, kind or address)", () => {
    const e = env();
    const stored = encryptSecret(KEY, CONTEXT, e);
    const error = thrown(() => decryptSecret(stored, OTHER_CONTEXT, e));
    expect(error.code).toBe("cannot_decrypt");
    expect(error.message).not.toContain(KEY);
  });

  it.each([
    ["the IV", 2],
    ["the tag", 3],
    ["the ciphertext", 4],
  ] as const)("refuses a value whose %s was changed", (_name, part) => {
    const e = env();
    const stored = encryptSecret(KEY, CONTEXT, e);
    for (const index of [0, 5]) {
      const error = thrown(() =>
        decryptSecret(flipByte(stored, part, index), CONTEXT, e),
      );
      expect(error.code).toBe("cannot_decrypt");
      expect(error.message).not.toContain(KEY);
    }
  });

  it("authenticates the header: a value relabelled with another key id is refused", () => {
    const e = env();
    const stored = encryptSecret(KEY, CONTEXT, e).split(":");
    stored[1] = "AAAAAAAA";
    // The relabelled id is no secret this server holds.
    expect(thrown(() => decryptSecret(stored.join(":"), CONTEXT, e)).code).toBe(
      "unknown_secret",
    );
  });

  it("refuses a shortened tag, even one that would verify on older Node releases", () => {
    const e = env();
    const key = Buffer.from(e[ENCRYPTION_SECRET_ENV], "base64");
    const header = encryptSecret(KEY, CONTEXT, e)
      .split(":")
      .slice(0, 2)
      .join(":");
    for (const tagLength of [4, 8, 12]) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv, {
        authTagLength: tagLength,
      });
      cipher.setAAD(Buffer.from(`${header}|${CONTEXT}`, "utf8"));
      const body = Buffer.concat([cipher.update(KEY, "utf8"), cipher.final()]);
      const forged = [
        header,
        iv.toString("base64url"),
        cipher.getAuthTag().toString("base64url"),
        body.toString("base64url"),
      ].join(":");
      expect(
        thrown(() => decryptSecret(forged, CONTEXT, e)).code,
        `${tagLength}-byte tag`,
      ).toBe("cannot_decrypt");
    }
  });

  it("refuses an IV of the wrong length", () => {
    const e = env();
    const parts = encryptSecret(KEY, CONTEXT, e).split(":");
    parts[2] = randomBytes(16).toString("base64url");
    expect(thrown(() => decryptSecret(parts.join(":"), CONTEXT, e)).code).toBe(
      "cannot_decrypt",
    );
  });

  it.each([
    ["empty", ""],
    ["too few parts", "v2:abcdefgh:a:b"],
    ["too many parts", "v2:abcdefgh:a:b:c:d"],
    ["the old v1 form", "v1:aaaa:bbbb:cccc"],
    ["an unknown version", "v3:abcdefgh:aaaa:bbbb:cccc"],
    ["characters outside base64url", "v2:abcdefgh:aa+a:bb/b:cc=c"],
  ])("refuses a malformed value (%s)", (_name, stored) => {
    expect(thrown(() => decryptSecret(stored, CONTEXT, env())).code).toBe(
      "cannot_decrypt",
    );
  });

  it("refuses a value sealed with a secret the server no longer has", () => {
    const stored = encryptSecret(KEY, CONTEXT, env());
    const error = thrown(() => decryptSecret(stored, CONTEXT, env()));
    expect(error.code).toBe("unknown_secret");
    expect(error.message).not.toContain(KEY);
  });

  it.each([
    ["missing", {}],
    ["blank", { [ENCRYPTION_SECRET_ENV]: "  " }],
    ["too short", env(16)],
    ["too long", env(33)],
    [
      "fine, but the previous secret is malformed",
      { ...env(), [PREVIOUS_ENCRYPTION_SECRET_ENV]: secret(16) },
    ],
  ])("refuses to work when the encryption secret is %s", (_name, e) => {
    expect(canEncrypt(e)).toBe(false);
    expect(thrown(() => encryptSecret(KEY, CONTEXT, e)).code).toBe(
      "not_configured",
    );
    expect(
      thrown(() => decryptSecret("v2:abcdefgh:a:b:c", CONTEXT, e)).code,
    ).toBe("not_configured");
  });

  it("accepts a good secret, with or without a previous one", () => {
    expect(canEncrypt(env())).toBe(true);
    expect(
      canEncrypt({ ...env(), [PREVIOUS_ENCRYPTION_SECRET_ENV]: secret() }),
    ).toBe(true);
    expect(canEncrypt({ ...env(), [PREVIOUS_ENCRYPTION_SECRET_ENV]: "" })).toBe(
      true,
    );
  });
});

describe("rotation", () => {
  const oldSecret = secret();
  const newSecret = secret();
  const before = { [ENCRYPTION_SECRET_ENV]: oldSecret };
  const during = {
    [ENCRYPTION_SECRET_ENV]: newSecret,
    [PREVIOUS_ENCRYPTION_SECRET_ENV]: oldSecret,
  };
  const after = { [ENCRYPTION_SECRET_ENV]: newSecret };

  it("decrypts with the previous secret, and seals again with the current one", () => {
    const stored = encryptSecret(KEY, CONTEXT, before);
    expect(needsReencryption(stored, before)).toBe(false);
    expect(needsReencryption(stored, during)).toBe(true);
    expect(decryptSecret(stored, CONTEXT, during)).toBe(KEY);

    const resealed = reencryptSecret(stored, CONTEXT, during);
    expect(secretKeyId(resealed)).not.toBe(secretKeyId(stored));
    expect(needsReencryption(resealed, during)).toBe(false);
    // Once the previous secret is gone, only the resealed value still works.
    expect(decryptSecret(resealed, CONTEXT, after)).toBe(KEY);
    expect(thrown(() => decryptSecret(stored, CONTEXT, after)).code).toBe(
      "unknown_secret",
    );
  });

  it("keeps the context when sealing again", () => {
    const resealed = reencryptSecret(
      encryptSecret(KEY, CONTEXT, before),
      CONTEXT,
      during,
    );
    expect(
      thrown(() => decryptSecret(resealed, OTHER_CONTEXT, after)).code,
    ).toBe("cannot_decrypt");
  });

  it("new values are always sealed with the current secret", () => {
    expect(secretKeyId(encryptSecret(KEY, CONTEXT, during))).toBe(
      secretKeyId(encryptSecret(KEY, CONTEXT, after)),
    );
  });

  it("a previous secret equal to the current one is ignored", () => {
    const same = {
      [ENCRYPTION_SECRET_ENV]: newSecret,
      [PREVIOUS_ENCRYPTION_SECRET_ENV]: newSecret,
    };
    expect(
      decryptSecret(encryptSecret(KEY, CONTEXT, same), CONTEXT, after),
    ).toBe(KEY);
  });
});
