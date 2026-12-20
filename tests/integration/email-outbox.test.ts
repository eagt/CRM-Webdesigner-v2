import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drainOutbox, enqueueEmail, MAX_ATTEMPTS } from "@/crm/email/outbox";
import { notify } from "@/crm/email/notify";
import type { EmailMessage, EmailSender, SendResult } from "@/crm/email/types";
import { addComment } from "@/crm/review/comments";
import { decideReview, requestReview } from "@/crm/review/review-state";
import { ReviewFixture } from "../helpers/review-fixture";
import { withPg } from "../helpers/supabase";

// P6.5: the outbox table and function, the worker, and who is told what.

const f = new ReviewFixture();
beforeAll(async () => {
  await f.setUp({ versions: 1 });
  await withPg((pg) =>
    pg.query(
      `insert into public.organisation_settings
         (organisation_id, agency_name, email_sender_name, email_sender_address, support_email)
       values ($1, 'Acme Studio', 'Acme Team', 'hello@acme.test', 'help@acme.test')`,
      [f.org],
    ),
  );
});
afterAll(async () => {
  await withPg((pg) =>
    pg.query(
      "delete from public.email_outbox where organisation_id = any($1::uuid[])",
      [[f.org, f.otherOrg]],
    ),
  );
  await withPg((pg) =>
    pg.query(
      "delete from public.organisation_settings where organisation_id = $1",
      [f.org],
    ),
  );
  await f.tearDown();
});

const ENV = { EMAIL_PROVIDER: "local", APP_URL: "https://app.example.test" };

/** A sender that records what it was given and answers from a script. */
function fakeSender(
  answer: (m: EmailMessage) => SendResult = () => ({
    ok: true,
    messageId: "<id-1>",
  }),
) {
  const sent: EmailMessage[] = [];
  const sender: EmailSender = {
    name: "fake",
    async send(m) {
      sent.push(m);
      return answer(m);
    },
  };
  return { sender, sent };
}

const rows = async (
  where = "organisation_id = $1",
  args: unknown[] = [f.org],
) =>
  (
    await withPg((pg) =>
      pg.query(
        `select * from public.email_outbox where ${where} order by created_at`,
        args,
      ),
    )
  ).rows;

const email = (over: Partial<Parameters<typeof enqueueEmail>[1]> = {}) => ({
  organisationId: f.org,
  companyId: f.company,
  kind: "comment_added" as const,
  sourceId: randomUUID(),
  recipientUserId: f.ids.client,
  from: { name: "Acme Team", address: "hello@acme.test" },
  subject: "Hi",
  html: "<p>Hi</p>",
  text: "Hi",
  ...over,
});

describe("the queue", () => {
  it("queues once per source, recipient and kind", async () => {
    const one = email();
    expect(await enqueueEmail(f.db, one)).toBe(true);
    expect(await enqueueEmail(f.db, one)).toBe(false);
    expect(await rows("source_id = $1", [one.sourceId])).toHaveLength(1);
  });

  it("is closed to signed-in people and the public", async () => {
    const one = email();
    await enqueueEmail(f.db, one);
    const read = await f.sessions.admin.from("email_outbox").select("id");
    expect(read.error ?? read.data?.length === 0).toBeTruthy();
    const write = await f.sessions.admin.from("email_outbox").insert({
      organisation_id: f.org,
      company_id: f.company,
      kind: "comment_added",
      source_id: randomUUID(),
      recipient_user_id: f.ids.admin,
      from_name: "x",
      from_address: "a@b.test",
      subject: "s",
      html: "h",
      text_body: "t",
    });
    expect(write.error).not.toBeNull();
  });

  it("refuses a subject with a line break or a sender name with a quote", async () => {
    expect(await enqueueEmail(f.db, email({ subject: "a\r\nBcc: x" }))).toBe(
      false,
    );
    expect(
      await enqueueEmail(
        f.db,
        email({ from: { name: 'A"B', address: "a@b.test" } }),
      ),
    ).toBe(false);
  });
});

