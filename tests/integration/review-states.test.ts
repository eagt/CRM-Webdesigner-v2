import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  decideReview,
  getReviewStatus,
  requestReview,
} from "@/crm/review/review-state";
import { getSite, saveSite } from "@/crm/site-repository";
import { anonClient, withPg } from "../helpers/supabase";
import { ReviewFixture } from "../helpers/review-fixture";

// P6.4: review states. The functions for every role, the trigger that holds
// the rules for every writer, and the policies with real sign-ins. One site,
// walked through in order: the state of a version is its latest step.

const f = new ReviewFixture();
beforeAll(() => f.setUp({ versions: 2 }));
afterAll(() => f.tearDown());

const ask = (who: keyof typeof f.viewers, over: Record<string, unknown> = {}) =>
  requestReview(f.viewers[who], {
    projectId: f.project,
    siteId: f.site,
    version: 2,
    ...over,
  });
const decide = (
  who: keyof typeof f.viewers,
  decision: "approved" | "changes_requested",
  over: Record<string, unknown> = {},
) =>
  decideReview(f.viewers[who], {
    projectId: f.project,
    siteId: f.site,
    version: 2,
    decision,
    ...over,
  });
const status = async (who: keyof typeof f.viewers = "admin", latest = 2) => {
  const out = await getReviewStatus(f.viewers[who], {
    projectId: f.project,
    siteId: f.site,
    latestVersion: latest,
  });
  if (!out.ok) throw new Error("status failed");
  return out.status;
};
const count = async () =>
  (
    await withPg((pg) =>
      pg.query(
        "select count(*)::int as n from public.review_events where site_id = $1",
        [f.site],
      ),
    )
  ).rows[0].n as number;

describe("the walk through the states", () => {
  it("starts with no review", async () => {
    expect((await status()).state).toBe("none");
  });

  it("a client cannot ask for a review; a person outside the project learns nothing", async () => {
    expect(await ask("client")).toEqual({ ok: false, code: "not_allowed" });
    for (const who of ["teamOff", "clientOff", "outsider"] as const) {
      expect(await ask(who)).toEqual({ ok: false, code: "not_found" });
      expect(await decide(who, "approved")).toEqual({
        ok: false,
        code: "not_found",
      });
    }
    expect(await count()).toBe(0);
  });

  it("cannot be answered before it is asked for", async () => {
    expect(await decide("client", "approved")).toEqual({
      ok: false,
      code: "wrong_state",
    });
    expect(await count()).toBe(0);
  });

  it("the team asks; asking twice is refused; an old version is stale", async () => {
    expect(
      (await ask("team", { note: "Please look at the new menu" })).ok,
    ).toBe(true);
    expect(await ask("team")).toEqual({ ok: false, code: "wrong_state" });
    expect(await ask("admin")).toEqual({ ok: false, code: "wrong_state" });
    expect(await ask("team", { version: 1 })).toEqual({
      ok: false,
      code: "stale",
    });
    expect((await status("client")).state).toBe("requested");
  });

  it("asking for changes needs a note; with one it is recorded", async () => {
    expect(await decide("client", "changes_requested")).toEqual({
      ok: false,
      code: "invalid",
    });
    expect(
      await decide("client", "changes_requested", { note: "   " }),
    ).toEqual({ ok: false, code: "invalid" });
    expect(
      (await decide("client", "changes_requested", { note: "Bigger logo" })).ok,
    ).toBe(true);
    expect((await status()).state).toBe("changes_requested");
    // The answer closed the request: it cannot be answered twice.
    expect(await decide("client", "approved")).toEqual({
      ok: false,
      code: "wrong_state",
    });
  });

  it("after changes the team may ask again, and the client approves; then it is final", async () => {
    expect((await ask("admin")).ok).toBe(true);
    expect((await decide("client", "approved")).ok).toBe(true);
    expect((await status("team")).state).toBe("approved");
    expect(await ask("team")).toEqual({ ok: false, code: "wrong_state" });
    expect(await decide("team", "changes_requested", { note: "x" })).toEqual({
      ok: false,
      code: "wrong_state",
    });
  });

  it("lists every step newest first with who took it and the note", async () => {
    const s = await status("client");
    expect(s.steps.map((x) => [x.kind, x.actorRole, x.note])).toEqual([
      ["approved", "client", null],
      ["requested", "admin", null],
      ["changes_requested", "client", "Bigger logo"],
      ["requested", "team", "Please look at the new menu"],
    ]);
    expect(s.steps.every((x) => x.version === 2)).toBe(true);
  });

  it("a new version starts over: the old approval stays in the history and cannot be used", async () => {
    const site = await getSite(f.db, {
      organisationId: f.org,
      siteId: f.site,
    });
    await saveSite(f.db, {
      organisationId: f.org,
      siteId: f.site,
      baseVersion: 2,
      spec: site.current.spec,
      authorId: f.ids.admin,
      changeSummary: "Version 3",
    });
    const s = await status("client", 3);
    expect(s.state).toBe("none");
    expect(s.steps.some((x) => x.kind === "approved" && x.version === 2)).toBe(
      true,
    );
    expect(await decide("client", "approved")).toEqual({
      ok: false,
      code: "stale",
    });
    expect((await ask("team", { version: 3 })).ok).toBe(true);
  });

  it("refuses malformed requests", async () => {
    for (const request of [
      { projectId: "x", siteId: f.site, version: 3 },
      { projectId: f.project, siteId: f.site, version: 0 },
      { projectId: f.project, siteId: f.site, version: 3, kind: "approved" },
      {
        projectId: f.project,
        siteId: f.site,
        version: 3,
        note: "x".repeat(2001),
      },
    ]) {
      expect((await requestReview(f.viewers.team, request)).ok).toBe(false);
    }
    expect(
      await requestReview(f.viewers.admin, {
        projectId: f.project,
        siteId: f.siteOff,
        version: 1,
      }),
    ).toEqual({ ok: false, code: "not_found" });
  });
});

