import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

/**
 * Encrypts a small secret (an AI service key) for storage in the database
 * (P3.7a, hardened in P3.7b).
 *
 * - AES-256-GCM, a random 96-bit IV per value, a full 128-bit tag. The IV and
 *   tag lengths are checked on the way back in, and the decipher is told the
 *   tag length, so a shortened tag is refused on every supported Node release.
 * - The encryption secret comes from the server environment
 *   (`AI_KEY_ENCRYPTION_SECRET`: 32 random bytes, base64; generate one with
 *   `openssl rand -base64 32`). It is random, so it is used as the key as it is
 *   (no key derivation).
 * - `context` is authenticated data: the caller binds the value to where it may
 *   be used (the provider settings bind the organisation, the kind and the
 *   address of the service). Decrypting with any other context fails.
 *
 * Stored form: `v2:<key id>:<iv>:<tag>:<ciphertext>`, each part base64url. The
 * key id (`secretKeyId`) names the secret that sealed the value, and the whole
 * header is authenticated too.
 *
 * Rotation: set the new secret as `AI_KEY_ENCRYPTION_SECRET` and the old one as
 * `AI_KEY_ENCRYPTION_SECRET_PREVIOUS`. Values sealed with either decrypt;
 * `needsReencryption` says which still use the old one, and
 * `reencryptSecret` seals them again with the new one. When none is left,
 * remove the previous secret.
 *
 * Server-side only. The plaintext and the secrets never appear in an error
 * message.
 */

export const ENCRYPTION_SECRET_ENV = "AI_KEY_ENCRYPTION_SECRET";
export const PREVIOUS_ENCRYPTION_SECRET_ENV =
  "AI_KEY_ENCRYPTION_SECRET_PREVIOUS";

const FORMAT = "v2";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const KEY_ID_BYTES = 6;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

export type SecretBoxErrorCode =
  /** The environment has no usable encryption secret (or a malformed previous one). */
  | "not_configured"
  /** The value was sealed with a secret the environment no longer holds. */
  | "unknown_secret"
  /** The stored value is damaged, or belongs to another context. */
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

interface Secret {
  id: string;
  key: Buffer;
}

function secretFrom(
  text: string | undefined,
  name: string,
): Secret | undefined {
  const value = text?.trim();
  if (!value) return undefined;
  const key = Buffer.from(value, "base64");
  if (key.length !== KEY_BYTES) {
    throw new SecretBoxError(
      "not_configured",
      `${name} must be ${KEY_BYTES} random bytes, base64 (openssl rand -base64 32)`,
    );
  }
  return { id: keyIdOf(key), key };
}

/** A short, non-secret name for a secret: the first bytes of a labelled hash. */
function keyIdOf(key: Buffer): string {
  return createHash("sha256")
    .update("webdesigner-crm/ai-key-id\0")
    .update(key)
    .digest()
    .subarray(0, KEY_ID_BYTES)
    .toString("base64url");
}

function secretsFrom(env: Env): { current: Secret; previous?: Secret } {
  const current = secretFrom(env[ENCRYPTION_SECRET_ENV], ENCRYPTION_SECRET_ENV);
  if (!current) {
    throw new SecretBoxError(
      "not_configured",
      `${ENCRYPTION_SECRET_ENV} must be set to ${KEY_BYTES} random bytes, base64 (openssl rand -base64 32)`,
    );
  }
  const previous = secretFrom(
    env[PREVIOUS_ENCRYPTION_SECRET_ENV],
    PREVIOUS_ENCRYPTION_SECRET_ENV,
  );
  return previous && previous.id !== current.id
    ? { current, previous }
    : { current };
}

/** Whether a key can be stored: the environment has a usable encryption secret. */
export function canEncrypt(env: Env = process.env): boolean {
  try {
    secretsFrom(env);
    return true;
  } catch {
    return false;
  }
}

function aad(header: string, context: string): Buffer {
  return Buffer.from(`${header}|${context}`, "utf8");
}

export function encryptSecret(
  plaintext: string,
  context: string,
  env: Env = process.env,
): string {
  const { current } = secretsFrom(env);
  const header = `${FORMAT}:${current.id}`;
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", current.key, iv, {
    authTagLength: TAG_BYTES,
  });
  cipher.setAAD(aad(header, context));
  const body = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  return [
    header,
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    body.toString("base64url"),
  ].join(":");
}

const unreadable = () =>
  new SecretBoxError("cannot_decrypt", "The stored key is not readable");

interface Parsed {
  header: string;
  keyId: string;
  iv: Buffer;
  tag: Buffer;
  body: Buffer;
}

function parse(stored: string): Parsed {
  const parts = stored.split(":");
  if (parts.length !== 5) throw unreadable();
  const [format, keyId, iv, tag, body] = parts as [
    string,
    string,
    string,
    string,
    string,
  ];
  if (
    format !== FORMAT ||
    ![keyId, iv, tag, body].every((p) => BASE64URL.test(p))
  ) {
    throw unreadable();
  }
  const parsed = {
    header: `${format}:${keyId}`,
    keyId,
    iv: Buffer.from(iv, "base64url"),
    tag: Buffer.from(tag, "base64url"),
    body: Buffer.from(body, "base64url"),
  };
  if (parsed.iv.length !== IV_BYTES || parsed.tag.length !== TAG_BYTES) {
    throw unreadable();
  }
  return parsed;
}

/** The key id of a stored value (which secret sealed it). Throws `cannot_decrypt` for a malformed value. */
export function secretKeyId(stored: string): string {
  return parse(stored).keyId;
}

export function decryptSecret(
  stored: string,
  context: string,
  env: Env = process.env,
): string {
  const { current, previous } = secretsFrom(env);
  const value = parse(stored);
  const secret = [current, previous].find((s) => s?.id === value.keyId);
  if (!secret) {
    throw new SecretBoxError(
      "unknown_secret",
      "The stored key was sealed with an encryption secret this server does not have",
    );
  }
  try {
    const decipher = createDecipheriv("aes-256-gcm", secret.key, value.iv, {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(aad(value.header, context));
    decipher.setAuthTag(value.tag);
    return Buffer.concat([
      decipher.update(value.body),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw unreadable();
  }
}

/** Whether a stored value was sealed with something other than the current secret. */
export function needsReencryption(
  stored: string,
  env: Env = process.env,
): boolean {
  return secretKeyId(stored) !== secretsFrom(env).current.id;
}

/** The same secret sealed again with the current encryption secret (and a new IV). */
export function reencryptSecret(
  stored: string,
  context: string,
  env: Env = process.env,
): string {
  return encryptSecret(decryptSecret(stored, context, env), context, env);
}