describe("the worker", () => {
  it("sends a due row once, with the address read from Auth, and records the id", async () => {
    const one = email({ recipientUserId: f.ids.team });
    await enqueueEmail(f.db, one);
    const { sender, sent } = fakeSender();
    await drainOutbox(f.db, sender);
    const mine = sent.filter((m) => m.subject === "Hi");
    expect(mine.length).toBeGreaterThanOrEqual(1);
    const [row] = await rows("source_id = $1", [one.sourceId]);
    expect(row).toMatchObject({
      status: "sent",
      attempts: 1,
      provider_message_id: "<id-1>",
    });
    expect(row.sent_at).not.toBeNull();
    expect(sent.some((m) => m.to.startsWith("p6-team-"))).toBe(true);
    // Sent rows are not sent again.
    const again = fakeSender();
    await drainOutbox(f.db, again.sender);
    expect(again.sent).toHaveLength(0);
  });

  it("retries a retryable failure later, then gives up after the last attempt", async () => {
    const one = email();
    await enqueueEmail(f.db, one);
    const down = fakeSender(() => ({
      ok: false,
      retryable: true,
      error: "SMTP ECONNECTION",
    }));
    const first = await drainOutbox(f.db, down.sender);
    expect(first.retry).toBeGreaterThanOrEqual(1);
    let [row] = await rows("source_id = $1", [one.sourceId]);
    expect(row).toMatchObject({
      status: "pending",
      attempts: 1,
      last_error: "SMTP ECONNECTION",
    });
    expect(new Date(row.next_attempt_at).getTime()).toBeGreaterThan(
      Date.now() + 30_000,
    );
    // Not due yet: nothing is sent.
    const idle = fakeSender();
    await drainOutbox(f.db, idle.sender);
    expect(idle.sent).toHaveLength(0);
    // Make it due on its last attempt.
    await withPg((pg) =>
      pg.query(
        "update public.email_outbox set attempts = $2, next_attempt_at = now() where source_id = $1",
        [one.sourceId, MAX_ATTEMPTS - 1],
      ),
    );
    await drainOutbox(f.db, down.sender);
    [row] = await rows("source_id = $1", [one.sourceId]);
    expect(row).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS });
  });

  it("closes a permanent failure at once", async () => {
    const one = email();
    await enqueueEmail(f.db, one);
    await drainOutbox(
      f.db,
      fakeSender(() => ({ ok: false, retryable: false, error: "SMTP 550" }))
        .sender,
    );
    const [row] = await rows("source_id = $1", [one.sourceId]);
    expect(row).toMatchObject({
      status: "failed",
      attempts: 1,
      last_error: "SMTP 550",
    });
  });

  it("closes a row whose person has no address", async () => {
    const one = email({ recipientUserId: randomUUID() });
    await enqueueEmail(f.db, one);
    const { sender } = fakeSender();
    await drainOutbox(f.db, sender);
    const [row] = await rows("source_id = $1", [one.sourceId]);
    expect(row).toMatchObject({
      status: "failed",
      last_error: "recipient has no address",
    });
  });

  it("picks a row up again when its lease ran out, and never hands one row to two workers", async () => {
    const one = email();
    await enqueueEmail(f.db, one);
    const claim = () =>
      f.db.rpc("claim_email_outbox", {
        batch_size: 100,
        max_attempts: MAX_ATTEMPTS,
        lease_seconds: 600,
      });
    const a = await claim();
    const b = await claim();
    expect(a.data?.some((r) => r.id)).toBe(true);
    const ids = new Set(a.data?.map((r) => r.id));
    expect((b.data ?? []).filter((r) => ids.has(r.id))).toHaveLength(0);
    await withPg((pg) =>
      pg.query(
        "update public.email_outbox set next_attempt_at = now() - interval '1 second' where source_id = $1",
        [one.sourceId],
      ),
    );
    const c = await claim();
    expect(c.data?.some((r) => r.source_id === one.sourceId)).toBe(true);
    // Settle it so later tests are not disturbed.
    await withPg((pg) =>
      pg.query(
        "update public.email_outbox set status='failed' where source_id = $1",
        [one.sourceId],
      ),
    );
  });

  it("refuses silly claim arguments and is closed to signed-in people", async () => {
    const bad = await f.db.rpc("claim_email_outbox", {
      batch_size: 0,
      max_attempts: 5,
      lease_seconds: 60,
    });
    expect(bad.error).not.toBeNull();
    const asUser = await f.sessions.admin.rpc("claim_email_outbox", {
      batch_size: 1,
      max_attempts: 5,
      lease_seconds: 60,
    });
    expect(asUser.error).not.toBeNull();
  });
});

