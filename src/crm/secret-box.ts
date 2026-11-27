import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Encrypts a small secret (an AI service key) for storage in the database
 * (P3.7a). AES-256-GCM with a random 96-bit IV per value, the encryption secret
 * from the server environment (`AI_KEY_ENCRYPTION_SECRET`: 32 random bytes,
 * base64; generate one with `openssl rand -base64 32`), and the organisation's
 * id as additional authenticated data, so a ciphertext copied to another
 * organisation's row does not decrypt.
 *
 * Stored form: `v1:<iv>:<tag>:<ciphertext>`, each part base64url. The `v1`
 * leaves room to change the scheme; to rotate the secret, decrypt with the old
 * one and save again (a reviewed one-off, nothing here keeps two secrets).
 *
 * Server-side only. The plaintext and the secret never appear in an error
 * message.
 */

export const ENCRYPTION_SECRET_ENV = "AI_KEY_ENCRYPTION_SECRET";

export type SecretBoxErrorCode =
  /** The environment has no usable encryption secret. */
  | "not_configured"
  /** The stored value is damaged, was encrypted with another secret, or belongs to another organisation. */
  | "cannot_decrypt";

export class SecretBoxError extends Error {
  readonly code: SecretBoxErrorCode;
  constructor(code: SecretBoxErrorCode, message: string) {
    super(message);
    this.name = "SecretBoxError";
    this.code = code;
  }
}

type Env = Record<string, string | undefined>;

function keyFrom(env: Env): Buffer {
  const text = env[ENCRYPTION_SECRET_ENV]?.trim();
  const key = text ? Buffer.from(text, "base64") : undefined;
  if (!key || key.length !== 32) {
    throw new SecretBoxError(
      "not_configured",
      `${ENCRYPTION_SECRET_ENV} must be set to 32 random bytes, base64 (openssl rand -base64 32)`,
    );
  }
  return key;
}

/** Whether a key can be stored: the environment has a usable encryption secret. */
export function canEncrypt(env: Env = process.env): boolean {
  try {
    keyFrom(env);
    return true;
  } catch {
    return false;
  }
}

export function encryptSecret(
  plaintext: string,
  context: string,
  env: Env = process.env,
): string {
  const key = keyFrom(env);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const body = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    body.toString("base64url"),
  ].join(":");
}

export function decryptSecret(
  stored: string,
  context: string,
  env: Env = process.env,
): string {
  const key = keyFrom(env);
  const [version, iv, tag, body] = stored.split(":");
  if (version !== "v1" || !iv || !tag || !body) {
    throw new SecretBoxError(
      "cannot_decrypt",
      "The stored key is not readable",
    );
  }
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(iv, "base64url"),
    );
    decipher.setAAD(Buffer.from(context, "utf8"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(body, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new SecretBoxError(
      "cannot_decrypt",
      "The stored key is not readable",
    );
  }
}
