import { describe, expect, it } from "vitest";
import { AiGenerationError, ScrapeMappingError } from "@/ai";
import {
  crawlNotes,
  IMPORT_FAILURE_CODES,
  importFailure,
  importFailureCode,
  ImportStop,
  textNotes,
} from "@/crm/site-import/report";
import { FAILURE, NOTES } from "@/crm/site-import/strings";
import {
  ScrapeError,
  type CrawlResult,
  type ScrapeErrorKind,
  type SiteTextCheck,
} from "@/scrape";

// P7.7: what the person is told when an import fails or reads only part of a
// site. Each failure has its own plain words (no codes, no technical terms
// beyond robots.txt and JavaScript, which the person needs to act on).

const ORIGIN = "https://shop.example";
const NO_USAGE = { usage: { inputTokens: 0, outputTokens: 0, calls: 0 } };
const scrapeError = (kind: ScrapeErrorKind, status?: number) =>
  new ScrapeError(kind, `${ORIGIN}/`, "message for logs", status);

describe("importFailureCode", () => {
  it.each([
    [scrapeError("invalid-url"), "invalid_url"],
    [scrapeError("blocked"), "blocked"],
    [scrapeError("http", 404), "not_found"],
    [scrapeError("http", 410), "not_found"],
    [scrapeError("http", 401), "refused"],
    [scrapeError("http", 403), "refused"],
    [scrapeError("http", 429), "rate_limited"],
    [scrapeError("http", 500), "server_error"],
    [scrapeError("http", 503), "server_error"],
    [scrapeError("http", 400), "http_error"],
    [scrapeError("http"), "http_error"],
    [scrapeError("not-html"), "not_html"],
    [scrapeError("not-image"), "not_html"],
    [scrapeError("too-large"), "too_large"],
    [scrapeError("timeout"), "timeout"],
    [scrapeError("network"), "network"],
    [scrapeError("needs-javascript"), "needs_javascript"],
    [scrapeError("unsafe-address"), "unsafe_address"],
    [scrapeError("too-many-redirects"), "too_many_redirects"],
    [new ScrapeMappingError("no_text", "x"), "no_text"],
    [new ScrapeMappingError("invalid_url", "x"), "invalid_url"],
    [new AiGenerationError("invalid_output", "x", NO_USAGE), "ai_failed"],
    [new AiGenerationError("api_error", "x", NO_USAGE), "ai_failed"],
    [new Error("boom"), "unknown"],
    ["a string", "unknown"],
    [undefined, "unknown"],
  ] as const)("%o → %s", (error, code) => {
    expect(importFailureCode(error)).toBe(code);
  });
});

describe("ImportStop (P7.10)", () => {
  it("carries the import route's own reasons: who may, the AI, the limits, the save", () => {
    for (const code of [
      "invalid_request",
      "not_signed_in",
      "not_allowed",
      "ai_not_set_up",
      "limit_month",
      "limit_day",
      "limit_site",
      "busy",
      "save_failed",
    ] as const) {
      expect(IMPORT_FAILURE_CODES).toContain(code);
      expect(importFailure(new ImportStop(code))).toEqual({
        code,
        ...FAILURE[code],
      });
    }
  });

  it("a person over a limit is told nothing was saved and when to try again", () => {
    expect(FAILURE.limit_day.body).toMatch(/midnight UTC/);
    expect(FAILURE.limit_month.body).toMatch(/first of next month/);
    for (const code of ["limit_day", "limit_month", "save_failed"] as const) {
      expect(FAILURE[code].body).toMatch(/Nothing was saved/);
    }
  });
});

describe("FAILURE words", () => {
  it("every code has a title and a body", () => {
    for (const code of IMPORT_FAILURE_CODES) {
      expect(FAILURE[code].title.length).toBeGreaterThan(0);
      expect(FAILURE[code].body.length).toBeGreaterThan(0);
    }
    expect(Object.keys(FAILURE).sort()).toEqual(
      [...IMPORT_FAILURE_CODES].sort(),
    );
  });

  it("are plain words: no codes, error names or status numbers", () => {
    for (const code of IMPORT_FAILURE_CODES) {
      const { title, body } = FAILURE[code];
      for (const text of [title, body]) {
        expect(text).not.toMatch(/[a-z]+_[a-z]+|Error|\b[45]\d\d\b|undefined/);
        expect(text).toMatch(/[.?]$|^[A-Z]/);
      }
    }
  });

  it("each failure says something of its own", () => {
    const bodies = IMPORT_FAILURE_CODES.map((code) => FAILURE[code].body);
    expect(new Set(bodies).size).toBe(bodies.length);
  });

  it("a JavaScript site is told why and what to do instead", () => {
    expect(FAILURE.needs_javascript.body).toMatch(/JavaScript/);
    expect(FAILURE.needs_javascript.body).toMatch(/questionnaire/);
  });

  it("a blocked site is told it was the site's robots.txt, and nothing was read", () => {
    expect(FAILURE.blocked.body).toMatch(/robots\.txt/);
  });

  it("an address inside a private network is told why, and what to enter instead (P7.8)", () => {
    const { title, body } = FAILURE.unsafe_address;
    expect(title).toMatch(/private/i);
    expect(body).toMatch(/public/);
    expect(body).toMatch(/https:\/\/example\.com/);
  });

  it("a redirect loop says where the address ended up is unknown, and what to try (P7.8)", () => {
    expect(FAILURE.too_many_redirects.body).toMatch(/browser/);
  });

  it("importFailure gives the code with its words", () => {
    expect(importFailure(scrapeError("timeout"))).toEqual({
      code: "timeout",
      ...FAILURE.timeout,
    });
  });
});

