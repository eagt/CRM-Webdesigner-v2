import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addComment,
  listCommentThreads,
  replyToComment,
  setCommentResolved,
} from "@/crm/review/comments";
import { anonClient, withPg } from "../helpers/supabase";
import { ReviewFixture } from "../helpers/review-fixture";

// P6.2: comments pinned to a section. The functions of the app for every role
// plus a person of another organisation, and the policies and triggers with
// real sign-ins (PostgREST and the person's own JWT).

const f = new ReviewFixture();

beforeAll(() => f.setUp({ versions: 2 }));
afterAll(() => f.tearDown());

const base = () => ({
  companyId: f.company,
  siteId: f.site,
  version: 2,
  body: "Please make this bigger",
});

const countRows = async () =>
  (
    await withPg((pg) =>
      pg.query(
        "select count(*)::int as n from public.review_comments where company_id = $1",
        [f.company],
      ),
    )
  ).rows[0].n as number;

describe("addComment", () => {
  it("pins a comment to a section and a point; the page comes from the spec", async () => {
    const out = await addComment(f.viewers.client, {
      ...base(),
      sectionId: f.sectionId,
      point: { x: 0.25, y: 0.5 },
    });
    expect(out.ok).toBe(true);
    const list = await listCommentThreads(f.viewers.admin, {
      companyId: f.company,
      siteId: f.site,
    });
    if (!list.ok) throw new Error("list failed");
    const thread = list.threads.find((t) => t.sectionId === f.sectionId)!;
    expect(thread).toMatchObject({
      version: 2,
      pageSlug: f.pageSlug,
      point: { x: 0.25, y: 0.5 },
      authorRole: "client",
      authorId: f.ids.client,
      body: "Please make this bigger",
      resolvedAt: null,
      replies: [],
    });
  });

  it("allows a comment on the whole site, from every role that may see the company", async () => {
    for (const who of ["admin", "team", "client"] as const) {
      const out = await addComment(f.viewers[who], {
        ...base(),
        body: `  from ${who}  `,
      });
      expect(out.ok, who).toBe(true);
    }
    const list = await listCommentThreads(f.viewers.team, {
      companyId: f.company,
      siteId: f.site,
    });
    if (!list.ok) throw new Error("list failed");
    const bodies = list.threads.map((t) => t.body);
    expect(bodies).toContain("from admin"); // trimmed
    expect(list.threads.find((t) => t.body === "from admin")?.sectionId).toBe(
      null,
    );
  });

  it("refuses what is not a comment: empty, too long, a point with no section, extra fields, a section the version does not have, a bad version", async () => {
    const before = await countRows();
    const bad = [
      { ...base(), body: "   " },
      { ...base(), body: "x".repeat(4001) },
      { ...base(), point: { x: 0.1, y: 0.1 } },
      { ...base(), sectionId: f.sectionId, point: { x: 1.5, y: 0 } },
      { ...base(), sectionId: "no-such-section" },
      { ...base(), sectionId: "bad id!" },
      { ...base(), version: 0 },
      { ...base(), author_id: f.ids.admin },
      { ...base(), siteId: "nope" },
    ];
    for (const request of bad) {
      const out = await addComment(f.viewers.client, request);
      expect(out.ok, JSON.stringify(request)).toBe(false);
    }
    expect(
      await addComment(f.viewers.client, { ...base(), version: 99 }),
    ).toEqual({ ok: false, code: "not_found" });
    expect(
      await addComment(f.viewers.client, {
        ...base(),
        version: 99,
        sectionId: f.sectionId,
      }),
    ).toEqual({ ok: false, code: "not_found" });
    expect(await countRows()).toBe(before);
  });

  it("answers 'not found' and writes nothing for a person not on the company, another organisation, a company that is not the site's", async () => {
    const before = await countRows();
    const refused = [
      await addComment(f.viewers.teamOff, base()),
      await addComment(f.viewers.clientOff, base()),
      await addComment(f.viewers.outsider, base()),
      await addComment(f.viewers.admin, { ...base(), companyId: f.companyOff }),
      await addComment(f.viewers.admin, { ...base(), siteId: f.siteOff }),
      await addComment(f.viewers.admin, {
        ...base(),
        companyId: f.companyOther,
        siteId: f.siteOther,
      }),
    ];
    for (const out of refused) {
      expect(out).toEqual({ ok: false, code: "not_found" });
    }
    expect(await countRows()).toBe(before);
  });
});

