import { describe, expect, it } from "vitest";
import {
  flowReducer,
  INITIAL_STATE,
  retryRequest,
  rewriteSection,
  rewriteSite,
  type FlowState,
} from "@/crm/generation/state";
import { FAILURE, sectionLabel, SUMMARY, UI } from "@/crm/generation/strings";
import {
  FAILURE_CODES,
  type GenerationOutcome,
  type GenerationRequest,
  type SiteView,
} from "@/crm/generation/types";
import { bakery } from "../ai/helpers";

// P3.6: the generation screen's state logic, with no browser.

const SITE_ID = "6f1f4c0e-2b1d-4c53-9d1e-0a1b2c3d4e5f";
const site = (version = 2): SiteView => ({
  siteId: SITE_ID,
  version,
  pages: [
    {
      id: "page_home",
      title: "Home",
      sections: [{ id: "sec_home_hero", type: "hero" }],
    },
  ],
});
const create: GenerationRequest = { kind: "create", answers: bakery() };
const usage = { inputTokens: 1, outputTokens: 1, calls: 1 };
const success = (
  did: GenerationRequest["kind"],
  version = 2,
): GenerationOutcome => ({
  ok: true,
  did,
  site: site(version),
  warnings: ["A page stays empty"],
  usage,
});
const failure = (
  code: (typeof FAILURE_CODES)[number],
  withSite?: SiteView,
): GenerationOutcome => ({
  ok: false,
  code,
  ...(withSite ? { site: withSite } : {}),
});

const working = (request: GenerationRequest, from?: SiteView): FlowState => ({
  phase: "working",
  request,
  ...(from ? { site: from } : {}),
});

describe("flowReducer", () => {
  it("goes idle, working, done on success, with the warnings and the version", () => {
    let state = flowReducer(INITIAL_STATE, { type: "start", request: create });
    expect(state).toEqual({ phase: "working", request: create });
    state = flowReducer(state, {
      type: "finished",
      outcome: success("create"),
    });
    expect(state).toEqual({
      phase: "done",
      did: "create",
      site: site(),
      warnings: ["A page stays empty"],
    });
  });

  it("goes to error on a failure and keeps the request and the code", () => {
    const state = flowReducer(working(create), {
      type: "finished",
      outcome: failure("api_error"),
    });
    expect(state).toEqual({
      phase: "error",
      request: create,
      code: "api_error",
    });
  });

  it("ignores a second start while working (a double click cannot spend twice)", () => {
    const state = working(create);
    expect(flowReducer(state, { type: "start", request: create })).toBe(state);
  });

  it("ignores an answer that arrives when nothing is waiting for it", () => {
    for (const state of [
      INITIAL_STATE,
      { phase: "done", site: site(), warnings: [] } satisfies FlowState,
    ]) {
      expect(
        flowReducer(state, { type: "finished", outcome: success("all") }),
      ).toBe(state);
    }
  });

  it("keeps the site the person was looking at when a rewrite fails", () => {
    const done = flowReducer(INITIAL_STATE, {
      type: "start",
      request: create,
    });
    const first = flowReducer(done, {
      type: "finished",
      outcome: success("create"),
    });
    const request = rewriteSection(site(), "sec_home_hero");
    const busy = flowReducer(first, { type: "start", request });
    expect(busy).toEqual({ phase: "working", request, site: site() });
    const failed = flowReducer(busy, {
      type: "finished",
      outcome: failure("truncated"),
    });
    expect(failed).toEqual({
      phase: "error",
      request,
      code: "truncated",
      site: site(),
    });
    expect(flowReducer(failed, { type: "showSite" })).toEqual({
      phase: "done",
      site: site(),
      warnings: [],
    });
  });

  it("takes the site from the failure when it has one (version 1 after a failed first write; the newer one after a conflict)", () => {
    const first = flowReducer(working(create), {
      type: "finished",
      outcome: failure("no_output", site(1)),
    });
    expect(first).toMatchObject({ phase: "error", site: { version: 1 } });

    const request = rewriteSite(site(2));
    const conflict = flowReducer(working(request, site(2)), {
      type: "finished",
      outcome: failure("conflict", site(5)),
    });
    expect(conflict).toMatchObject({ phase: "error", site: { version: 5 } });
    const shown = flowReducer(conflict, { type: "showSite" });
    expect(shown).toMatchObject({ phase: "done", site: { version: 5 } });
    // The next request is built from the version being looked at.
    expect(shown.phase === "done" && rewriteSite(shown.site)).toEqual({
      kind: "all",
      siteId: SITE_ID,
      baseVersion: 5,
    });
  });

  it("showSite needs a site, reset needs there to be none", () => {
    const noSite = flowReducer(working(create), {
      type: "finished",
      outcome: failure("ai_not_set_up"),
    });
    expect(flowReducer(noSite, { type: "showSite" })).toBe(noSite);
    expect(flowReducer(noSite, { type: "reset" })).toEqual(INITIAL_STATE);
    const withSite = flowReducer(working(create), {
      type: "finished",
      outcome: failure("api_error", site(1)),
    });
    expect(flowReducer(withSite, { type: "reset" })).toBe(withSite);
  });

  it("can start again from an error (retry) and from done (rewrite)", () => {
    const error = flowReducer(working(create), {
      type: "finished",
      outcome: failure("api_error"),
    });
    expect(flowReducer(error, { type: "start", request: create }).phase).toBe(
      "working",
    );
  });
});

