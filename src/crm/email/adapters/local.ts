import type { EmailSender } from "../types";
import { createSmtpSender } from "./smtp";

/**
 * Adapter: a catch-all inbox on this machine (Mailpit, `docker run -p
 * 1025:1025 -p 8025:8025 axllent/mailpit`; read the mail at
 * http://localhost:8025). Plain SMTP with no login and no TLS, which is why it
 * is for development only. Mailpit is MIT-licensed and free.
 */
export function createLocalSender(
  env: Record<string, string | undefined>,
): EmailSender {
  const port = Number(env.SMTP_PORT);
  return createSmtpSender({
    name: "local",
    host: env.SMTP_HOST || "127.0.0.1",
    port: Number.isInteger(port) && port > 0 ? port : 1025,
    requireTls: false,
  });
}