describe("replies and resolving", () => {
  it("replies in the thread, one level deep", async () => {
    const root = await addComment(f.viewers.client, base());
    if (!root.ok) throw new Error("no root");
    const reply = await replyToComment(f.viewers.team, {
      companyId: f.company,
      parentId: root.id,
      body: "Done, take a look",
    });
    if (!reply.ok) throw new Error("no reply");
    const nested = await replyToComment(f.viewers.client, {
      companyId: f.company,
      parentId: reply.id,
      body: "reply to a reply",
    });
    expect(nested).toEqual({ ok: false, code: "invalid" });
    const list = await listCommentThreads(f.viewers.client, {
      companyId: f.company,
      siteId: f.site,
    });
    if (!list.ok) throw new Error("list failed");
    const thread = list.threads.find((t) => t.id === root.id)!;
    expect(thread.replies).toHaveLength(1);
    expect(thread.replies[0]).toMatchObject({
      authorRole: "team",
      body: "Done, take a look",
    });
    // Replies are not threads of their own.
    expect(list.threads.some((t) => t.id === reply.id)).toBe(false);
  });

  it("resolves and reopens a thread, as any role that may see the company", async () => {
    const root = await addComment(f.viewers.admin, base());
    if (!root.ok) throw new Error("no root");
    const request = { companyId: f.company, commentId: root.id };
    expect(
      await setCommentResolved(f.viewers.client, {
        ...request,
        resolved: true,
      }),
    ).toEqual({ ok: true });
    const read = async () => {
      const list = await listCommentThreads(f.viewers.admin, {
        companyId: f.company,
        siteId: f.site,
      });
      if (!list.ok) throw new Error("list failed");
      return list.threads.find((t) => t.id === root.id)!;
    };
    expect((await read()).resolvedByRole).toBe("client");
    expect((await read()).resolvedAt).not.toBeNull();
    expect(
      await setCommentResolved(f.viewers.team, { ...request, resolved: false }),
    ).toEqual({ ok: true });
    expect((await read()).resolvedAt).toBeNull();
  });

  it("refuses to resolve a reply, a comment of another company, and for a person who may not see it", async () => {
    const root = await addComment(f.viewers.client, base());
    if (!root.ok) throw new Error("no root");
    const reply = await replyToComment(f.viewers.client, {
      companyId: f.company,
      parentId: root.id,
      body: "r",
    });
    if (!reply.ok) throw new Error("no reply");
    const attempts = [
      setCommentResolved(f.viewers.admin, {
        companyId: f.company,
        commentId: reply.id,
        resolved: true,
      }),
      setCommentResolved(f.viewers.admin, {
        companyId: f.companyOff,
        commentId: root.id,
        resolved: true,
      }),
      setCommentResolved(f.viewers.teamOff, {
        companyId: f.company,
        commentId: root.id,
        resolved: true,
      }),
      setCommentResolved(f.viewers.outsider, {
        companyId: f.company,
        commentId: root.id,
        resolved: true,
      }),
    ];
    for (const out of await Promise.all(attempts)) {
      expect(out).toEqual({ ok: false, code: "not_found" });
    }
  });
});

describe("listCommentThreads", () => {
  it("is refused for a person who may not see the company", async () => {
    for (const who of ["teamOff", "clientOff", "outsider"] as const) {
      expect(
        await listCommentThreads(f.viewers[who], {
          companyId: f.company,
          siteId: f.site,
        }),
      ).toEqual({ ok: false, code: "not_found" });
    }
  });
});