describe("who is told", () => {
  const settle = () =>
    withPg((pg) =>
      pg.query(
        "update public.email_outbox set status = 'failed' where organisation_id = $1 and status in ('pending','sending')",
        [f.org],
      ),
    );
  const queuedFor = async (sourceId: string) =>
    (await rows("source_id = $1", [sourceId]))
      .map((r) => r.recipient_user_id as string)
      .sort();

  it("a client's comment tells the administrator and the assigned team, not the client or the unassigned", async () => {
    await settle();
    const made = await addComment(f.viewers.client, {
      companyId: f.company,
      siteId: f.site,
      version: 1,
      body: "Make the title <b>bigger</b>",
    });
    if (!made.ok) throw new Error("comment failed");
    const out = await notify(
      f.db,
      { type: "comment", id: made.id },
      { ...ENV, EMAIL_PROVIDER: "local", SMTP_PORT: "9" },
    );
    expect(out.status).toBe("queued");
    expect(await queuedFor(made.id)).toEqual([f.ids.admin, f.ids.team].sort());
    const [row] = await rows("source_id = $1 and recipient_user_id = $2", [
      made.id,
      f.ids.team,
    ]);
    expect(row).toMatchObject({
      kind: "comment_added",
      from_name: "Acme Team",
      from_address: "hello@acme.test",
    });
    expect(row.subject).toContain("has a new comment");
    expect(row.html).toContain("&lt;b&gt;bigger&lt;/b&gt;");
    expect(row.html).toContain(
      `https://app.example.test/companies/${f.company}`,
    );
    expect(row.html).toContain("help@acme.test");
    // A repeat does not queue twice.
    await notify(
      f.db,
      { type: "comment", id: made.id },
      { ...ENV, SMTP_PORT: "9" },
    );
    expect(await queuedFor(made.id)).toHaveLength(2);
  });

  it("a review request tells the client; the answer tells the team", async () => {
    await settle();
    const asked = await requestReview(f.viewers.team, {
      companyId: f.company,
      siteId: f.site,
      version: 1,
    });
    if (!asked.ok) throw new Error("request failed");
    await notify(
      f.db,
      { type: "review_event", id: asked.id },
      { ...ENV, SMTP_PORT: "9" },
    );
    expect(await queuedFor(asked.id)).toEqual([f.ids.client]);
    const [asking] = await rows("source_id = $1", [asked.id]);
    expect(asking.kind).toBe("review_requested");

    const answered = await decideReview(f.viewers.client, {
      companyId: f.company,
      siteId: f.site,
      version: 1,
      decision: "changes_requested",
      note: "Logo too small",
    });
    if (!answered.ok) throw new Error("decide failed");
    await notify(
      f.db,
      { type: "review_event", id: answered.id },
      { ...ENV, SMTP_PORT: "9" },
    );
    expect(await queuedFor(answered.id)).toEqual(
      [f.ids.admin, f.ids.team].sort(),
    );
    const [row] = await rows("source_id = $1", [answered.id]);
    expect(row.kind).toBe("changes_requested");
    expect(row.text_body).toContain("Logo too small");
  });

  it("queues nothing when email is off, or the organisation has no sender address", async () => {
    await settle();
    const made = await addComment(f.viewers.client, {
      companyId: f.company,
      siteId: f.site,
      version: 1,
      body: "Another",
    });
    if (!made.ok) throw new Error("comment failed");
    expect(
      await notify(
        f.db,
        { type: "comment", id: made.id },
        { APP_URL: ENV.APP_URL },
      ),
    ).toEqual({ status: "skipped", reason: "off" });
    expect(
      await notify(
        f.db,
        { type: "comment", id: made.id },
        { EMAIL_PROVIDER: "nope" },
      ),
    ).toEqual({ status: "skipped", reason: "invalid" });
    await withPg((pg) =>
      pg.query(
        "update public.organisation_settings set email_sender_address = null where organisation_id = $1",
        [f.org],
      ),
    );
    expect(
      await notify(
        f.db,
        { type: "comment", id: made.id },
        { ...ENV, SMTP_PORT: "9" },
      ),
    ).toEqual({ status: "skipped", reason: "not_configured" });
    expect(await queuedFor(made.id)).toEqual([]);
    await withPg((pg) =>
      pg.query(
        "update public.organisation_settings set email_sender_address = 'hello@acme.test' where organisation_id = $1",
        [f.org],
      ),
    );
  });

  it("a missing source is skipped, never an error", async () => {
    expect(
      await notify(
        f.db,
        { type: "comment", id: randomUUID() },
        { ...ENV, SMTP_PORT: "9" },
      ),
    ).toEqual({ status: "skipped", reason: "not_found" });
  });
});
