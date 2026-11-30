/**
 * The provider-neutral email interface (P6.5). Everything outside
 * `adapters/` sees only these types; a provider's own types and SDK stay
 * inside its adapter file. To change provider: write one adapter file, add it
 * to `registry.ts`, set `EMAIL_PROVIDER`.
 */

/** A finished message: rendered by our own templates, ready for any provider. */
export interface EmailMessage {
  /** The sender as shown to the reader. */
  from: { name: string; address: string };
  to: string;
  subject: string;
  html: string;
  text: string;
}

export type SendResult =
  | {
      ok: true;
      /** The provider's id for the message, kept in `email_outbox`. */
      messageId: string | null;
    }
  | {
      ok: false;
      /** `true`: the same message may work later (a timeout, a busy server). `false`: it never will (a refused address). */
      retryable: boolean;
      /** A short reason with no secrets in it; stored in `email_outbox.last_error`. */
      error: string;
    };

export interface EmailSender {
  /** Which adapter this is (`local`, `smtp`). */
  readonly name: string;
  /** Never throws: every failure is a `SendResult`. */
  send(message: EmailMessage): Promise<SendResult>;
}
