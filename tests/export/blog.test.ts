import { describe, expect, it } from "vitest";
import { loadVariants } from "@/app/(site)/dev/site/variants";
import {
  BLOG_CSV_COLUMNS,
  BLOG_CSV_PATH,
  BLOG_JSON_PATH,
  exportBlogFiles,
  postMarkdownPath,
} from "@/export/blog";
import { exportMedia, packageSize, type MediaFetcher } from "@/export/media";
import { buildExportPackage } from "@/export/package";
import { exportRedirectFiles } from "@/export/redirects";
import { exportSpecFiles } from "@/export/spec-json";
import { readSectionCss } from "@/renderer/section-css";
import {
  FIRST_PARTY_DOMAINS,
  specBlocks,
  type BlogPost,
  type SiteSpec,
} from "@/spec";
import { editedSpec, fixtureSpec } from "../renderer/helpers";
import { mockFontFetcher } from "../helpers/font-fetcher";
import type { Json } from "../spec/helpers";

const postsOf = (raw: Json) => (raw.blog as { posts: Json[] }).posts;
const libraryOf = (raw: Json) => raw.mediaLibrary as Json[];

const sectionCss = readSectionCss();
const fetcher: MediaFetcher = { fetch: async () => new Uint8Array(7) };

type Files = { path: string; contents: string }[];

const fileAt = (files: Files, path: string) => {
  const file = files.find((f) => f.path === path);
  if (!file) throw new Error(`no ${path}`);
  return file.contents;
};

/**
 * A post file: `---`, one `key: <value>` line per field, `---`, a blank line,
 * the body, a final newline. Every value is JSON, which is YAML 1.2 (a JSON
 * superset), so reading each value with `JSON.parse` proves it is valid YAML
 * that means exactly the stored value, whatever characters it holds.
 */
function parseMarkdown(text: string): {
  front: Record<string, unknown>;
  keys: string[];
  body: string;
} {
  expect(text.startsWith("---\n")).toBe(true);
  const end = text.indexOf("\n---\n", 3);
  expect(end).toBeGreaterThan(0);
  const lines = text.slice(4, end).split("\n");
  const front: Record<string, unknown> = {};
  const keys: string[] = [];
  for (const line of lines) {
    const match = /^([a-z]+): (.*)$/.exec(line);
    if (!match) throw new Error(`not a frontmatter line: ${line}`);
    keys.push(match[1]!);
    front[match[1]!] = JSON.parse(match[2]!);
  }
  const rest = text.slice(end + "\n---\n".length);
  expect(rest.startsWith("\n")).toBe(true);
  expect(rest.endsWith("\n")).toBe(true);
  return { front, keys, body: rest.slice(1, -1) };
}

/** RFC 4180: CRLF between records, `"` around a field, `""` for a quote in it. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;
  while (i < text.length) {
    expect(text[i]).toBe('"'); // every field is quoted
    let value = "";
    i++;
    for (;;) {
      if (i >= text.length) throw new Error("unclosed quote");
      if (text[i] === '"') {
        if (text[i + 1] === '"') {
          value += '"';
          i += 2;
          continue;
        }
        i++;
        break;
      }
      value += text[i++];
    }
    row.push(value);
    if (text[i] === ",") {
      i++;
    } else {
      expect(text.slice(i, i + 2)).toBe("\r\n");
      i += 2;
      rows.push(row);
      row = [];
    }
  }
  return rows;
}

/** The restaurant, with pictures in two bodies and a draft whose media is not copied. */
const withPictures = () =>
  editedSpec("valid-restaurant", (raw) => {
    const library = libraryOf(raw);
    library.push({
      id: "img_draft_only",
      kind: "image",
      url: "https://images.casalumi.example/draft-only.jpg",
      alt: "A [bracketed] alt\nover two lines",
      width: 800,
      height: 600,
    });
    const posts = postsOf(raw);
    posts[0]!.body =
      "Intro.\n\n![](media:img_pizza)\n\nAnd ![old alt](media:img_pizza) again, ![](media:img_nowhere), ![](https://elsewhere.example/a.jpg).";
    posts[2]!.cover = "img_draft_only";
    posts[2]!.body = "![](media:img_draft_only)";
  });

/** The restaurant's first post with every awkward character in its fields. */
const tricky = () =>
  editedSpec("valid-restaurant", (raw) => {
    const post = postsOf(raw)[0]!;
    post.title = 'Café: "quotes", # hash\n--- & *star* {x} [y] \\ back';
    post.author = "@chef";
    post.excerpt = '=HYPERLINK("https://evil.example")\u2028next\u0085\u007f';
    post.tags = ["-1", "+2", "a, b", 'say "hi"', "\tindent", "\rreturn"];
    post.body = '- a list\r\n- "quoted", item\n\n---\n\nnot frontmatter\n';
  });

