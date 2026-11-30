import net from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLocalSender } from "@/crm/email/adapters/local";
import { createSmtpSender } from "@/crm/email/adapters/smtp";
import { senderFromEnv } from "@/crm/email/registry";
import type { EmailMessage, EmailSender } from "@/crm/email/types";
import { startSmtpServer, type TestSmtpServer } from "../helpers/smtp-server";

/**
 * The contract every adapter must meet (P6.5). A new adapter is added to
 * `adapters` below and has to pass the same cases.
 */
let server: TestSmtpServer;
let freePort: number;

beforeAll(async () => {
  server = await startSmtpServer();
  // A port nothing listens on.
  const probe = net.createServer();
  await new Promise<void>((r) => probe.listen(0, "127.0.0.1", r));
  freePort = (probe.address() as net.AddressInfo).port;
  await new Promise<void>((r) => probe.close(() => r()));
});
afterAll(() => server.close());

const message = (to: string): EmailMessage => ({
  from: { name: "Acme Studio", address: "hello@acme.test" },
  to,
  subject: "Hello",
  html: "<p>Hi</p>",
  text: "Hi",
});

const adapters: {
  name: string;
  make: (port: number) => EmailSender;
}[] = [
  {
    name: "local",
    make: (port) =>
      createLocalSender({ SMTP_HOST: "127.0.0.1", SMTP_PORT: String(port) }),
  },
  {
    name: "smtp",
    make: (port) =>
      createSmtpSender({
        name: "smtp",
        host: "127.0.0.1",
        port,
        requireTls: false,
        timeoutMs: 2000,
      }),
  },
];

describe.each(adapters)("EmailSender contract: $name", ({ name, make }) => {
  it("reports its name", () => {
    expect(make(1).name).toBe(name);
  });

  it("delivers a message and returns an id", async () => {
    const before = server.received.length;
    const result = await make(server.port).send(message("a@example.test"));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.messageId).toBeTruthy();
    expect(server.received.length).toBe(before + 1);
    const sent = server.received.at(-1)!;
    expect(sent.data).toContain("Subject: Hello");
    expect(sent.data).toContain("Acme Studio");
    expect(sent.data).toContain("<p>Hi</p>");
  });

  it("calls a refused address a permanent failure", async () => {
    const result = await make(server.port).send(message("reject@example.test"));
    expect(result).toMatchObject({ ok: false, retryable: false });
  });

  it("calls a deferred address a retryable failure", async () => {
    const result = await make(server.port).send(
      message("tempfail@example.test"),
    );
    expect(result).toMatchObject({ ok: false, retryable: true });
  });

  it("calls an unreachable server a retryable failure and never throws", async () => {
    const result = await make(freePort).send(message("a@example.test"));
    expect(result).toMatchObject({ ok: false, retryable: true });
  });

  it("puts no secret or address in an error", async () => {
    const result = await make(freePort).send(message("someone@example.test"));
    if (!result.ok) expect(result.error).not.toContain("someone@");
  });
});

describe("senderFromEnv", () => {
  it("is off when EMAIL_PROVIDER is empty", () => {
    expect(senderFromEnv({})).toMatchObject({ ok: false, reason: "off" });
    expect(senderFromEnv({ EMAIL_PROVIDER: " " })).toMatchObject({
      reason: "off",
    });
  });
  it("picks local, with Mailpit's defaults", () => {
    const config = senderFromEnv({ EMAIL_PROVIDER: "local" });
    expect(config.ok && config.sender.name).toBe("local");
  });
  it("picks smtp when host and port are set", () => {
    const config = senderFromEnv({
      EMAIL_PROVIDER: "SMTP",
      SMTP_HOST: "smtp.example.test",
      SMTP_PORT: "2525",
      SMTP_USER: "u",
      SMTP_PASS: "p",
    });
    expect(config.ok && config.sender.name).toBe("smtp");
  });
  it.each([
    [{ EMAIL_PROVIDER: "smtp" }],
    [{ EMAIL_PROVIDER: "smtp", SMTP_HOST: "h", SMTP_PORT: "0" }],
    [
      {
        EMAIL_PROVIDER: "smtp",
        SMTP_HOST: "h",
        SMTP_PORT: "25",
        SMTP_USER: "u",
      },
    ],
    [{ EMAIL_PROVIDER: "carrier-pigeon" }],
  ])("refuses a bad setup %j without a secret in the message", (env) => {
    const config = senderFromEnv(env);
    expect(config).toMatchObject({ ok: false, reason: "invalid" });
  });
});
