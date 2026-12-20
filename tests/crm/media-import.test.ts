import { describe, expect, it } from "vitest";
import type { SectionPictures } from "@/ai";
import {
  DEFAULT_IMPORT_TIME_BUDGET_MS,
  discardImportedMedia,
  importScrapedMedia,
  supabaseMediaStore,
  type ImportMediaOptions,
  type MediaStore,
} from "@/crm/media/import";
import { FREE_STORAGE_BYTES } from "@/crm/media/limits";
import { siteSpecSchema, type SiteSpec } from "@/spec";
import type { ScrapedImage } from "@/scrape";
import { createMockClaude, loadClaudeFixture } from "../mocks/claude";
import { noSleep } from "../ai/helpers";
import {
  bakeryMapped,
  ORIGIN,
  STUDIO,
  studioMapped,
} from "../ai/scrape-helpers";
import { jpeg, png, svg } from "../scrape/image-bytes";
import { fakeResolver, publicResolver } from "../scrape/net";

// P7.4: the scraped site's pictures fetched, stored as the media library
// stores uploads, added to the library with the licence note, attached to the
// hero, the about and the logo, and given alt text. Unit tests: a fake
// `fetch`, an in-memory store, the Claude mock. Nothing reaches the network.
// The pictures are synthetic (tests/scrape/image-bytes.ts).

const ORG = "11111111-2222-4333-8444-555555555555";
const COMPANY = "99999999-2222-4333-8444-555555555555";
const API = "https://db.example";

type Route = { type: string; body: Uint8Array<ArrayBuffer> } | number | Error;

function fakeFetch(routes: Record<string, Route>) {
  const calls: string[] = [];
  const fetch = async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(url);
    const route = routes[url];
    if (route instanceof Error) throw route;
    if (route === undefined) return new Response("", { status: 404 });
    if (typeof route === "number") return new Response("", { status: route });
    const response = new Response(route.body, {
      headers: { "content-type": route.type },
    });
    Object.defineProperty(response, "url", { value: url });
    return response;
  };
  return { fetch: fetch as typeof globalThis.fetch, calls };
}

function memoryStore(used = 0, refuse = false) {
  const files = new Map<string, { bytes: Uint8Array; type: string }>();
  const removed: string[][] = [];
  const store: MediaStore = {
    used: async () => used,
    put: async (path, bytes, type) => {
      if (refuse) return false;
      files.set(path, { bytes, type });
      return true;
    },
    remove: async (paths) => {
      removed.push([...paths]);
      return paths.filter((path) => files.delete(path));
    },
    publicUrl: (path) => `${API}/storage/v1/object/public/media/${path}`,
  };
  return { store, files, removed };
}

const LOGO = `${ORIGIN}/img/logo.png`;
const LOAF = `${ORIGIN}/img/loaf.jpg`;
const OVEN = `${ORIGIN}/img/oven.jpg`;
const PICTURES: Record<string, Route> = {
  [LOGO]: { type: "image/png", body: png(240, 80) },
  [LOAF]: { type: "image/jpeg", body: jpeg(1600, 900) },
  [OVEN]: { type: "image/jpeg", body: jpeg(1200, 800) },
};