describe("the policies and triggers, with real sign-ins", () => {
  const row = (author: string, extra: Record<string, unknown> = {}) => ({
    organisation_id: f.org,
    company_id: f.company,
    site_id: f.site,
    version: 1,
    author_id: author,
    body: "from a session",
    ...extra,
  });

  it("anonymous: nothing at all", async () => {
    const anon = anonClient();
    expect((await anon.from("review_comments").select("id")).error?.code).toBe(
      "42501",
    );
    expect(
      (await anon.from("review_comments").insert(row(f.ids.client))).error
        ?.code,
    ).toBe("42501");
  });

  it("reads: the people on the company and the administrator see its comments; the rest see none", async () => {
    const seen = async (who: keyof typeof f.sessions) => {
      const { data, error } = await f.sessions[who]
        .from("review_comments")
        .select("id");
      expect(error).toBeNull();
      return data?.length ?? 0;
    };
    const total = await countRows();
    expect(await seen("admin")).toBe(total);
    expect(await seen("team")).toBe(total);
    expect(await seen("client")).toBe(total);
    expect(await seen("teamOff")).toBe(0);
    expect(await seen("clientOff")).toBe(0);
    expect(await seen("outsider")).toBe(0);
  });

  it("inserts: admin, team and client write as themselves; nobody else, and nobody as another person", async () => {
    for (const who of ["admin", "team", "client"] as const) {
      const { error } = await f.sessions[who]
        .from("review_comments")
        .insert(row(f.ids[who]));
      expect(error, who).toBeNull();
    }
    for (const who of ["teamOff", "clientOff", "outsider"] as const) {
      const { error } = await f.sessions[who]
        .from("review_comments")
        .insert(row(f.ids[who]));
      expect(error?.code, who).toBe("42501");
    }
    // As someone else.
    const forged = await f.sessions.client
      .from("review_comments")
      .insert(row(f.ids.admin));
    expect(forged.error?.code).toBe("42501");
    // The author must be a member of the organisation: the outsider is not.
    const wrongOrg = await f.sessions.admin
      .from("review_comments")
      .insert(row(f.ids.outsider));
    expect(wrongOrg.error).not.toBeNull();
  });

  it("refuses a reply that answers a reply, a reply with a section, and a point outside the section", async () => {
    const root = await f.sessions.client
      .from("review_comments")
      .insert(row(f.ids.client))
      .select("id")
      .single();
    const reply = await f.sessions.client
      .from("review_comments")
      .insert(row(f.ids.client, { parent_id: root.data!.id }))
      .select("id")
      .single();
    expect(reply.error).toBeNull();
    const nested = await f.sessions.client
      .from("review_comments")
      .insert(row(f.ids.client, { parent_id: reply.data!.id }));
    expect(nested.error?.code).toBe("23514");
    const withSection = await f.sessions.client
      .from("review_comments")
      .insert(row(f.ids.client, { parent_id: root.data!.id, section_id: "a" }));
    expect(withSection.error?.code).toBe("23514");
    const badPoint = await f.sessions.client
      .from("review_comments")
      .insert(row(f.ids.client, { section_id: "a", point_x: 2, point_y: 0 }));
    expect(badPoint.error?.code).toBe("23514");
    const lonePoint = await f.sessions.client
      .from("review_comments")
      .insert(row(f.ids.client, { point_x: 0.5, point_y: 0.5 }));
    expect(lonePoint.error?.code).toBe("23514");
  });

  it("resolves: a person on the company, as themselves; not as another, not a reply, not from outside", async () => {
    const root = await f.sessions.admin
      .from("review_comments")
      .insert(row(f.ids.admin))
      .select("id")
      .single();
    const id = root.data!.id;
    const resolveAs = (who: keyof typeof f.sessions, by: string) =>
      f.sessions[who]
        .from("review_comments")
        .update({ resolved_at: new Date().toISOString(), resolved_by: by })
        .eq("id", id)
        .select("id");
    // Not as another person: the policy refuses the row outright.
    const forged = await resolveAs("client", f.ids.admin);
    expect(forged.error?.code).toBe("42501");
    // Not from outside: the row is invisible, so nothing is updated.
    expect((await resolveAs("clientOff", f.ids.clientOff)).data).toEqual([]);
    expect((await resolveAs("outsider", f.ids.outsider)).data).toEqual([]);
    // A client may.
    expect((await resolveAs("client", f.ids.client)).data).toHaveLength(1);
    const reopened = await f.sessions.team
      .from("review_comments")
      .update({ resolved_at: null, resolved_by: null })
      .eq("id", id)
      .select("id");
    expect(reopened.data).toHaveLength(1);
  });

  it("changes nothing but the resolve columns, for a person and for the server alike", async () => {
    const root = await f.sessions.client
      .from("review_comments")
      .insert(row(f.ids.client))
      .select("id")
      .single();
    const id = root.data!.id;
    // A session has no privilege on the other columns.
    for (const change of [
      { body: "rewritten" },
      { author_id: f.ids.admin },
      { section_id: "x" },
      { version: 2 },
    ]) {
      const { error } = await f.sessions.client
        .from("review_comments")
        .update(change)
        .eq("id", id);
      expect(error?.code, JSON.stringify(change)).toBe("42501");
    }
    // The server's key has the privilege on the two columns only; the trigger
    // stands behind it for anything else, which the table owner could try.
    const server = await f.db
      .from("review_comments")
      .update({ body: "rewritten" } as never)
      .eq("id", id);
    expect(server.error).not.toBeNull();
    await expect(
      withPg((pg) =>
        pg.query("update public.review_comments set body = 'x' where id = $1", [
          id,
        ]),
      ),
    ).rejects.toThrow(/cannot be changed/);
  });

  it("nobody deletes: no role, not the server, not even the table owner", async () => {
    const root = await f.sessions.client
      .from("review_comments")
      .insert(row(f.ids.client))
      .select("id")
      .single();
    const id = root.data!.id;
    for (const who of ["admin", "team", "client"] as const) {
      const { error, data } = await f.sessions[who]
        .from("review_comments")
        .delete()
        .eq("id", id)
        .select("id");
      expect(error?.code ?? "none", who).toBe("42501");
      expect(data ?? []).toEqual([]);
    }
    const server = await f.db.from("review_comments").delete().eq("id", id);
    expect(server.error?.code).toBe("42501");
    await expect(
      withPg((pg) =>
        pg.query("delete from public.review_comments where id = $1", [id]),
      ),
    ).rejects.toThrow(/cannot be deleted/);
    await expect(
      withPg((pg) => pg.query("truncate public.review_comments")),
    ).rejects.toThrow(/cannot be deleted/);
    expect(
      (await f.db.from("review_comments").select("id").eq("id", id)).data,
    ).toHaveLength(1);
  });
});

