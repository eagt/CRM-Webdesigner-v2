import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveSite, getSite } from "@/crm/site-repository";
import { loadTextEditsView, textEditsOpen } from "@/crm/text-edits/view";
import {
  listTextEdits,
  setClientTextEdits,
  submitTextEdit,
} from "@/crm/text-edits/text-edits";
import { withPg } from "../helpers/supabase";
import { ReviewFixture } from "../helpers/review-fixture";

// P11.5: a client edits words, and the edit waits as a pending change. Opt-in
// per company; the rules at the database as well as in the functions.

const f = new ReviewFixture();
beforeAll(() => f.setUp());
afterAll(() => f.tearDown());

const HEADING = { sectionId: "sec_home_hero", path: "heading" };
const request = (over: Record<string, unknown> = {}) => ({
  companyId: f.company,
  siteId: f.site,
  ...HEADING,
  text: "A fresh heading",
  ...over,
});
const rows = async (company = f.company) =>
  (
    await withPg((pg) =>
      pg.query(
        "select * from public.text_edits where company_id = $1 order by created_at",
        [company],
      ),
    )
  ).rows;
const setFlag = (company: string, on: boolean) =>
  withPg((pg) =>
    pg.query(
      "update public.companies set client_text_edits = $2 where id = $1",
      [company, on],
    ),
  );

describe("the opt-in", () => {
  it("is off for a new company", async () => {
    const row = await withPg((pg) =>
      pg.query("select client_text_edits from public.companies where id = $1", [
        f.company,
      ]),
    );
    expect(row.rows[0].client_text_edits).toBe(false);
  });

  it("is switched by the administrator of the organisation, and by nobody else", async () => {
    for (const who of ["team", "client", "teamOff", "clientOff"] as const) {
      expect(
        (
          await setClientTextEdits(f.viewers[who], {
            companyId: f.company,
            enabled: true,
          })
        ).ok,
        who,
      ).toBe(false);
    }
    expect(
      await setClientTextEdits(f.viewers.outsider, {
        companyId: f.company,
        enabled: true,
      }),
    ).toEqual({ ok: false, code: "not_found" });
    expect(await rows()).toEqual([]);
    const flag = () =>
      withPg((pg) =>
        pg.query(
          "select client_text_edits as on from public.companies where id = $1",
          [f.company],
        ),
      ).then((r) => r.rows[0].on as boolean);
    expect(await flag()).toBe(false);
    expect(
      await setClientTextEdits(f.viewers.admin, {
        companyId: f.company,
        enabled: true,
      }),
    ).toEqual({ ok: true });
    expect(await flag()).toBe(true);
    expect(
      await setClientTextEdits(f.viewers.admin, {
        companyId: f.company,
        enabled: false,
      }),
    ).toEqual({ ok: true });
    expect(await flag()).toBe(false);
  });

  it("refuses a request with extra fields or a company that is not a uuid", async () => {
    for (const bad of [
      { companyId: f.company, enabled: true, organisationId: f.org },
      { companyId: "nope", enabled: true },
      { companyId: f.company, enabled: "yes" },
    ]) {
      expect((await setClientTextEdits(f.viewers.admin, bad)).ok).toBe(false);
    }
  });
});