describe("retryRequest", () => {
  const error = (
    request: GenerationRequest,
    code: (typeof FAILURE_CODES)[number],
    withSite?: SiteView,
  ) =>
    ({
      phase: "error",
      request,
      code,
      ...(withSite ? { site: withSite } : {}),
    }) as Extract<FlowState, { phase: "error" }>;

  it("retries a failed first write as 'write the whole site again' on the saved site, never a second site", () => {
    expect(retryRequest(error(create, "api_error", site(1)))).toEqual({
      kind: "all",
      siteId: SITE_ID,
      baseVersion: 1,
    });
  });

  it("retries a first write that saved nothing as the same request", () => {
    expect(retryRequest(error(create, "ai_not_set_up"))).toBe(create);
    expect(retryRequest(error(create, "no_response"))).toBe(create);
  });

  it("retries a rewrite as the same request (nothing was saved, so the version is still right)", () => {
    const request = rewriteSection(site(3), "sec_home_hero");
    for (const code of [
      "api_error",
      "timeout",
      "no_output",
      "truncated",
      "invalid_output",
      "save_failed",
      "unexpected",
    ] as const) {
      expect(retryRequest(error(request, code, site(3)))).toBe(request);
    }
  });

  it("offers no retry where asking again cannot help", () => {
    const request = rewriteSite(site(3));
    for (const code of [
      "conflict",
      "section_not_found",
      "no_answers",
      "not_found",
      "unreadable",
      "invalid_request",
    ] as const) {
      expect(retryRequest(error(request, code, site(3)))).toBeNull();
    }
  });

  it("offers no retry for a limit until its window has passed (P3.7), but does for a request still running", () => {
    const request = rewriteSite(site(3));
    for (const code of ["limit_month", "limit_day", "limit_site"] as const) {
      expect(retryRequest(error(request, code, site(3)))).toBeNull();
      expect(retryRequest(error(create, code))).toBeNull();
    }
    expect(retryRequest(error(request, "busy", site(3)))).toBe(request);
  });
});

describe("requests", () => {
  it("are built from the version being looked at", () => {
    expect(rewriteSite(site(4))).toEqual({
      kind: "all",
      siteId: SITE_ID,
      baseVersion: 4,
    });
    expect(rewriteSection(site(4), "sec_x")).toEqual({
      kind: "section",
      siteId: SITE_ID,
      baseVersion: 4,
      sectionId: "sec_x",
    });
  });
});

describe("the words", () => {
  it("has a title and an explanation for every reason a request can fail", () => {
    for (const code of FAILURE_CODES) {
      expect(FAILURE[code].title.length).toBeGreaterThan(5);
      expect(FAILURE[code].body.length).toBeGreaterThan(20);
    }
  });

  it("says plainly that AI is not set up, and that nothing was saved without a sign-in", () => {
    expect(FAILURE.ai_not_set_up.title).toBe("The AI is not set up yet");
    expect(FAILURE.not_signed_in.body).toContain("nothing was saved");
  });

  it("points a site imported from an address to Import Again on the project page (P7.11)", () => {
    expect(FAILURE.no_answers.body).toContain("Import Again");
    expect(FAILURE.no_answers.body).toContain("project page");
  });

  it("uses no codes, status numbers or technical terms", () => {
    const all = [
      ...FAILURE_CODES.flatMap((c) => [FAILURE[c].title, FAILURE[c].body]),
      UI.workingLong,
      UI.confirmAllBody,
    ].join(" ");
    expect(all).not.toMatch(
      /\b(api|http|json|zod|token|schema|429|5\d\d|stack|exception|ANTHROPIC)\b/i,
    );
  });

  it("names sections for people and writes version history entries", () => {
    expect(sectionLabel("hero")).toBe("top banner");
    expect(SUMMARY.section("services")).toBe(
      "Wrote the services section again with AI",
    );
  });
});

describe("retryRequest for the save and the first write (P3.15)", () => {
  const error = (
    request: GenerationRequest,
    code: (typeof FAILURE_CODES)[number],
    withSite?: SiteView,
  ) =>
    ({
      phase: "error",
      request,
      code,
      ...(withSite ? { site: withSite } : {}),
    }) as Extract<FlowState, { phase: "error" }>;
  const save: GenerationRequest = {
    kind: "save",
    answers: (create as Extract<GenerationRequest, { kind: "create" }>).answers,
  };
  const write: GenerationRequest = {
    kind: "write",
    siteId: SITE_ID,
    baseVersion: 1,
  };

  it("saves again as the same request when nothing was saved", () => {
    expect(retryRequest(error(save, "not_signed_in"))).toBe(save);
    expect(retryRequest(error(save, "unexpected"))).toBe(save);
    expect(retryRequest(error(save, "not_allowed"))).toBeNull();
  });

  it("writes again as the same request on the same saved site (no AI yet is retryable)", () => {
    for (const code of ["ai_not_set_up", "api_error", "no_response"] as const) {
      expect(retryRequest(error(write, code, site(1)))).toBe(write);
    }
    expect(retryRequest(error(write, "conflict", site(1)))).toBeNull();
  });
});
