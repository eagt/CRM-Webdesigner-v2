import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addNote, listNotes } from "@/crm/review/notes";
import { anonClient, withPg } from "../helpers/supabase";
import { ReviewFixture } from "../helpers/review-fixture";

// P6.3: company notes, for every role plus a person of another organisation,
// and the policies and triggers with real sign-ins.

const f = new ReviewFixture();
beforeAll(() => f.setUp());
afterAll(() => f.tearDown());

const count = async () =>
  (
    await withPg((pg) =>
      pg.query(
        "select count(*)::int as n from public.company_notes where company_id = $1",
        [f.company],
      ),
    )
  ).rows[0].n as number;

describe("addNote and listNotes", () => {
  it("any role on the company adds a note, and all of them read it newest first, with who wrote it", async () => {
    for (const who of ["admin", "team", "client"] as const) {
      const out = await addNote(f.viewers[who], {
        companyId: f.company,
        body: `  note from ${who} `,
      });
      expect(out.ok, who).toBe(true);
    }
    for (const who of ["admin", "team", "client"] as const) {
      const out = await listNotes(f.viewers[who], { companyId: f.company });
      if (!out.ok) throw new Error("list failed");
      expect(out.notes.map((n) => n.body)).toEqual([
        "note from client",
        "note from team",
        "note from admin",
      ]);
      expect(out.notes.map((n) => n.authorRole)).toEqual([
        "client",
        "team",
        "admin",
      ]);
    }
  });

  it("refuses empty, too long and extra fields without writing", async () => {
    const before = await count();
    for (const request of [
      { companyId: f.company, body: "  " },
      { companyId: f.company, body: "x".repeat(4001) },
      { companyId: f.company, body: "ok", author_id: f.ids.admin },
      { companyId: "nope", body: "ok" },
    ]) {
      expect((await addNote(f.viewers.client, request)).ok).toBe(false);
    }
    expect(await count()).toBe(before);
  });

  it("is 'not found' for a person not on the company, another organisation and another company, and writes nothing", async () => {
    const before = await count();
    for (const who of ["teamOff", "clientOff", "outsider"] as const) {
      expect(
        await addNote(f.viewers[who], { companyId: f.company, body: "x" }),
      ).toEqual({ ok: false, code: "not_found" });
      expect(await listNotes(f.viewers[who], { companyId: f.company })).toEqual(
        {
          ok: false,
          code: "not_found",
        },
      );
    }
    expect(
      await addNote(f.viewers.client, { companyId: f.companyOff, body: "x" }),
    ).toEqual({ ok: false, code: "not_found" });
    expect(await count()).toBe(before);
  });
});

describe("the policies and triggers, with real sign-ins", () => {
  const row = (author: string, extra: Record<string, unknown> = {}) => ({
    organisation_id: f.org,
    company_id: f.company,
    author_id: author,
    body: "from a session",
    ...extra,
  });

  it("anonymous: nothing", async () => {
    const anon = anonClient();
    expect((await anon.from("company_notes").select("id")).error?.code).toBe(
      "42501",
    );
    expect(
      (await anon.from("company_notes").insert(row(f.ids.client))).error?.code,
    ).toBe("42501");
  });

  it("reads: people on the company and the administrator; nobody else", async () => {
    const total = await count();
    for (const who of ["admin", "team", "client"] as const) {
      const { data } = await f.sessions[who].from("company_notes").select("id");
      expect(data?.length, who).toBe(total);
    }
    for (const who of ["teamOff", "clientOff", "outsider"] as const) {
      const { data, error } = await f.sessions[who]
        .from("company_notes")
        .select("id");
      expect(error).toBeNull();
      expect(data, who).toEqual([]);
    }
  });

  it("inserts as oneself on a company one may see; not as another, not elsewhere", async () => {
    for (const who of ["admin", "team", "client"] as const) {
      expect(
        (await f.sessions[who].from("company_notes").insert(row(f.ids[who])))
          .error,
        who,
      ).toBeNull();
    }
    for (const who of ["teamOff", "clientOff", "outsider"] as const) {
      expect(
        (await f.sessions[who].from("company_notes").insert(row(f.ids[who])))
          .error?.code,
        who,
      ).toBe("42501");
    }
    expect(
      (await f.sessions.client.from("company_notes").insert(row(f.ids.admin)))
        .error?.code,
    ).toBe("42501");
    // The administrator of another company of the same organisation is fine;
    // a client is refused on the company they are not on.
    expect(
      (
        await f.sessions.client
          .from("company_notes")
          .insert(row(f.ids.client, { company_id: f.companyOff }))
      ).error?.code,
    ).toBe("42501");
  });

  it("is append-only: no role, not the server, not the owner, can change or delete", async () => {
    const made = await f.sessions.client
      .from("company_notes")
      .insert(row(f.ids.client))
      .select("id")
      .single();
    const id = made.data!.id;
    for (const who of ["admin", "team", "client"] as const) {
      const upd = await f.sessions[who]
        .from("company_notes")
        .update({ body: "changed" })
        .eq("id", id);
      expect(upd.error?.code, `update ${who}`).toBe("42501");
      const del = await f.sessions[who]
        .from("company_notes")
        .delete()
        .eq("id", id);
      expect(del.error?.code, `delete ${who}`).toBe("42501");
    }
    expect(
      (await f.db.from("company_notes").update({ body: "x" }).eq("id", id))
        .error?.code,
    ).toBe("42501");
    expect(
      (await f.db.from("company_notes").delete().eq("id", id)).error?.code,
    ).toBe("42501");
    await expect(
      withPg((pg) =>
        pg.query("update public.company_notes set body = 'x' where id = $1", [
          id,
        ]),
      ),
    ).rejects.toThrow(/append-only/);
    await expect(
      withPg((pg) => pg.query("truncate public.company_notes")),
    ).rejects.toThrow(/append-only/);
    expect(
      (await f.db.from("company_notes").select("body").eq("id", id)).data?.[0]
        .body,
    ).toBe("from a session");
  });
});