describe("submitTextEdit", () => {
  it("is refused while the company has not opted in, and writes nothing", async () => {
    await setFlag(f.company, false);
    expect(await submitTextEdit(f.viewers.client, request())).toEqual({
      ok: false,
      code: "not_enabled",
    });
    expect(await rows()).toEqual([]);
  });

  describe("with the company opted in", () => {
    beforeAll(() => setFlag(f.company, true));

    it("stores the client's words as a pending change, with the words they replace read on the server", async () => {
      const out = await submitTextEdit(f.viewers.client, request());
      if (!out.ok) throw new Error(`refused: ${out.code}`);
      const [row] = await rows();
      expect(row).toMatchObject({
        id: out.id,
        organisation_id: f.org,
        company_id: f.company,
        site_id: f.site,
        base_version: f.latestVersion,
        section_id: "sec_home_hero",
        path: "heading",
        before_text: "Design that gets remembered",
        after_text: "A fresh heading",
        author_id: f.ids.client,
        status: "pending",
        decided_by: null,
        decided_at: null,
      });
    });

    it("changes nothing on the site: no new version", async () => {
      const site = await getSite(f.db, {
        organisationId: f.org,
        siteId: f.site,
      });
      expect(site.current.version).toBe(f.latestVersion);
      const hero = site.current.spec.pages[0]!.sections[0]!;
      expect((hero.content as { heading: string }).heading).toBe(
        "Design that gets remembered",
      );
    });

    it("is for clients only: the administrator and the team edit the site directly", async () => {
      for (const who of ["admin", "team"] as const) {
        expect(
          await submitTextEdit(f.viewers[who], request({ text: "Nope" })),
        ).toEqual({ ok: false, code: "not_allowed" });
      }
    });

    it("is 'not found' for a client of another company, another organisation, and a site of another company", async () => {
      expect(await submitTextEdit(f.viewers.clientOff, request())).toEqual({
        ok: false,
        code: "not_found",
      });
      expect(await submitTextEdit(f.viewers.outsider, request())).toEqual({
        ok: false,
        code: "not_found",
      });
      expect(
        await submitTextEdit(f.viewers.client, request({ siteId: f.siteOff })),
      ).toEqual({ ok: false, code: "not_found" });
      expect(
        await submitTextEdit(
          f.viewers.client,
          request({ siteId: f.siteOther }),
        ),
      ).toEqual({ ok: false, code: "not_found" });
    });

    it("refuses what is not a text, an empty text, the same words and a request with extra fields", async () => {
      const before = (await rows()).length;
      const refused = async (
        over: Record<string, unknown>,
        code: string,
      ): Promise<void> => {
        expect(await submitTextEdit(f.viewers.client, request(over))).toEqual({
          ok: false,
          code,
        });
      };
      await refused(
        { sectionId: "sec_contact_form", path: "email" },
        "not_editable",
      );
      await refused({ path: "visual" }, "not_editable");
      await refused({ sectionId: "gone" }, "not_editable");
      await refused({ text: "  " }, "empty");
      await refused({ text: "Design that gets remembered" }, "unchanged");
      await refused({ text: "a\nb" }, "invalid_text");
      await refused({ before: "I decide the old text" }, "invalid");
      await refused({ authorId: f.ids.admin }, "invalid");
      await refused({ siteId: "nope" }, "invalid");
      expect((await rows()).length).toBe(before);
    });

    it("replaces the client's earlier pending change to the same text", async () => {
      const first = await submitTextEdit(
        f.viewers.client,
        request({ text: "First try" }),
      );
      const second = await submitTextEdit(
        f.viewers.client,
        request({ text: "Second try" }),
      );
      if (!first.ok || !second.ok) throw new Error("refused");
      const pending = (await rows()).filter(
        (r) => r.path === "heading" && r.status === "pending",
      );
      expect(pending.map((r) => r.after_text)).toEqual(["Second try"]);
      const first_row = (await rows()).find((r) => r.id === first.id);
      expect(first_row.status).toBe("superseded");
      expect(first_row.decided_by).toBeNull();
    });

    it("keeps pending changes to other texts side by side", async () => {
      await submitTextEdit(
        f.viewers.client,
        request({ path: "subheading", text: "A new subheading" }),
      );
      const pending = (await rows()).filter((r) => r.status === "pending");
      expect(pending.map((r) => r.path).sort()).toEqual([
        "heading",
        "subheading",
      ]);
    });

    it("reads the newest version of the site, and records which one", async () => {
      const current = await getSite(f.db, {
        organisationId: f.org,
        siteId: f.site,
      });
      const spec = structuredClone(current.current.spec);
      (spec.pages[0]!.sections[0]!.content as { heading: string }).heading =
        "Heading by the team";
      const saved = await saveSite(f.db, {
        organisationId: f.org,
        siteId: f.site,
        baseVersion: current.current.version,
        spec,
        authorId: f.ids.admin,
        changeSummary: "Team edit",
      });
      const out = await submitTextEdit(
        f.viewers.client,
        request({ text: "On top of the team's words" }),
      );
      if (!out.ok) throw new Error(`refused: ${out.code}`);
      const row = (await rows()).find((r) => r.id === out.id);
      expect(row.base_version).toBe(saved.version);
      expect(row.before_text).toBe("Heading by the team");
      f.latestVersion = saved.version;
    });

    it("is refused again once the company opts out, and the earlier changes stay", async () => {
      const before = (await rows()).length;
      await setFlag(f.company, false);
      expect(await submitTextEdit(f.viewers.client, request())).toEqual({
        ok: false,
        code: "not_enabled",
      });
      expect((await rows()).length).toBe(before);
      await setFlag(f.company, true);
    });
  });
});