let counter = 0;
const unique = () =>
  `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;

function options(
  overrides: Partial<ImportMediaOptions> & {
    routes?: Record<string, Route>;
  } = {},
) {
  const mapped = bakeryMapped();
  const { routes, ...rest } = overrides;
  const fetched = fakeFetch(routes ?? PICTURES);
  const memory = memoryStore();
  const opts: ImportMediaOptions = {
    organisationId: ORG,
    companyId: COMPANY,
    store: memory.store,
    limitBytes: 50 * 1024 * 1024,
    fetch: fetched.fetch,
    resolve: publicResolver,
    ai: null,
    spec: mapped.spec,
    pictures: mapped.pictures,
    logo: mapped.logo,
    unique,
    ...rest,
  };
  return {
    opts,
    calls: fetched.calls,
    files: memory.files,
    removed: memory.removed,
  };
}

/** The bakery's pictures with the source's alt text taken away. */
function withoutAlt(): { pictures: SectionPictures[]; logo: ScrapedImage } {
  const { pictures, logo } = bakeryMapped();
  return {
    pictures: pictures.map((p) => ({
      ...p,
      images: p.images.map((i) => ({ ...i, alt: "" })),
    })),
    logo: { ...logo!, alt: "" },
  };
}

const visualOf = (spec: SiteSpec, id: string) =>
  (
    spec.pages.flatMap((p) => p.sections).find((s) => s.id === id)!.content as {
      visual?: string;
    }
  ).visual;

describe("importScrapedMedia", () => {
  it("stores each picture under the organisation, adds it to the library and fills the hero, the about and the logo", async () => {
    const { opts, files, calls } = options();
    const result = await importScrapedMedia(opts);

    expect(siteSpecSchema.parse(result.spec)).toEqual(result.spec);
    expect(calls).toEqual([LOGO, LOAF, OVEN]);
    expect([...files.keys()]).toHaveLength(3);
    for (const [path, file] of files) {
      expect(path).toMatch(
        new RegExp(
          `^org/${ORG}/company/${COMPANY}/[0-9a-f-]+/[a-z0-9-]+\\.(png|jpg)$`,
        ),
      );
      expect(file.type).toMatch(/^image\/(png|jpeg)$/);
    }
    expect(result.spec.meta.logo).toBe("img_logo");
    expect(visualOf(result.spec, "sec_home_hero")).toBe("img_home_hero");
    expect(visualOf(result.spec, "sec_about_about")).toBe("img_about_about");

    const hero = result.spec.mediaLibrary.find((m) => m.id === "img_home_hero");
    expect(hero).toEqual({
      id: "img_home_hero",
      kind: "image",
      url: expect.stringMatching(
        new RegExp(
          `^${API}/storage/v1/object/public/media/org/${ORG}/company/${COMPANY}/.+\\.jpg$`,
        ),
      ),
      alt: "A sourdough loaf",
      width: 1600,
      height: 900,
      licenceNote: `Imported from source: ${LOAF}`,
    });
    expect(result.imported).toEqual([
      {
        id: "img_logo",
        src: LOGO,
        targets: [{ kind: "logo" }],
        altFrom: "source",
      },
      {
        id: "img_home_hero",
        src: LOAF,
        targets: [{ kind: "section", sectionId: "sec_home_hero" }],
        altFrom: "source",
      },
      {
        id: "img_about_about",
        src: OVEN,
        targets: [{ kind: "section", sectionId: "sec_about_about" }],
        altFrom: "source",
      },
    ]);
    expect(result.skipped).toEqual([]);
    expect(result.usage).toEqual({ inputTokens: 0, outputTokens: 0, calls: 0 });
  });

  it("asks the AI only for the pictures with no alt text, and names the logo after the site", async () => {
    const claude = createMockClaude([loadClaudeFixture("scrape-alt-bakery")]);
    const { opts } = options({
      ...withoutAlt(),
      ai: { client: claude, sleep: noSleep },
    });
    const result = await importScrapedMedia(opts);

    expect(claude.calls).toHaveLength(1);
    const prompt = String(claude.calls[0]!.messages[0]!.content);
    expect(prompt).toContain("Bread worth getting up for");
    expect(prompt).not.toContain(ORIGIN);
    expect(result.usage).toEqual({
      inputTokens: 410,
      outputTokens: 48,
      calls: 1,
    });
    const alt = (id: string) =>
      result.spec.mediaLibrary.find((m) => m.id === id)! as { alt: string };
    expect(alt("img_logo").alt).toBe("Fennel & Flour");
    expect(alt("img_home_hero").alt).toBe(
      "Fresh sourdough loaves and pastries on the bakery counter",
    );
    expect(alt("img_about_about").alt).toBe(
      "The bakery's oven in its small kitchen",
    );
    expect(result.imported.map((i) => i.altFrom)).toEqual([
      "site-name",
      "ai",
      "ai",
    ]);
  });

  it("falls back to the section's heading, says so and keeps the usage, when the AI fails", async () => {
    // Three invalid answers: the first call and its two repairs.
    const mock = createMockClaude([
      loadClaudeFixture("scrape-alt-bakery-invalid"),
      loadClaudeFixture("scrape-alt-bakery-invalid"),
      loadClaudeFixture("scrape-alt-bakery-invalid"),
    ]);
    const { opts } = options({
      ...withoutAlt(),
      ai: { client: mock, sleep: noSleep },
    });
    const result = await importScrapedMedia(opts);
    expect(result.usage).toEqual({
      inputTokens: 1200,
      outputTokens: 90,
      calls: 3,
    });
    const hero = result.spec.mediaLibrary.find(
      (m) => m.id === "img_home_hero",
    )!;
    expect(hero).toMatchObject({ alt: "Bread worth getting up for" });
    expect(result.imported.map((i) => i.altFrom)).toEqual([
      "site-name",
      "heading",
      "heading",
    ]);
    expect(result.warnings.join(" ")).toMatch(/alt text/i);
  });

  it("uses the heading, and says so, when no AI is set up", async () => {
    const { opts } = options({ ...withoutAlt(), ai: null });
    const result = await importScrapedMedia(opts);
    expect(result.imported.map((i) => i.altFrom)).toEqual([
      "site-name",
      "heading",
      "heading",
    ]);
    expect(result.warnings.join(" ")).toMatch(/alt text/i);
  });

  it("skips and reports a picture that fails, tries the section's next one, and keeps the spec valid", async () => {
    const mapped = bakeryMapped();
    const second = `${ORIGIN}/img/counter.png`;
    const pictures = mapped.pictures.map((p) =>
      p.sectionId === "sec_home_hero"
        ? { ...p, images: [...p.images, { src: second, alt: "The counter" }] }
        : p,
    );
    const { opts } = options({
      pictures,
      routes: {
        [LOGO]: { type: "image/svg+xml", body: svg() },
        [LOAF]: 404,
        [second]: { type: "image/png", body: png(800, 600) },
        [OVEN]: new TypeError("fetch failed"),
      },
    });
    const result = await importScrapedMedia(opts);
    expect(siteSpecSchema.parse(result.spec)).toEqual(result.spec);
    expect(result.skipped).toEqual([
      { src: LOGO, target: { kind: "logo" }, reason: "not-image" },
      {
        src: LOAF,
        target: { kind: "section", sectionId: "sec_home_hero" },
        reason: "http",
      },
      {
        src: OVEN,
        target: { kind: "section", sectionId: "sec_about_about" },
        reason: "network",
      },
    ]);
    expect(result.spec.meta.logo).toBeUndefined();
    expect(visualOf(result.spec, "sec_about_about")).toBeUndefined();
    expect(result.imported).toEqual([
      expect.objectContaining({ src: second, id: "img_home_hero" }),
    ]);
  });

  it("tries at most three pictures for one slot", async () => {
    const { spec } = bakeryMapped();
    const images = [1, 2, 3, 4, 5].map((n) => ({
      src: `${ORIGIN}/img/${n}.jpg`,
      alt: "",
    }));
    const { opts, calls } = options({
      spec,
      pictures: [{ sectionId: "sec_home_hero", images }],
      logo: null,
      routes: {},
    });
    const result = await importScrapedMedia(opts);
    expect(calls).toHaveLength(3);
    expect(result.skipped).toHaveLength(3);
  });

  it("fetches and stores a picture used by two slots once, and does not fetch a failed address again", async () => {
    const { spec } = bakeryMapped();
    const { opts, calls, files } = options({
      spec,
      pictures: [
        {
          sectionId: "sec_home_hero",
          images: [
            { src: `${ORIGIN}/bad.jpg`, alt: "" },
            { src: LOAF, alt: "A loaf" },
          ],
        },
        {
          sectionId: "sec_about_about",
          images: [
            { src: `${ORIGIN}/bad.jpg`, alt: "" },
            { src: LOAF, alt: "A loaf" },
          ],
        },
      ],
      logo: null,
    });
    const result = await importScrapedMedia(opts);
    expect(calls).toEqual([`${ORIGIN}/bad.jpg`, LOAF]);
    expect(files.size).toBe(1);
    expect(result.spec.mediaLibrary).toHaveLength(1);
    expect(visualOf(result.spec, "sec_about_about")).toBe("img_home_hero");
    expect(result.imported[0]!.targets).toHaveLength(2);
    expect(result.skipped).toHaveLength(1);
  });

  it("refuses a picture over the organisation's file limit, when storage is full, and when the store refuses it", async () => {
    const big = options({ limitBytes: 10 });
    expect(
      (await importScrapedMedia(big.opts)).skipped.map((s) => s.reason),
    ).toEqual(["too-large", "too-large", "too-large"]);

    const full = options({ store: memoryStore(FREE_STORAGE_BYTES - 10).store });
    expect(
      (await importScrapedMedia(full.opts)).skipped.map((s) => s.reason),
    ).toEqual(["storage-full", "storage-full", "storage-full"]);

    const refused = options({ store: memoryStore(0, true).store });
    const result = await importScrapedMedia(refused.opts);
    expect(result.skipped.map((s) => s.reason)).toEqual([
      "store-failed",
      "store-failed",
      "store-failed",
    ]);
    expect(result.spec.mediaLibrary).toEqual([]);
  });

  it("never fetches a picture at a private address, and lists it as unsafe (P7.8)", async () => {
    const inside = "http://10.0.0.9/img/logo.png";
    const { logo, pictures } = bakeryMapped();
    const { opts, calls } = options({
      logo: { ...logo!, src: inside },
      pictures,
    });
    const result = await importScrapedMedia(opts);
    expect(calls).not.toContain(inside);
    expect(result.skipped).toContainEqual(
      expect.objectContaining({ src: inside, reason: "unsafe-address" }),
    );

    const rebound = options({
      resolve: fakeResolver({ "fennel.example": ["127.0.0.1"] }).resolve,
    });
    const none = await importScrapedMedia(rebound.opts);
    expect(rebound.calls).toEqual([]);
    expect(new Set(none.skipped.map((s) => s.reason))).toEqual(
      new Set(["unsafe-address"]),
    );
  });

  it("stops fetching when its time budget is spent, and reports the rest", async () => {
    let clock = 0;
    const slow = fakeFetch(PICTURES);
    const { opts } = options({
      now: () => clock,
      fetch: (async (input: string | URL | Request) => {
        clock += DEFAULT_IMPORT_TIME_BUDGET_MS;
        return slow.fetch(input);
      }) as typeof globalThis.fetch,
    });
    const result = await importScrapedMedia(opts);
    expect(slow.calls).toEqual([LOGO]);
    expect(result.imported.map((i) => i.src)).toEqual([LOGO]);
    expect(result.skipped.map((s) => s.reason)).toEqual([
      "time-budget",
      "time-budget",
    ]);
  });

  it("does nothing for a site with no pictures", async () => {
    const { spec } = bakeryMapped();
    const { opts, calls } = options({ spec, pictures: [], logo: null });
    const result = await importScrapedMedia(opts);
    expect(result.spec).toEqual(spec);
    expect(calls).toEqual([]);
  });
});

// P7.7: files stored by an import that does not end in a saved site are
// removed again, so they do not use the organisation's storage unseen.
describe("importScrapedMedia: a gallery (P8.6c)", () => {
  const ROOM = `${STUDIO}/img/room.jpg`;
  const CLASS = `${STUDIO}/img/class.jpg`;
  const TEA = `${STUDIO}/img/tea.jpg`;

  it("stores every gallery picture into the gallery, in order, and skips one that fails", async () => {
    const mapped = studioMapped();
    const { opts, calls } = options({
      spec: mapped.spec,
      pictures: mapped.pictures,
      logo: mapped.logo,
      routes: {
        [ROOM]: { type: "image/jpeg", body: jpeg(1200, 800) },
        [CLASS]: 404,
        [TEA]: { type: "image/jpeg", body: jpeg(800, 800) },
      },
    });
    const result = await importScrapedMedia(opts);
    expect(calls).toEqual([ROOM, CLASS, TEA]);
    expect(result.spec.galleries[0]?.items.map((i) => i.mediaId)).toEqual([
      "img_gallery_gallery",
      "img_gallery_gallery_2",
    ]);
    const tea = result.spec.mediaLibrary.find(
      (m) => m.id === "img_gallery_gallery_2",
    );
    // No alt text in the source and no AI: the gallery's heading.
    expect(tea?.kind === "image" && tea.alt).toBe(
      "The studio through the year",
    );
    expect(result.skipped).toEqual([
      {
        src: CLASS,
        target: { kind: "gallery", sectionId: "sec_gallery_gallery" },
        reason: expect.any(String),
      },
    ]);
    expect(siteSpecSchema.safeParse(result.spec).success).toBe(true);
  });

  it("leaves the gallery out when none of its pictures could be stored", async () => {
    const mapped = studioMapped();
    const { opts } = options({
      spec: mapped.spec,
      pictures: mapped.pictures,
      logo: mapped.logo,
      routes: {},
    });
    const result = await importScrapedMedia(opts);
    expect(result.spec.galleries).toEqual([]);
    expect(
      result.spec.pages
        .flatMap((p) => p.sections)
        .some((s) => s.type === "gallery"),
    ).toBe(false);
  });
});

describe("importScrapedMedia: what it stored", () => {
  it("returns the paths it wrote, so a failed save can remove them", async () => {
    const { opts, files } = options();
    const result = await importScrapedMedia(opts);
    expect(result.stored).toHaveLength(3);
    expect(new Set(result.stored)).toEqual(new Set(files.keys()));
  });

  it("stores nothing and returns no paths when there is nothing to import", async () => {
    const { opts } = options({ pictures: [], logo: null });
    expect((await importScrapedMedia(opts)).stored).toEqual([]);
  });

  it("removes what it stored when it throws part-way, then throws the same error", async () => {
    let made = 0;
    const boom = new Error("no more folder names");
    const { opts, files, removed } = options({
      unique: () => {
        made += 1;
        if (made === 2) throw boom;
        return `00000000-0000-4000-8000-${String(made).padStart(12, "0")}`;
      },
    });
    await expect(importScrapedMedia(opts)).rejects.toBe(boom);
    expect(removed).toHaveLength(1);
    expect(removed[0]).toHaveLength(1);
    expect(files.size).toBe(0);
  });
});

describe("discardImportedMedia", () => {
  it("removes every file of an import and says which", async () => {
    const { opts, files } = options();
    const result = await importScrapedMedia(opts);
    const outcome = await discardImportedMedia(opts.store, result.stored);
    expect(new Set(outcome.removed)).toEqual(new Set(result.stored));
    expect(outcome.left).toEqual([]);
    expect(files.size).toBe(0);
  });

  it("makes no call for no files", async () => {
    const { store, removed } = memoryStore();
    expect(await discardImportedMedia(store, [])).toEqual({
      removed: [],
      left: [],
    });
    expect(removed).toEqual([]);
  });

  it("never throws: files the store could not remove are listed as left", async () => {
    const { store } = memoryStore();
    const failing: MediaStore = {
      ...store,
      remove: async () => {
        throw new Error("storage is down");
      },
    };
    const paths = [`org/${ORG}/a/one.png`, `org/${ORG}/b/two.png`];
    expect(await discardImportedMedia(failing, paths)).toEqual({
      removed: [],
      left: paths,
    });
  });

  it("lists as left the files the store did not remove (refused by its policies)", async () => {
    const { store } = memoryStore();
    const partial: MediaStore = {
      ...store,
      remove: async (paths) => paths.slice(0, 1),
    };
    const paths = [`org/${ORG}/a/one.png`, `org/${ORG}/b/two.png`];
    expect(await discardImportedMedia(partial, paths)).toEqual({
      removed: [paths[0]],
      left: [paths[1]],
    });
  });
});

describe("supabaseMediaStore", () => {
  function fakeDb() {
    const uploads: {
      path: string;
      type: string | undefined;
      upsert: boolean | undefined;
    }[] = [];
    const removals: string[][] = [];
    const db = {
      storage: {
        from: (bucket: string) => {
          expect(bucket).toBe("media");
          return {
            upload: async (
              path: string,
              _body: unknown,
              opts?: { contentType?: string; upsert?: boolean },
            ) => {
              uploads.push({
                path,
                type: opts?.contentType,
                upsert: opts?.upsert,
              });
              return { data: { path }, error: null };
            },
            list: async () => ({ data: [], error: null }),
            remove: async (paths: string[]) => {
              removals.push([...paths]);
              return { data: paths.map((name) => ({ name })), error: null };
            },
          };
        },
      },
    };
    return { db: db as never, uploads, removals };
  }

  it("writes inside the organisation only, never over an existing file", async () => {
    const { db, uploads } = fakeDb();
    const store = supabaseMediaStore(db, ORG, COMPANY, `${API}/`, db);
    expect(
      await store.put(
        `org/${ORG}/company/${COMPANY}/u/a.png`,
        png(1, 1),
        "image/png",
      ),
    ).toBe(true);
    expect(uploads).toEqual([
      {
        path: `org/${ORG}/company/${COMPANY}/u/a.png`,
        type: "image/png",
        upsert: false,
      },
    ]);
    const other = "99999999-2222-4333-8444-555555555555";
    expect(
      await store.put(
        `org/${other}/company/${COMPANY}/u/a.png`,
        png(1, 1),
        "image/png",
      ),
    ).toBe(false);
    expect(await store.put("loose.png", png(1, 1), "image/png")).toBe(false);
    expect(uploads).toHaveLength(1);
    expect(store.publicUrl(`org/${ORG}/company/${COMPANY}/u/a.png`)).toBe(
      `${API}/storage/v1/object/public/media/org/${ORG}/company/${COMPANY}/u/a.png`,
    );
  });

  it("removes inside the organisation only, and says which files went", async () => {
    const { db, removals } = fakeDb();
    const store = supabaseMediaStore(db, ORG, COMPANY, `${API}/`, db);
    const other = "99999999-2222-4333-8444-555555555555";
    const removed = await store.remove([
      `org/${ORG}/company/${COMPANY}/u/a.png`,
      `org/${other}/company/${COMPANY}/u/a.png`,
      "loose.png",
    ]);
    expect(removals).toEqual([[`org/${ORG}/company/${COMPANY}/u/a.png`]]);
    expect(removed).toEqual([`org/${ORG}/company/${COMPANY}/u/a.png`]);
    expect(
      await store.remove([`org/${other}/company/${COMPANY}/u/a.png`]),
    ).toEqual([]);
    expect(removals).toHaveLength(1);
  });
});

describe("supabaseMediaStore and companies (X.3c)", () => {
  const calls: string[] = [];
  const db = {
    storage: {
      from: () => ({
        upload: async (path: string) => {
          calls.push(path);
          return { data: { path }, error: null };
        },
        remove: async (paths: string[]) => {
          calls.push(...paths);
          return { data: paths.map((name) => ({ name })), error: null };
        },
      }),
    },
  } as unknown as Parameters<typeof supabaseMediaStore>[0];
  const store = supabaseMediaStore(db, ORG, COMPANY, API, db);
  const elsewhere = [
    `org/${ORG}/company/88888888-2222-4333-8444-555555555555/u/a.png`,
    `org/${ORG}/u/a.png`,
  ];

  it.each(elsewhere)("does not write %s", async (path) => {
    expect(await store.put(path, png(1, 1), "image/png")).toBe(false);
    expect(calls).toEqual([]);
  });

  it("does not remove another company's file or a file from before X.3c", async () => {
    expect(await store.remove(elsewhere)).toEqual([]);
    expect(calls).toEqual([]);
  });
});