describe("the trigger binds every writer, and the policies bind a person's session", () => {
  const row = (
    actor: string,
    kind: string,
    extra: Record<string, unknown> = {},
  ) => ({
    organisation_id: f.org,
    project_id: f.project,
    site_id: f.site,
    version: 3,
    kind,
    actor_id: actor,
    ...extra,
  });

  it("the server's own key cannot let a client ask, answer without a request, or review an old version", async () => {
    // Latest is 3 and is requested (by the walk above): a second request is refused.
    const again = await f.db
      .from("review_events")
      .insert(row(f.ids.team, "requested"));
    expect(again.error?.message).toMatch(/review:state/);
    const clientAsks = await f.db
      .from("review_events")
      .insert(row(f.ids.client, "requested", { version: 3 }));
    expect(clientAsks.error?.message).toMatch(/review:(role|state)/);
    const old = await f.db
      .from("review_events")
      .insert(row(f.ids.client, "approved", { version: 2 }));
    expect(old.error?.message).toMatch(/review:stale/);
    const noNote = await f.db
      .from("review_events")
      .insert(row(f.ids.client, "changes_requested"));
    expect(noNote.error?.code).toBe("23514");
  });

  it("anonymous: nothing", async () => {
    const anon = anonClient();
    expect((await anon.from("review_events").select("id")).error?.code).toBe(
      "42501",
    );
    expect(
      (await anon.from("review_events").insert(row(f.ids.client, "approved")))
        .error?.code,
    ).toBe("42501");
  });

  it("reads: the people on the project and the administrator; nobody else", async () => {
    const total = await count();
    for (const who of ["admin", "team", "client"] as const) {
      const { data } = await f.sessions[who].from("review_events").select("id");
      expect(data?.length, who).toBe(total);
    }
    for (const who of ["teamOff", "clientOff", "outsider"] as const) {
      const { data } = await f.sessions[who].from("review_events").select("id");
      expect(data, who).toEqual([]);
    }
  });

  it("a session answers as itself only, and only on a project it may see", async () => {
    const forged = await f.sessions.client
      .from("review_events")
      .insert(row(f.ids.admin, "approved"));
    expect(forged.error?.code).toBe("42501");
    for (const who of ["teamOff", "clientOff", "outsider"] as const) {
      const out = await f.sessions[who]
        .from("review_events")
        .insert(row(f.ids[who], "approved"));
      expect(out.error?.code, who).toBe("42501");
    }
    // A client, as themselves, on their own project: allowed (request is open on v3).
    const ok = await f.sessions.client
      .from("review_events")
      .insert(row(f.ids.client, "approved"));
    expect(ok.error).toBeNull();
  });

  it("is append-only for every role, the server key and the owner", async () => {
    const { data } = await f.db.from("review_events").select("id").limit(1);
    const id = data![0].id;
    for (const who of ["admin", "team", "client"] as const) {
      expect(
        (
          await f.sessions[who]
            .from("review_events")
            .update({ note: "x" })
            .eq("id", id)
        ).error?.code,
        `update ${who}`,
      ).toBe("42501");
      expect(
        (await f.sessions[who].from("review_events").delete().eq("id", id))
          .error?.code,
        `delete ${who}`,
      ).toBe("42501");
    }
    expect(
      (await f.db.from("review_events").delete().eq("id", id)).error?.code,
    ).toBe("42501");
    await expect(
      withPg((pg) =>
        pg.query("delete from public.review_events where id = $1", [id]),
      ),
    ).rejects.toThrow(/append-only/);
    await expect(
      withPg((pg) => pg.query("truncate public.review_events")),
    ).rejects.toThrow(/append-only/);
  });
});