// X.25 Part B: a comment can quote the words the reviewer underlined. The quote
// belongs to a root comment about a section; it is stored, read back and kept
// immutable like the rest of the comment.
describe("quoted words (X.25 Part B)", () => {
  it("stores the quoted words with the section, and reads them back", async () => {
    const out = await addComment(f.viewers.client, {
      ...base(),
      sectionId: f.sectionId,
      point: { x: 0.2, y: 0.3 },
      quote: "  make   this\nheading bigger  ",
    });
    expect(out.ok).toBe(true);
    const list = await listCommentThreads(f.viewers.admin, {
      companyId: f.company,
      siteId: f.site,
    });
    if (!list.ok) throw new Error("list failed");
    const thread = list.threads.find((t) => t.quote !== null)!;
    expect(thread).toMatchObject({
      sectionId: f.sectionId,
      quote: "make this heading bigger",
    });
  });

  it("accepts a comment on the site header, which is on every page and so has no page", async () => {
    const out = await addComment(f.viewers.client, {
      ...base(),
      sectionId: "site-header",
      point: { x: 0.2, y: 0.5 },
      quote: "the site name",
      body: "About the header",
    });
    expect(out.ok).toBe(true);
    const list = await listCommentThreads(f.viewers.admin, {
      companyId: f.company,
      siteId: f.site,
    });
    if (!list.ok) throw new Error("list failed");
    const thread = list.threads.find((t) => t.body === "About the header")!;
    expect(thread).toMatchObject({
      sectionId: "site-header",
      pageSlug: null,
      quote: "the site name",
    });
  });

  it("refuses a quote with no section, a quote on a reply, an empty or too long quote", async () => {
    const before = await countRows();
    const bad = [
      { ...base(), quote: "no section here" },
      { ...base(), sectionId: f.sectionId, quote: "   " },
      { ...base(), sectionId: f.sectionId, quote: "x".repeat(301) },
    ];
    for (const request of bad) {
      const out = await addComment(f.viewers.client, request);
      expect(out.ok, JSON.stringify(request.quote)).toBe(false);
    }
    expect(await countRows()).toBe(before);
    const root = await addComment(f.viewers.client, base());
    if (!root.ok) throw new Error("no root");
    const reply = await f.sessions.client.from("review_comments").insert({
      organisation_id: f.org,
      company_id: f.company,
      site_id: f.site,
      version: 2,
      parent_id: root.id,
      author_id: f.ids.client,
      body: "a reply",
      quote: "not on a reply",
    });
    expect(reply.error?.code).toBe("23514");
  });

  it("any role that may see the company may quote; nobody else may, and nobody changes a quote", async () => {
    for (const who of ["admin", "team", "client"] as const) {
      const { error } = await f.sessions[who].from("review_comments").insert({
        organisation_id: f.org,
        company_id: f.company,
        site_id: f.site,
        version: 2,
        section_id: f.sectionId,
        page_slug: f.pageSlug,
        author_id: f.ids[who],
        body: `quote from ${who}`,
        quote: "words",
      });
      expect(error, who).toBeNull();
    }
    for (const who of ["teamOff", "clientOff", "outsider"] as const) {
      const { error } = await f.sessions[who].from("review_comments").insert({
        organisation_id: f.org,
        company_id: f.company,
        site_id: f.site,
        version: 2,
        section_id: f.sectionId,
        author_id: f.ids[who],
        body: "not mine",
        quote: "words",
      });
      expect(error?.code, who).toBe("42501");
    }
    const id = (
      await f.sessions.client
        .from("review_comments")
        .select("id")
        .eq("body", "quote from client")
        .single()
    ).data!.id;
    const changed = await f.sessions.client
      .from("review_comments")
      .update({ quote: "rewritten" } as never)
      .eq("id", id);
    expect(changed.error?.code).toBe("42501");
    await expect(
      withPg((pg) =>
        pg.query(
          "update public.review_comments set quote = 'x' where id = $1",
          [id],
        ),
      ),
    ).rejects.toThrow(/cannot be changed/);
  });
});

