import nodemailer from "nodemailer";
import type { EmailMessage, EmailSender, SendResult } from "../types";

/**
 * Adapter: any SMTP server (Mailtrap, a hosting provider's relay, Mailpit).
 * The only file that knows `nodemailer`; `local.ts` reuses it. The rest of the
 * app sees `EmailSender`.
 */

export interface SmtpOptions {
  name: string;
  host: string;
  port: number;
  user?: string;
  pass?: string;
  /**
   * Refuse to send unless the connection is encrypted (STARTTLS, or implicit
   * TLS on port 465), so a password never crosses the network in clear. Only
   * the local adapter and the tests turn this off.
   */
  requireTls: boolean;
  /** Milliseconds for connecting and for each step. */
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;

// nodemailer error codes that mean "try again later": the network, the
// server's load, or a login that the owner may still fix.
const RETRYABLE_CODES = new Set([
  "ECONNECTION",
  "ETIMEDOUT",
  "ESOCKET",
  "ECONNREFUSED",
  "ECONNRESET",
  "EDNS",
  "EAUTH",
]);

/** Pure: map a failure to a result. Nothing in the text can hold a password. */
function toFailure(error: unknown): SendResult {
  const e = (error ?? {}) as { code?: unknown; responseCode?: unknown };
  const code = typeof e.code === "string" ? e.code : "";
  const status = typeof e.responseCode === "number" ? e.responseCode : null;
  const label = [code || "error", status ? String(status) : null]
    .filter(Boolean)
    .join(" ");
  if (status !== null) {
    // 4xx: the server asks us to try again. 5xx: it refuses for good.
    return {
      ok: false,
      retryable: status >= 400 && status < 500,
      error: `SMTP ${label}`,
    };
  }
  return {
    ok: false,
    retryable: RETRYABLE_CODES.has(code) || code === "",
    error: `SMTP ${label}`,
  };
}

export function createSmtpSender(options: SmtpOptions): EmailSender {
  const timeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const transport = nodemailer.createTransport({
    host: options.host,
    port: options.port,
    secure: options.port === 465,
    requireTLS: options.requireTls && options.port !== 465,
    ignoreTLS: !options.requireTls,
    auth:
      options.user !== undefined && options.pass !== undefined
        ? { user: options.user, pass: options.pass }
        : undefined,
    connectionTimeout: timeout,
    greetingTimeout: timeout,
    socketTimeout: timeout,
  });
  return {
    name: options.name,
    async send(message: EmailMessage): Promise<SendResult> {
      try {
        const info = await transport.sendMail({
          from: { name: message.from.name, address: message.from.address },
          to: message.to,
          subject: message.subject,
          html: message.html,
          text: message.text,
        });
        if (info.rejected.length > 0) {
          return {
            ok: false,
            retryable: false,
            error: "SMTP recipient rejected",
          };
        }
        return { ok: true, messageId: info.messageId || null };
      } catch (error) {
        return toFailure(error);
      }
    },
  };
}