describe("listTextEdits", () => {
  it("is read by the administrator, the team and the client of the company, newest first", async () => {
    for (const who of ["admin", "team", "client"] as const) {
      const out = await listTextEdits(f.viewers[who], {
        companyId: f.company,
      });
      if (!out.ok) throw new Error(`refused: ${out.code}`);
      expect(out.edits.length).toBeGreaterThan(0);
      const times = out.edits.map((e) => e.createdAt);
      expect([...times].sort().reverse()).toEqual(times);
      expect(out.edits[0]).toMatchObject({
        companyId: f.company,
        siteId: f.site,
        status: expect.any(String),
        before: expect.any(String),
        after: expect.any(String),
      });
    }
  });

  it("can be narrowed to the pending ones", async () => {
    const out = await listTextEdits(f.viewers.admin, {
      companyId: f.company,
      status: "pending",
    });
    if (!out.ok) throw new Error("refused");
    expect(out.edits.length).toBeGreaterThan(0);
    expect(out.edits.every((e) => e.status === "pending")).toBe(true);
  });

  it("is 'not found' for people who are not on the company or not in the organisation", async () => {
    for (const who of ["teamOff", "clientOff", "outsider"] as const) {
      expect(
        await listTextEdits(f.viewers[who], { companyId: f.company }),
      ).toEqual({ ok: false, code: "not_found" });
    }
  });
});

describe("loadTextEditsView", () => {
  it("gives a client the texts they may change, with the words that wait", async () => {
    await setFlag(f.company, true);
    const out = await loadTextEditsView(f.viewers.client, {
      companyId: f.company,
    });
    if (!out.ok) throw new Error(`refused: ${out.code}`);
    expect(out.enabled).toBe(true);
    expect(out.site?.id).toBe(f.site);
    const heading = out.texts.find(
      (t) => t.sectionId === "sec_home_hero" && t.path === "heading",
    );
    expect(heading).toMatchObject({
      text: "Heading by the team",
      pending: "On top of the team's words",
    });
    expect(
      out.texts.find((t) => t.path === "primaryButton.label")?.pending,
    ).toBeNull();
    // Words only: nothing that is a link or a file.
    expect(out.texts.some((t) => t.path === "visual")).toBe(false);
  });

  it("describes each change by page and text, newest first", async () => {
    const out = await loadTextEditsView(f.viewers.client, {
      companyId: f.company,
    });
    if (!out.ok) throw new Error("refused");
    expect(out.edits.length).toBeGreaterThan(0);
    expect(out.edits.some((e) => e.where === "Home › Heading")).toBe(true);
  });

  it("gives the administrator and the team the changes but no boxes to type in", async () => {
    for (const who of ["admin", "team"] as const) {
      const out = await loadTextEditsView(f.viewers[who], {
        companyId: f.company,
      });
      if (!out.ok) throw new Error("refused");
      expect(out.texts, who).toEqual([]);
      expect(out.edits.length, who).toBeGreaterThan(0);
    }
  });

  it("gives a client of a company that has not opted in no boxes and says it is off", async () => {
    await setFlag(f.company, false);
    const out = await loadTextEditsView(f.viewers.client, {
      companyId: f.company,
    });
    if (!out.ok) throw new Error("refused");
    expect(out.enabled).toBe(false);
    expect(out.texts).toEqual([]);
    await setFlag(f.company, true);
  });

  it("is 'not found' for people who may not see the company", async () => {
    for (const who of ["teamOff", "clientOff", "outsider"] as const) {
      expect(
        await loadTextEditsView(f.viewers[who], { companyId: f.company }),
      ).toEqual({ ok: false, code: "not_found" });
    }
    expect(
      await loadTextEditsView(f.viewers.client, { companyId: "nope" }),
    ).toEqual({ ok: false, code: "not_found" });
  });
});

describe("textEditsOpen (the link in the company header)", () => {
  it("is true for the team and the administrator whatever the switch says", async () => {
    await setFlag(f.company, false);
    for (const who of ["admin", "team"] as const) {
      expect(await textEditsOpen(f.viewers[who], f.company), who).toBe(true);
    }
    await setFlag(f.company, true);
  });

  it("is true for a client only when the company has opted in", async () => {
    await setFlag(f.company, false);
    expect(await textEditsOpen(f.viewers.client, f.company)).toBe(false);
    await setFlag(f.company, true);
    expect(await textEditsOpen(f.viewers.client, f.company)).toBe(true);
  });

  it("is false for a person who may not see the company", async () => {
    expect(await textEditsOpen(f.viewers.clientOff, f.company)).toBe(false);
    expect(await textEditsOpen(f.viewers.outsider, f.company)).toBe(false);
  });
});

