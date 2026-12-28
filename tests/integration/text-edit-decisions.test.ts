import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setSectionGrants } from "@/crm/access";
import { notify } from "@/crm/email/notify";
import { getSite, saveSite } from "@/crm/site-repository";
import { decideTextEdit } from "@/crm/text-edits/decide";
import { submitTextEdit } from "@/crm/text-edits/text-edits";
import { loadTextEditsView } from "@/crm/text-edits/view";
import { ReviewFixture } from "../helpers/review-fixture";
import { withPg } from "../helpers/supabase";

// P11.6: the team decides a client's pending text change. Approving writes a
// new version through the normal save, with the team member as author;
// rejecting tells the client why. Every role, another company and another
// organisation.

const f = new ReviewFixture();
beforeAll(async () => {
  await f.setUp();
  await withPg((pg) =>
    pg.query(
      "update public.companies set client_text_edits = true where id = $1",
      [f.company],
    ),
  );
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

const HEADING = { sectionId: "sec_home_hero", path: "heading" };
const current = async () =>
  (await getSite(f.db, { organisationId: f.org, siteId: f.site })).current;
const headingNow = async () =>
  (
    (await current()).spec.pages[0]!.sections[0]!.content as {
      heading: string;
    }
  ).heading;
const row = async (id: string) =>
  (
    await withPg((pg) =>
      pg.query("select * from public.text_edits where id = $1", [id]),
    )
  ).rows[0];

let n = 0;
/** A client sends new words for a text; returns the pending change's id. */
async function send(over: Record<string, unknown> = {}): Promise<string> {
  n += 1;
  const out = await submitTextEdit(f.viewers.client, {
    companyId: f.company,
    siteId: f.site,
    ...HEADING,
    text: `Client words ${n}`,
    ...over,
  });
  if (!out.ok) throw new Error(`send refused: ${out.code}`);
  return out.id;
}

const approve = (who: keyof typeof f.viewers, editId: string) =>
  decideTextEdit(f.viewers[who], {
    companyId: f.company,
    editId,
    decision: "approve",
  });
const reject = (who: keyof typeof f.viewers, editId: string, note?: string) =>
  decideTextEdit(f.viewers[who], {
    companyId: f.company,
    editId,
    decision: "reject",
    ...(note === undefined ? {} : { note }),
  });

describe("approving", () => {
  it("writes the words as a new version by the administrator, and marks the change approved", async () => {
    const id = await send({ text: "Approved by the admin" });
    const before = await current();
    const out = await approve("admin", id);
    expect(out).toEqual({
      ok: true,
      id,
      status: "approved",
      version: before.version + 1,
    });
    const after = await current();
    expect(after.version).toBe(before.version + 1);
    expect(await headingNow()).toBe("Approved by the admin");
    // Nothing else moved.
    const was = structuredClone(before.spec);
    (was.pages[0]!.sections[0]!.content as { heading: string }).heading =
      "Approved by the admin";
    expect(JSON.stringify(after.spec.pages)).toBe(JSON.stringify(was.pages));
    const saved = await withPg((pg) =>
      pg.query(
        "select author_id, change_summary from public.site_versions where site_id = $1 and version = $2",
        [f.site, after.version],
      ),
    );
    expect(saved.rows[0].author_id).toBe(f.ids.admin);
    expect(saved.rows[0].change_summary).toContain("Home");
    const edit = await row(id);
    expect(edit).toMatchObject({
      status: "approved",
      decided_by: f.ids.admin,
      decision_note: null,
    });
    expect(edit.decided_at).not.toBeNull();
  });

  it("is allowed to a team member on the company, who is the author of the version", async () => {
    const id = await send({ path: "subheading", text: "Team approved this" });
    const out = await approve("team", id);
    expect(out.ok).toBe(true);
    const saved = await withPg((pg) =>
      pg.query(
        "select author_id from public.site_versions where site_id = $1 order by version desc limit 1",
        [f.site],
      ),
    );
    expect(saved.rows[0].author_id).toBe(f.ids.team);
    expect((await row(id)).decided_by).toBe(f.ids.team);
  });

  it("keeps the team's own changes made since the client read the words", async () => {
    const id = await send({ text: "Client heading, read early" });
    const live = await current();
    const spec = structuredClone(live.spec);
    (
      spec.pages[0]!.sections[0]!.content as Record<string, unknown>
    ).subheading = "Changed by the team meanwhile";
    await saveSite(f.db, {
      organisationId: f.org,
      siteId: f.site,
      baseVersion: live.version,
      spec,
      authorId: f.ids.admin,
      changeSummary: "Team edit",
    });
    expect((await approve("admin", id)).ok).toBe(true);
    const now = (await current()).spec.pages[0]!.sections[0]!.content as {
      heading: string;
      subheading: string;
    };
    expect(now.heading).toBe("Client heading, read early");
    expect(now.subheading).toBe("Changed by the team meanwhile");
  });

  it("is refused to a client, and to people who cannot see the company, and nothing is written", async () => {
    const id = await send();
    const version = (await current()).version;
    expect(await approve("client", id)).toEqual({
      ok: false,
      code: "not_allowed",
    });
    for (const who of ["clientOff", "teamOff", "outsider"] as const) {
      expect(await approve(who, id), who).toEqual({
        ok: false,
        code: "not_found",
      });
    }
    expect((await current()).version).toBe(version);
    expect((await row(id)).status).toBe("pending");
  });

  it("is refused to a team member who may not change that section, and nothing is written", async () => {
    const id = await send();
    const version = (await current()).version;
    const other = (await current()).spec.pages
      .flatMap((p) => p.sections)
      .find((s) => s.id !== HEADING.sectionId)!.id;
    await setSectionGrants(f.db, {
      organisationId: f.org,
      companyId: f.company,
      siteId: f.site,
      userId: f.ids.team,
      sectionIds: [other],
    });
    try {
      expect(await approve("team", id)).toEqual({
        ok: false,
        code: "not_allowed",
      });
      expect((await current()).version).toBe(version);
      expect((await row(id)).status).toBe("pending");
      // The administrator is not limited.
      expect((await approve("admin", id)).ok).toBe(true);
    } finally {
      await withPg((pg) =>
        pg.query("delete from public.section_grants where site_id = $1", [
          f.site,
        ]),
      );
    }
  });

  it("is 'not found' for a change of another company, even for an administrator of this one", async () => {
    const id = await send();
    expect(
      await decideTextEdit(f.viewers.admin, {
        companyId: f.companyOff,
        editId: id,
        decision: "approve",
      }),
    ).toEqual({ ok: false, code: "not_found" });
    expect((await row(id)).status).toBe("pending");
  });

  it("is final: a decided or replaced change cannot be decided again", async () => {
    const first = await send({ text: "First words" });
    const second = await send({ text: "Second words" });
    // The first was replaced by the second.
    expect(await approve("admin", first)).toEqual({
      ok: false,
      code: "not_pending",
    });
    expect((await approve("admin", second)).ok).toBe(true);
    expect(await approve("admin", second)).toEqual({
      ok: false,
      code: "not_pending",
    });
    expect(await reject("admin", second, "Too late")).toEqual({
      ok: false,
      code: "not_pending",
    });
    expect((await row(second)).status).toBe("approved");
  });

  it("refuses a request with extra fields, a bad id, and a note on an approval", async () => {
    const id = await send();
    for (const bad of [
      {
        companyId: f.company,
        editId: id,
        decision: "approve",
        authorId: f.ids.admin,
      },
      { companyId: f.company, editId: "nope", decision: "approve" },
      { companyId: f.company, editId: id, decision: "maybe" },
      { companyId: f.company, editId: id, decision: "approve", note: "hi" },
      {
        companyId: f.company,
        editId: id,
        decision: "approve",
        text: "I decide the words",
      },
    ]) {
      expect(await decideTextEdit(f.viewers.admin, bad)).toEqual({
        ok: false,
        code: "invalid",
      });
    }
    expect((await row(id)).status).toBe("pending");
  });
});

describe("a change whose words are old", () => {
  it("shows what the client read and what the site says now, and still approves on the live site", async () => {
    const id = await send({ text: "My version of the words" });
    const live = await current();
    const spec = structuredClone(live.spec);
    (spec.pages[0]!.sections[0]!.content as { heading: string }).heading =
      "The team rewrote this";
    await saveSite(f.db, {
      organisationId: f.org,
      siteId: f.site,
      baseVersion: live.version,
      spec,
      authorId: f.ids.admin,
      changeSummary: "Team rewrote the heading",
    });
    const view = await loadTextEditsView(f.viewers.team, {
      companyId: f.company,
    });
    if (!view.ok) throw new Error("view refused");
    expect(view.canDecide).toBe(true);
    const edit = view.edits.find((e) => e.id === id)!;
    expect(edit.baseVersion).toBeLessThan(live.version + 1);
    expect(edit.live).toBe("The team rewrote this");
    expect(edit.stale).toBe(true);
    expect(edit.after).toBe("My version of the words");
    // The team member looked at both and decides.
    expect((await approve("team", id)).ok).toBe(true);
    expect(await headingNow()).toBe("My version of the words");
  });

  it("is not stale when the live words are the ones the client read", async () => {
    const id = await send({ text: "Fresh words" });
    const view = await loadTextEditsView(f.viewers.admin, {
      companyId: f.company,
    });
    if (!view.ok) throw new Error("view refused");
    const edit = view.edits.find((e) => e.id === id)!;
    expect(edit.stale).toBe(false);
    expect(edit.live).toBe(edit.before);
  });
});

describe("a text that can no longer be changed", () => {
  it("cannot be approved, stays pending, and can be rejected", async () => {
    const id = await send({ text: "For a section that is then hidden" });
    const live = await current();
    const spec = structuredClone(live.spec);
    spec.pages[0]!.sections[0]!.visible = false;
    await saveSite(f.db, {
      organisationId: f.org,
      siteId: f.site,
      baseVersion: live.version,
      spec,
      authorId: f.ids.admin,
      changeSummary: "Hide the hero",
    });
    const version = (await current()).version;
    expect(await approve("admin", id)).toEqual({
      ok: false,
      code: "not_editable",
    });
    expect((await current()).version).toBe(version);
    expect((await row(id)).status).toBe("pending");
    const view = await loadTextEditsView(f.viewers.admin, {
      companyId: f.company,
    });
    if (!view.ok) throw new Error("view refused");
    expect(view.edits.find((e) => e.id === id)!.live).toBeNull();
    expect((await reject("admin", id, "That section is hidden now.")).ok).toBe(
      true,
    );
    // Put the hero back for the tests that follow.
    const hidden = await current();
    const shown = structuredClone(hidden.spec);
    shown.pages[0]!.sections[0]!.visible = true;
    await saveSite(f.db, {
      organisationId: f.org,
      siteId: f.site,
      baseVersion: hidden.version,
      spec: shown,
      authorId: f.ids.admin,
      changeSummary: "Show the hero",
    });
  });
});

describe("words the site already has", () => {
  it("marks the change approved and writes no new version", async () => {
    const id = await send({ text: "Words that arrive another way" });
    const live = await current();
    const spec = structuredClone(live.spec);
    (spec.pages[0]!.sections[0]!.content as { heading: string }).heading =
      "Words that arrive another way";
    await saveSite(f.db, {
      organisationId: f.org,
      siteId: f.site,
      baseVersion: live.version,
      spec,
      authorId: f.ids.admin,
      changeSummary: "Same words typed by the team",
    });
    const version = (await current()).version;
    expect(await approve("admin", id)).toEqual({
      ok: true,
      id,
      status: "approved",
      version: null,
    });
    expect((await current()).version).toBe(version);
    expect((await row(id)).status).toBe("approved");
  });
});

describe("rejecting", () => {
  it("needs a note for the client, stores it with who and when, and changes nothing on the site", async () => {
    const id = await send({ text: "Words nobody wants" });
    const version = (await current()).version;
    const heading = await headingNow();
    for (const note of [undefined, "", "   "]) {
      expect(await reject("admin", id, note)).toEqual({
        ok: false,
        code: "note_required",
      });
    }
    expect(await reject("admin", id, "x".repeat(2001))).toEqual({
      ok: false,
      code: "invalid",
    });
    expect((await row(id)).status).toBe("pending");
    expect(await reject("team", id, "  Please keep our tagline.  ")).toEqual({
      ok: true,
      id,
      status: "rejected",
      version: null,
    });
    expect(await row(id)).toMatchObject({
      status: "rejected",
      decided_by: f.ids.team,
      decision_note: "Please keep our tagline.",
    });
    expect((await current()).version).toBe(version);
    expect(await headingNow()).toBe(heading);
  });

  it("is refused to a client and to people outside the company", async () => {
    const id = await send();
    expect(await reject("client", id, "No")).toEqual({
      ok: false,
      code: "not_allowed",
    });
    for (const who of ["clientOff", "teamOff", "outsider"] as const) {
      expect(await reject(who, id, "No"), who).toEqual({
        ok: false,
        code: "not_found",
      });
    }
    expect((await row(id)).status).toBe("pending");
  });

  it("shows the client the note, and who is deciding: the client cannot", async () => {
    const id = await send({ text: "Another try" });
    await reject("admin", id, "Wrong tone for the brand.");
    const view = await loadTextEditsView(f.viewers.client, {
      companyId: f.company,
    });
    if (!view.ok) throw new Error("view refused");
    expect(view.canDecide).toBe(false);
    expect(view.edits.find((e) => e.id === id)).toMatchObject({
      status: "rejected",
      decisionNote: "Wrong tone for the brand.",
    });
  });
});

describe("telling the client", () => {
  const ENV = {
    EMAIL_PROVIDER: "local",
    SMTP_PORT: "9",
    APP_URL: "https://app.example.test",
  };
  const queued = async (id: string) =>
    (
      await withPg((pg) =>
        pg.query("select * from public.email_outbox where source_id = $1", [
          id,
        ]),
      )
    ).rows;

  it("queues one email to the client who sent the change, with the note, and none to the team", async () => {
    const id = await send({ text: "Not what we want" });
    await reject("team", id, "We keep the <b>old</b> wording.");
    const out = await notify(f.db, { type: "text_edit", id }, ENV);
    expect(out.status).toBe("queued");
    const rows = await queued(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "text_edit_rejected",
      recipient_user_id: f.ids.client,
      organisation_id: f.org,
      company_id: f.company,
    });
    expect(rows[0].subject).toContain("not approved");
    expect(rows[0].text_body).toContain("We keep the <b>old</b> wording.");
    expect(rows[0].html).toContain(
      "We keep the &lt;b&gt;old&lt;/b&gt; wording.",
    );
    // A repeat queues nothing more.
    await notify(f.db, { type: "text_edit", id }, ENV);
    expect(await queued(id)).toHaveLength(1);
  });

  it("tells nobody about a change that was approved or is still pending", async () => {
    const pending = await send({ text: "Still waiting" });
    expect(await notify(f.db, { type: "text_edit", id: pending }, ENV)).toEqual(
      {
        status: "skipped",
        reason: "not_found",
      },
    );
    const done = await send({ text: "Approved quietly" });
    await approve("admin", done);
    expect(await notify(f.db, { type: "text_edit", id: done }, ENV)).toEqual({
      status: "skipped",
      reason: "not_found",
    });
    expect(await queued(pending)).toEqual([]);
    expect(await queued(done)).toEqual([]);
  });

  it("queues nothing when email is off", async () => {
    const id = await send({ text: "Quiet rejection" });
    await reject("admin", id, "No thanks.");
    expect(await notify(f.db, { type: "text_edit", id }, {})).toMatchObject({
      status: "skipped",
      reason: "off",
    });
    expect(await queued(id)).toEqual([]);
  });
});
