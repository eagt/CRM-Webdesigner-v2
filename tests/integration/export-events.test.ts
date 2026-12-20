import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  closeExportAccess,
  declineExport,
  exportStatus,
  fulfilExport,
  openExportAccess,
  recordExport,
  requestExport,
} from "@/crm/export/export-access";
import { anonClient, withPg } from "../helpers/supabase";
import { ReviewFixture } from "../helpers/review-fixture";

// P9.8: who may export and the audit log. The functions for every role, the
// trigger that holds the rules for every writer, and the policies with real
// sign-ins. One company walked through in order.

const f = new ReviewFixture();
beforeAll(() => f.setUp());
afterAll(() => f.tearDown());

const base = () => ({ companyId: f.company });
const audit = () => ({
  ...base(),
  siteId: f.site,
  version: 1,
  totalBytes: 1234,
  fileCount: 12,
  large: false,
});
const count = async (kind?: string) =>
  (
    await withPg((pg) =>
      pg.query(
        "select count(*)::int as n from public.export_events where company_id = $1 and ($2::text is null or kind = $2)",
        [f.company, kind ?? null],
      ),
    )
  ).rows[0].n as number;
const status = async (who: keyof typeof f.viewers = "admin") => {
  const out = await exportStatus(f.viewers[who], base());
  if (!out.ok) throw new Error(`status failed: ${out.code}`);
  return out.status;
};