describe("the database", () => {
  const insert = (over: Record<string, unknown> = {}) => {
    const v = {
      organisation_id: f.org,
      company_id: f.company,
      site_id: f.site,
      base_version: 1,
      section_id: "sec_home_hero",
      path: "heading",
      before_text: "a",
      after_text: "b",
      author_id: f.ids.client,
      ...over,
    };
    return withPg((pg) =>
      pg.query(
        `insert into public.text_edits
           (organisation_id, company_id, site_id, base_version, section_id, path, before_text, after_text, author_id)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
        [
          v.organisation_id,
          v.company_id,
          v.site_id,
          v.base_version,
          v.section_id,
          v.path,
          v.before_text,
          v.after_text,
          v.author_id,
        ],
      ),
    );
  };

  it("refuses a pending change for a company that has not opted in, whoever writes", async () => {
    await setFlag(f.company, false);
    await expect(insert()).rejects.toThrow(/opted in|client_text_edits/i);
    await setFlag(f.company, true);
    await expect(insert()).resolves.toBeDefined();
  });

  it("refuses a bad path, text that is empty or too long, an unknown version and an author outside the organisation", async () => {
    await expect(insert({ path: "a b" })).rejects.toThrow();
    await expect(insert({ path: "" })).rejects.toThrow();
    await expect(insert({ after_text: "" })).rejects.toThrow();
    await expect(insert({ after_text: "x".repeat(4001) })).rejects.toThrow();
    await expect(insert({ base_version: 99 })).rejects.toThrow();
    await expect(insert({ author_id: f.ids.outsider })).rejects.toThrow();
    await expect(insert({ site_id: f.siteOff })).rejects.toThrow();
  });

  it("lets a person with a session read the changes of their company and nobody else's", async () => {
    const read = async (
      who: "admin" | "team" | "client" | "clientOff" | "teamOff" | "outsider",
    ) =>
      (
        await f.sessions[who]
          .from("text_edits")
          .select("id")
          .eq("company_id", f.company)
      ).data ?? [];
    for (const who of ["admin", "team", "client"] as const) {
      expect((await read(who)).length, who).toBeGreaterThan(0);
    }
    for (const who of ["clientOff", "teamOff", "outsider"] as const) {
      expect(await read(who), who).toEqual([]);
    }
  });

  it("gives no signed-in person a way to write: not insert, update or delete, a client included", async () => {
    const [row] = await rows();
    for (const who of ["admin", "team", "client"] as const) {
      const session = f.sessions[who];
      const inserted = await session.from("text_edits").insert({
        organisation_id: f.org,
        company_id: f.company,
        site_id: f.site,
        base_version: 1,
        section_id: "sec_home_hero",
        path: "heading",
        before_text: "a",
        after_text: "b",
        author_id: f.ids[who],
      });
      expect(inserted.error, `${who} insert`).not.toBeNull();
      const updated = await session
        .from("text_edits")
        .update({ status: "approved" })
        .eq("id", row.id)
        .select();
      expect(updated.data ?? [], `${who} update`).toEqual([]);
      const deleted = await session
        .from("text_edits")
        .delete()
        .eq("id", row.id)
        .select();
      expect(deleted.data ?? [], `${who} delete`).toEqual([]);
    }
  });

  it("lets a pending change be decided once, and nothing else about it change", async () => {
    const [{ id }] = (await insert()).rows;
    const run = (sql: string, params: unknown[] = []) =>
      withPg((pg) => pg.query(sql, [id, ...params]));
    await expect(
      run("update public.text_edits set after_text = 'other' where id = $1"),
    ).rejects.toThrow();
    await expect(
      run("update public.text_edits set author_id = $2 where id = $1", [
        f.ids.admin,
      ]),
    ).rejects.toThrow();
    // A decision names who and when, and both or neither.
    await expect(
      run("update public.text_edits set status = 'approved' where id = $1"),
    ).rejects.toThrow();
    await run(
      "update public.text_edits set status = 'rejected', decided_by = $2, decided_at = now(), decision_note = 'Please keep our wording' where id = $1",
      [f.ids.admin],
    );
    // Decided is final.
    await expect(
      run(
        "update public.text_edits set status = 'pending', decided_by = null, decided_at = null, decision_note = null where id = $1",
      ),
    ).rejects.toThrow();
    await expect(
      run("update public.text_edits set status = 'approved' where id = $1"),
    ).rejects.toThrow();
  });

  it("can never be deleted or truncated", async () => {
    const [{ id }] = (await insert()).rows;
    await expect(
      withPg((pg) =>
        pg.query("delete from public.text_edits where id = $1", [id]),
      ),
    ).rejects.toThrow();
    await expect(
      withPg((pg) => pg.query("truncate public.text_edits")),
    ).rejects.toThrow();
  });
});