describe("crawlNotes", () => {
  const crawl = (overrides: Partial<CrawlResult> = {}): CrawlResult => ({
    pages: [],
    skipped: [],
    stoppedBy: null,
    ...overrides,
  });
  const read = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      url: `${ORIGIN}/p${i}`,
      status: 200,
      title: "",
      html: "",
      text: "",
      links: [],
      images: [],
    }));

  it("says nothing when the whole site was read", () => {
    expect(crawlNotes(crawl({ pages: read(3) }))).toEqual([]);
  });

  it("says the page limit ended the reading", () => {
    const notes = crawlNotes(crawl({ pages: read(10), stoppedBy: "pages" }));
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/first 10 pages/);
  });

  it("says the time limit ended the reading, in seconds, with the pages read", () => {
    const notes = crawlNotes(crawl({ pages: read(4), stoppedBy: "time" }), {
      timeBudgetMs: 60_000,
    });
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/60 seconds/);
    expect(notes[0]).toMatch(/4 pages/);
  });

  it("lists the pages robots.txt kept out, by path", () => {
    const notes = crawlNotes(
      crawl({
        pages: read(1),
        skipped: [
          { url: `${ORIGIN}/admin`, reason: "robots" },
          { url: `${ORIGIN}/private/a?x=1`, reason: "robots" },
        ],
      }),
    );
    expect(notes).toEqual([
      expect.stringMatching(
        /2 pages were not read because .*robots\.txt.*: \/admin, \/private\/a\.$/,
      ),
    ]);
  });

  it("lists the pages that timed out apart from the ones that failed", () => {
    const notes = crawlNotes(
      crawl({
        pages: read(1),
        skipped: [
          {
            url: `${ORIGIN}/slow`,
            reason: "error",
            error: new ScrapeError("timeout", `${ORIGIN}/slow`, "x"),
          },
          {
            url: `${ORIGIN}/gone`,
            reason: "error",
            error: new ScrapeError("http", `${ORIGIN}/gone`, "x", 404),
          },
          { url: `${ORIGIN}/odd`, reason: "error" },
        ],
      }),
    );
    expect(notes).toEqual([
      expect.stringMatching(/^One page did not answer in time: \/slow\.$/),
      expect.stringMatching(/^2 pages could not be read: \/gone, \/odd\.$/),
    ]);
  });

  it("names at most five pages, then how many more", () => {
    const skipped = Array.from({ length: 8 }, (_, i) => ({
      url: `${ORIGIN}/x${i}`,
      reason: "robots" as const,
    }));
    const [note] = crawlNotes(crawl({ pages: read(1), skipped }));
    expect(note).toMatch(/\/x0, \/x1, \/x2, \/x3, \/x4 and 3 more\.$/);
  });
});

describe("textNotes", () => {
  const check = (
    status: SiteTextCheck["status"],
    pages: [string, SiteTextCheck["pages"][number]["status"]][],
  ): SiteTextCheck => ({
    status,
    pages: pages.map(([path, s]) => ({
      url: `${ORIGIN}${path}`,
      status: s,
      characters: s === "ok" ? 500 : 10,
      scripts: s === "needs-javascript",
    })),
  });

  it("says nothing when every page has text", () => {
    expect(textNotes(check("ok", [["/", "ok"]]))).toEqual([]);
  });

  it("names the pages that seem to be written by JavaScript", () => {
    expect(
      textNotes(
        check("ok", [
          ["/", "ok"],
          ["/shop", "needs-javascript"],
        ]),
      ),
    ).toEqual([
      expect.stringMatching(
        /^One page seems to be written by JavaScript.*: \/shop\.$/,
      ),
    ]);
  });

  it("says a site with little text gives a site that says little", () => {
    const notes = textNotes(check("little-text", [["/", "little-text"]]));
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/very little text/);
  });

  it("does not repeat a short page as a note when the site is ok", () => {
    expect(
      textNotes(
        check("ok", [
          ["/", "ok"],
          ["/soon", "little-text"],
        ]),
      ),
    ).toEqual([]);
  });
});

describe("legal pages (X.11)", () => {
  it("lists every page left to the client, however many", () => {
    const paths = ["/privacy", "/terms", "/cookies", "/gdpr", "/legal"];
    const urls = [...paths, "/disclaimer"].map((p) => `https://a.example${p}`);
    expect(
      crawlNotes({
        pages: [],
        stoppedBy: null,
        skipped: urls.map((url) => ({ url, reason: "legal" as const })),
      }),
    ).toEqual([
      NOTES.legal(6, "/privacy, /terms, /cookies, /gdpr, /legal, /disclaimer"),
    ]);
  });

  it("says why an address that is itself a legal page is not imported", () => {
    const failure = importFailure(
      new ScrapeError("legal-page", "https://a.example/privacy", "x"),
    );
    expect(failure.code).toBe("legal_page");
    expect(failure.body).toMatch(/home page/i);
  });
});