describe("the walk through the rules", () => {
  it("starts closed, with no request; only an administrator may export", async () => {
    const admin = await status("admin");
    expect(admin).toMatchObject({
      access: "closed",
      request: "none",
      mayExport: true,
    });
    expect(await status("client")).toMatchObject({
      access: "closed",
      mayExport: false,
      mayRequest: true,
    });
    expect(await status("team")).toMatchObject({
      mayExport: false,
      mayRequest: false,
    });
  });

  it("a team member cannot export, ask, open or decide", async () => {
    expect(await recordExport(f.viewers.team, audit())).toEqual({
      ok: false,
      code: "not_allowed",
    });
    expect(await requestExport(f.viewers.team, base())).toEqual({
      ok: false,
      code: "not_allowed",
    });
    expect(await openExportAccess(f.viewers.team, base())).toEqual({
      ok: false,
      code: "not_allowed",
    });
    expect(await count()).toBe(0);
  });

  it("people outside the company learn nothing", async () => {
    for (const who of ["teamOff", "clientOff", "outsider"] as const) {
      expect(await requestExport(f.viewers[who], base()), who).toEqual({
        ok: false,
        code: "not_found",
      });
      expect(await recordExport(f.viewers[who], audit()), who).toEqual({
        ok: false,
        code: "not_found",
      });
      expect((await exportStatus(f.viewers[who], base())).ok, who).toBe(false);
    }
    expect(await count()).toBe(0);
  });

  it("a client cannot export while access is closed, and cannot open it", async () => {
    expect(await recordExport(f.viewers.client, audit())).toEqual({
      ok: false,
      code: "not_allowed",
    });
    expect(await openExportAccess(f.viewers.client, base())).toEqual({
      ok: false,
      code: "not_allowed",
    });
    expect(await count()).toBe(0);
  });

  it("an administrator exports at any time and it is logged", async () => {
    const out = await recordExport(f.viewers.admin, audit());
    expect(out.ok).toBe(true);
    const { rows } = await withPg((pg) =>
      pg.query(
        "select kind, actor_id, site_id, version, total_bytes, file_count, large from public.export_events where company_id = $1",
        [f.company],
      ),
    );
    expect(rows).toEqual([
      {
        kind: "exported",
        actor_id: f.ids.admin,
        site_id: f.site,
        version: 1,
        total_bytes: "1234",
        file_count: 12,
        large: false,
      },
    ]);
  });

  it("an export names a real version of a site of the company", async () => {
    expect(
      await recordExport(f.viewers.admin, { ...audit(), version: 9 }),
    ).toEqual({ ok: false, code: "not_found" });
    expect(
      await recordExport(f.viewers.admin, { ...audit(), siteId: f.siteOff }),
    ).toEqual({ ok: false, code: "not_found" });
    expect(
      await recordExport(f.viewers.admin, { ...audit(), siteId: f.siteOther }),
    ).toEqual({ ok: false, code: "not_found" });
    expect(
      await recordExport(f.viewers.admin, { ...audit(), totalBytes: -1 }),
    ).toEqual({ ok: false, code: "invalid" });
    expect(await count("exported")).toBe(1);
  });

  it("the client asks once; asking twice is refused; the team cannot answer", async () => {
    expect(
      (
        await requestExport(f.viewers.client, {
          ...base(),
          note: "We are leaving",
        })
      ).ok,
    ).toBe(true);
    expect(await requestExport(f.viewers.client, base())).toEqual({
      ok: false,
      code: "wrong_state",
    });
    expect(
      await declineExport(f.viewers.team, { ...base(), note: "no" }),
    ).toEqual({ ok: false, code: "not_allowed" });
    expect(
      await declineExport(f.viewers.client, { ...base(), note: "no" }),
    ).toEqual({ ok: false, code: "not_allowed" });
    expect((await status("client")).request).toBe("open");
    expect((await status("admin")).request).toBe("open");
  });

  it("a decline needs a note; a fulfilled request closes it", async () => {
    expect(await declineExport(f.viewers.admin, base())).toEqual({
      ok: false,
      code: "invalid",
    });
    expect(
      (
        await declineExport(f.viewers.admin, {
          ...base(),
          note: "Plan is still active",
        })
      ).ok,
    ).toBe(true);
    expect((await status("client")).request).toBe("none");
    expect(await fulfilExport(f.viewers.admin, base())).toEqual({
      ok: false,
      code: "wrong_state",
    });
    expect((await requestExport(f.viewers.client, base())).ok).toBe(true);
    expect((await fulfilExport(f.viewers.admin, base())).ok).toBe(true);
    expect((await status("client")).request).toBe("none");
  });

  it("an administrator opens access: the client may export by themselves and cannot ask", async () => {
    expect((await openExportAccess(f.viewers.admin, base())).ok).toBe(true);
    expect(await openExportAccess(f.viewers.admin, base())).toEqual({
      ok: false,
      code: "wrong_state",
    });
    expect(await status("client")).toMatchObject({
      access: "open",
      mayExport: true,
      mayRequest: false,
    });
    expect(await requestExport(f.viewers.client, base())).toEqual({
      ok: false,
      code: "wrong_state",
    });
    expect((await recordExport(f.viewers.client, audit())).ok).toBe(true);
    // Other clients and team members of other companies stay out.
    expect(await recordExport(f.viewers.clientOff, audit())).toEqual({
      ok: false,
      code: "not_found",
    });
    expect(await recordExport(f.viewers.team, audit())).toEqual({
      ok: false,
      code: "not_allowed",
    });
  });

  it("closing access takes the right away again", async () => {
    expect(await closeExportAccess(f.viewers.client, base())).toEqual({
      ok: false,
      code: "not_allowed",
    });
    expect((await closeExportAccess(f.viewers.admin, base())).ok).toBe(true);
    expect(await closeExportAccess(f.viewers.admin, base())).toEqual({
      ok: false,
      code: "wrong_state",
    });
    expect(await recordExport(f.viewers.client, audit())).toEqual({
      ok: false,
      code: "not_allowed",
    });
  });

  it("the log: the administrator reads every row, the client the steps and their own exports", async () => {
    const log = await exportStatus(f.viewers.admin, base());
    if (!log.ok) throw new Error("log failed");
    expect(log.status.log.map((r) => r.kind)).toEqual([
      "access_closed",
      "exported", // the client's
      "access_opened",
      "fulfilled",
      "requested",
      "declined",
      "requested",
      "exported", // the administrator's
    ]);
    const mine = await exportStatus(f.viewers.client, base());
    if (!mine.ok) throw new Error("log failed");
    expect(mine.status.log.filter((r) => r.kind === "exported")).toHaveLength(
      1,
    );
    const team = await exportStatus(f.viewers.team, base());
    if (!team.ok) throw new Error("status failed");
    expect(team.status.log).toEqual([]);
  });
});