describe("permanent comment numbers", () => {
  it("keeps numbers across roles, resolution, versions, and concurrent comments", async () => {
    const first = await addComment(f.viewers.client, {
      ...base(),
      version: 1,
      body: "numbering first",
    });
    if (!first.ok) throw new Error("first comment failed");
    const before = await listCommentThreads(f.viewers.admin, {
      companyId: f.company,
      siteId: f.site,
    });
    if (!before.ok) throw new Error("list failed");
    const number = before.threads.find((t) => t.id === first.id)!.pinNumber;
    expect(
      (
        await setCommentResolved(f.viewers.team, {
          companyId: f.company,
          commentId: first.id,
          resolved: true,
        })
      ).ok,
    ).toBe(true);
    const added = await Promise.all(
      ["admin", "team", "client"].map((who) =>
        addComment(f.viewers[who as "admin" | "team" | "client"], {
          ...base(),
          body: `numbering ${who}`,
        }),
      ),
    );
    expect(added.every((out) => out.ok)).toBe(true);
    const after = await listCommentThreads(f.viewers.client, {
      companyId: f.company,
      siteId: f.site,
    });
    if (!after.ok) throw new Error("list failed");
    expect(after.threads.find((t) => t.id === first.id)?.pinNumber).toBe(
      number,
    );
    const numbers = after.threads
      .filter((t) => added.some((out) => out.ok && out.id === t.id))
      .map((t) => t.pinNumber);
    expect(new Set(numbers).size).toBe(3);
    expect(numbers.every((n) => n > number)).toBe(true);
  });
});
