import { createLocalSender } from "./adapters/local";
import { createSmtpSender } from "./adapters/smtp";
import type { EmailSender } from "./types";

type Env = Record<string, string | undefined>;

export const EMAIL_PROVIDERS = ["local", "smtp"] as const;
export type EmailProvider = (typeof EMAIL_PROVIDERS)[number];

export type SenderConfig =
  | { ok: true; sender: EmailSender }
  /** `off`: `EMAIL_PROVIDER` is empty, so no email is sent (not an error). `invalid`: it is set to something we cannot use. */
  | { ok: false; reason: "off" | "invalid"; message: string };

/**
 * Pick the adapter named by `EMAIL_PROVIDER`. Unset means email is off. The
 * only place that maps a provider name to code: a new provider is one adapter
 * file and one line here. Never throws, and `message` never holds a secret.
 */
export function senderFromEnv(env: Env = process.env): SenderConfig {
  const provider = (env.EMAIL_PROVIDER ?? "").trim().toLowerCase();
  if (provider === "") {
    return { ok: false, reason: "off", message: "EMAIL_PROVIDER is not set" };
  }
  if (provider === "local") {
    return { ok: true, sender: createLocalSender(env) };
  }
  if (provider === "smtp") {
    const host = env.SMTP_HOST?.trim();
    const port = Number(env.SMTP_PORT);
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
      return {
        ok: false,
        reason: "invalid",
        message: "EMAIL_PROVIDER=smtp needs SMTP_HOST and SMTP_PORT",
      };
    }
    const user = env.SMTP_USER || undefined;
    const pass = env.SMTP_PASS || undefined;
    if ((user === undefined) !== (pass === undefined)) {
      return {
        ok: false,
        reason: "invalid",
        message: "SMTP_USER and SMTP_PASS must be set together",
      };
    }
    return {
      ok: true,
      sender: createSmtpSender({
        name: "smtp",
        host,
        port,
        user,
        pass,
        requireTls: true,
      }),
    };
  }
  return {
    ok: false,
    reason: "invalid",
    message: `EMAIL_PROVIDER must be one of: ${EMAIL_PROVIDERS.join(", ")}`,
  };
}