describe("the database holds the rules for every writer", () => {
  const raw = (
    actor: string,
    kind: string,
    extra: Record<string, unknown> = {},
  ) => ({
    organisation_id: f.org,
    company_id: f.company,
    actor_id: actor,
    kind,
    ...extra,
  });

  it("the server key is bound by the trigger (a team member's export, a client's open)", async () => {
    expect(
      (
        await f.db.from("export_events").insert(
          raw(f.ids.team, "exported", {
            site_id: f.site,
            version: 1,
            total_bytes: 1,
            file_count: 1,
            large: false,
          }),
        )
      ).error?.message,
    ).toContain("export:role");
    expect(
      (
        await f.db
          .from("export_events")
          .insert(raw(f.ids.client, "access_opened"))
      ).error?.message,
    ).toContain("export:role");
  });

  it("the row shape: audit details only on an export, and an export needs them", async () => {
    expect(
      (
        await f.db
          .from("export_events")
          .insert(raw(f.ids.admin, "access_opened", { total_bytes: 5 }))
      ).error?.code,
    ).toBe("23514");
    expect(
      (await f.db.from("export_events").insert(raw(f.ids.admin, "exported")))
        .error?.code,
    ).toBe("23514");
  });

  it("a person in no membership of the organisation cannot be the actor", async () => {
    expect(
      (
        await f.db
          .from("export_events")
          .insert(raw(f.ids.outsider, "access_opened"))
      ).error?.code,
    ).toBe("23514"); // the trigger answers before the foreign key
  });
});

describe("the policies, with real sign-ins", () => {
  const row = (actor: string, kind: string, extra = {}) => ({
    organisation_id: f.org,
    company_id: f.company,
    actor_id: actor,
    kind,
    ...extra,
  });

  it("nobody signed in reads or writes", async () => {
    const anon = anonClient();
    expect((await anon.from("export_events").select("id")).data ?? []).toEqual(
      [],
    );
    expect(
      (
        await anon
          .from("export_events")
          .insert(row(f.ids.admin, "access_opened"))
      ).error?.code,
    ).toBe("42501");
  });

  it("reads: the administrator everything; the client the steps and their exports; the team and others nothing", async () => {
    const total = await count();
    const exportedTotal = await count("exported");
    const admin = await f.sessions.admin.from("export_events").select("id");
    expect(admin.data).toHaveLength(total);
    const client = await f.sessions.client.from("export_events").select("kind");
    expect(client.data).toHaveLength(total - exportedTotal + 1);
    for (const who of ["team", "teamOff", "clientOff", "outsider"] as const) {
      const { data } = await f.sessions[who].from("export_events").select("id");
      expect(data, who).toEqual([]);
    }
  });

  it("a session writes as itself, on a company it may see, and the trigger still applies", async () => {
    const forged = await f.sessions.client
      .from("export_events")
      .insert(row(f.ids.admin, "access_opened"));
    expect(forged.error?.code).toBe("42501");
    for (const who of ["teamOff", "clientOff", "outsider"] as const) {
      const out = await f.sessions[who]
        .from("export_events")
        .insert(row(f.ids[who], "requested"));
      // The trigger (role) or the policy refuses first; either way nothing is written.
      expect(["23514", "42501"], who).toContain(out.error?.code);
    }
    // A client may ask as themselves (access is closed, no request open).
    const ok = await f.sessions.client
      .from("export_events")
      .insert(row(f.ids.client, "requested"));
    expect(ok.error).toBeNull();
    // A team member on the company may see it but not write it.
    const team = await f.sessions.team
      .from("export_events")
      .insert(row(f.ids.team, "requested"));
    expect(team.error).not.toBeNull();
    // An administrator of another organisation cannot write into this one.
    const outsider = await f.sessions.outsider
      .from("export_events")
      .insert(row(f.ids.outsider, "access_opened"));
    expect(["23514", "42501"]).toContain(outsider.error?.code);
    expect(await count("access_opened")).toBe(1);
  });

  it("is append-only for every role, the server key and the owner", async () => {
    const { data } = await f.db.from("export_events").select("id").limit(1);
    const id = data![0].id;
    for (const who of ["admin", "team", "client"] as const) {
      expect(
        (
          await f.sessions[who]
            .from("export_events")
            .update({ note: "x" })
            .eq("id", id)
        ).error?.code,
        `update ${who}`,
      ).toBe("42501");
      expect(
        (await f.sessions[who].from("export_events").delete().eq("id", id))
          .error?.code,
        `delete ${who}`,
      ).toBe("42501");
    }
    expect(
      (await f.db.from("export_events").delete().eq("id", id)).error?.code,
    ).toBe("42501");
    await expect(
      withPg((pg) =>
        pg.query("delete from public.export_events where id = $1", [id]),
      ),
    ).rejects.toThrow(/append-only/);
    await expect(
      withPg((pg) => pg.query("truncate public.export_events")),
    ).rejects.toThrow(/append-only/);
  });
});