const sites: [string, () => SiteSpec][] = [
  ["valid-studio (no posts)", () => fixtureSpec("valid-studio")],
  ["valid-restaurant", () => fixtureSpec("valid-restaurant")],
  ["variants (blog)", loadVariants],
  ["restaurant with pictures", withPictures],
  ["restaurant with awkward text", tricky],
];

const mdOf = (spec: SiteSpec, post: BlogPost) =>
  parseMarkdown(fileAt(exportBlogFiles(spec), postMarkdownPath(post.slug)));

describe("exportBlogFiles: the blog as Markdown, JSON and CSV", () => {
  it("writes under data/, one Markdown file per post, then the JSON and CSV", () => {
    expect(BLOG_JSON_PATH).toBe("data/blog.json");
    expect(BLOG_CSV_PATH).toBe("data/blog.csv");
    expect(postMarkdownPath("we-moved")).toBe("data/blog/we-moved.md");
    expect(exportBlogFiles(loadVariants()).map((f) => f.path)).toEqual([
      "data/blog/a-rebrand-in-three-stages.md",
      "data/blog/we-moved.md",
      "data/blog/christmas-hours.md",
      BLOG_JSON_PATH,
      BLOG_CSV_PATH,
    ]);
  });

  it("a site with no posts: no Markdown, an empty list and a header row", () => {
    const files = exportBlogFiles(fixtureSpec("valid-studio"));
    expect(files.map((f) => f.path)).toEqual([BLOG_JSON_PATH, BLOG_CSV_PATH]);
    expect(JSON.parse(fileAt(files, BLOG_JSON_PATH))).toEqual({
      posts: [],
      settings: fixtureSpec("valid-studio").blog.settings,
    });
    expect(parseCsv(fileAt(files, BLOG_CSV_PATH))).toEqual([
      [...BLOG_CSV_COLUMNS],
    ]);
  });

  it.each(sites)(
    "%s: every post's frontmatter reads back as its fields",
    (_, load) => {
      const spec = load();
      for (const post of spec.blog.posts) {
        const { front, keys } = mdOf(spec, post);
        expect(front.id).toBe(post.id);
        expect(front.slug).toBe(post.slug);
        expect(front.title).toBe(post.title);
        expect(front.date).toBe(post.date);
        expect(front.author).toBe(post.author);
        expect(front.tags).toEqual(post.tags);
        expect(front.excerpt).toBe(post.excerpt);
        expect(front.status).toBe(post.status);
        expect(front.draft).toBe(post.status === "draft");
        expect("category" in front).toBe(post.category !== undefined);
        if (post.category) expect(front.category).toBe(post.category);
        expect("cover" in front).toBe(post.cover !== undefined);
        expect(new Set(keys).size).toBe(keys.length);
      }
    },
  );

  it("quotes every value, so YAML special characters and dates stay text", () => {
    const spec = tricky();
    const text = fileAt(
      exportBlogFiles(spec),
      postMarkdownPath(spec.blog.posts[0]!.slug),
    );
    const front = text.slice(0, text.indexOf("\n---\n", 3));
    expect(front).toContain('date: "2026-');
    // Characters YAML treats as line breaks or forbids raw are escaped.
    expect(front).not.toMatch(/[\u0085\u2028\u2029\u007f]/);
    expect(front).toContain("\\u2028");
    expect(front).toContain("\\u0085");
    expect(front).toContain("\\u007f");
    // The title's newline and `---` never end the frontmatter early.
    expect(front.split("\n").every((l) => /^(---|[a-z]+: )/.test(l))).toBe(
      true,
    );
  });

  it.each(sites)(
    "%s: the body is kept as written, pictures aside",
    (_, load) => {
      const spec = load();
      for (const post of spec.blog.posts)
        if (!post.body.includes("media:"))
          expect(mdOf(spec, post).body).toBe(post.body);
    },
  );

  it("a picture of a copied image points at its file in the site folder, with the library's alt", () => {
    const spec = withPictures();
    const post = spec.blog.posts[0]!;
    const pizza = exportMedia(spec).find((m) => m.mediaId === "img_pizza");
    expect(pizza?.path).toBe("media/img_pizza.jpg");
    expect(mdOf(spec, post).body).toBe(
      "Intro.\n\n![A margherita pizza on a wooden board](media/img_pizza.jpg)\n\nAnd ![A margherita pizza on a wooden board](media/img_pizza.jpg) again, ![](media:img_nowhere), ![](https://elsewhere.example/a.jpg).",
    );
  });

  it("a cover that was copied is its file in the site folder", () => {
    const spec = fixtureSpec("valid-restaurant");
    const post = spec.blog.posts.find((p) => p.cover === "img_blog_cover")!;
    expect(mdOf(spec, post).front.cover).toBe("media/img_blog_cover.jpg");
  });

  it("media not in the package (a draft's) keeps its stored media: address", () => {
    const spec = withPictures();
    const draft = spec.blog.posts[2]!;
    expect(draft.status).toBe("draft");
    expect(exportMedia(spec).map((m) => m.mediaId)).not.toContain(
      "img_draft_only",
    );
    const { front, body } = mdOf(spec, draft);
    expect(front.cover).toBe("media:img_draft_only");
    expect(body).toBe("![](media:img_draft_only)");
  });

  it("escapes brackets and line breaks of a library alt", () => {
    const spec = editedSpec("valid-restaurant", (raw) => {
      const pizza = libraryOf(raw).find((m) => m.id === "img_pizza")!;
      pizza.alt = "A [big]\npizza \\ here";
      postsOf(raw)[0]!.body = "![](media:img_pizza)";
    });
    expect(mdOf(spec, spec.blog.posts[0]!).body).toBe(
      "![A \\[big\\] pizza \\\\ here](media/img_pizza.jpg)",
    );
  });

  it.each(sites)(
    "%s: the JSON is the blog as stored and parses with its schema",
    (_, load) => {
      const spec = load();
      const json = fileAt(exportBlogFiles(spec), BLOG_JSON_PATH);
      expect(json).toBe(`${JSON.stringify(spec.blog, null, 2)}\n`);
      expect(specBlocks.blog.parse(JSON.parse(json))).toEqual(spec.blog);
    },
  );

  it.each(sites)(
    "%s: the CSV round-trips every post, one row each",
    (_, load) => {
      const spec = load();
      const files = exportBlogFiles(spec);
      const rows = parseCsv(fileAt(files, BLOG_CSV_PATH));
      expect(rows[0]).toEqual([...BLOG_CSV_COLUMNS]);
      expect(rows).toHaveLength(spec.blog.posts.length + 1);
      const unguard = (cell: string) =>
        /^'[=+\-@\t\r]/.test(cell) ? cell.slice(1) : cell;
      spec.blog.posts.forEach((post, i) => {
        const row = Object.fromEntries(
          BLOG_CSV_COLUMNS.map((c, j) => [c, unguard(rows[i + 1]![j]!)]),
        );
        const md = mdOf(spec, post);
        expect(row).toEqual({
          id: post.id,
          slug: post.slug,
          title: post.title,
          date: post.date,
          author: post.author,
          category: post.category ?? "",
          tags: post.tags.join(", "),
          excerpt: post.excerpt,
          cover: (md.front.cover as string | undefined) ?? "",
          status: post.status,
          body: md.body,
        });
      });
    },
  );

  it("guards cells a spreadsheet would run as a formula", () => {
    const spec = tricky();
    const rows = parseCsv(fileAt(exportBlogFiles(spec), BLOG_CSV_PATH));
    const row = rows[1]!;
    const cell = (c: (typeof BLOG_CSV_COLUMNS)[number]) =>
      row[BLOG_CSV_COLUMNS.indexOf(c)]!;
    expect(cell("author")).toBe("'@chef");
    expect(cell("excerpt").startsWith("'=HYPERLINK(")).toBe(true);
    expect(cell("tags")).toBe('\'-1, +2, a, b, say "hi", \tindent, \rreturn');
    expect(cell("body")).toBe(
      '\'- a list\r\n- "quoted", item\n\n---\n\nnot frontmatter\n',
    );
    expect(cell("title").startsWith("Café")).toBe(true);
    // A safe cell is unchanged; no cell starts with an unguarded trigger.
    for (const r of rows.slice(1))
      for (const c of r) expect(c).not.toMatch(/^[=+\-@\t\r]/);
  });

  it.each(sites)("%s: the same bytes every time", (_, load) => {
    expect(exportBlogFiles(load())).toEqual(exportBlogFiles(load()));
  });

  it.each(sites)("%s: adds none of our domains", (_, load) => {
    const spec = load();
    const input = JSON.stringify(spec);
    for (const file of exportBlogFiles(spec))
      for (const domain of FIRST_PARTY_DOMAINS)
        if (!input.includes(domain))
          expect(file.contents, file.path).not.toContain(domain);
  });
});

describe("buildExportPackage with the blog", () => {
  it.each(sites)(
    "%s: the blog files follow the spec files in data, counted in totalBytes",
    async (_, load) => {
      const spec = load();
      const pkg = await buildExportPackage(spec, {
        sectionCss,
        fetcher,
        fontFetcher: mockFontFetcher(),
      });
      // The redirect map follows them (P9.5, redirects.test.ts).
      expect(pkg.data).toEqual([
        ...exportSpecFiles(spec),
        ...exportBlogFiles(spec),
        ...exportRedirectFiles(spec).data,
      ]);
      expect(pkg.files.map((f) => f.path)).not.toContain(BLOG_JSON_PATH);
      expect(pkg.totalBytes).toBe(
        packageSize(
          [...pkg.files, ...pkg.data, pkg.readme],
          [...pkg.media, ...pkg.fonts],
        ),
      );
    },
  );
});
