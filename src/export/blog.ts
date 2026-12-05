import {
  BODY_MEDIA_SCHEME,
  migrateSpec,
  type BlogPost,
  type SiteSpec,
} from "@/spec";
import { exportMedia, mediaPathsOf } from "./media";
import { DATA_FOLDER } from "./spec-json";
import type { ExportFile } from "./static-site";

/**
 * The blog in the package's data folder (P9.4): one Markdown file per post,
 * for a static site generator or another blog, and the whole blog as one
 * JSON and one CSV file, for an import. Every post is written, drafts too:
 * the data folder is never published, and a draft is the client's work.
 */

/** Where the posts' Markdown files are: `data/blog/<slug>.md`. */
export const BLOG_FOLDER = `${DATA_FOLDER}/blog`;

/** The blog as stored (`posts` and `settings`), for a re-import. */
export const BLOG_JSON_PATH = `${DATA_FOLDER}/blog.json`;

/** One row per post, for a spreadsheet or a blog's CSV import. */
export const BLOG_CSV_PATH = `${DATA_FOLDER}/blog.csv`;

/** The CSV's columns, in order (the header row). */
export const BLOG_CSV_COLUMNS = [
  "id",
  "slug",
  "title",
  "date",
  "author",
  "category",
  "tags",
  "excerpt",
  "cover",
  "status",
  "body",
] as const;

/**
 * A post's Markdown file. Post slugs are lowercase and unique (schema), so
 * no two names clash, even on a file system that ignores case.
 */
export function postMarkdownPath(slug: string): string {
  return `${BLOG_FOLDER}/${slug}.md`;
}

/**
 * A frontmatter value: JSON, which is YAML 1.2 (a JSON superset), so every
 * string is double-quoted and no YAML special character (`:`, `#`, `---`, a
 * leading `@` or `*`) or date changes its meaning. The characters YAML reads
 * as line breaks or does not allow raw (DEL, C1 controls, U+2028, U+2029)
 * are written as `\u` escapes, which JSON and YAML read the same way.
 */
const yamlValue = (value: unknown): string =>
  JSON.stringify(value).replace(
    /[\u007f-\u009f\u2028\u2029\ufffe\uffff]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

/** A library alt as Markdown image text: brackets and backslashes escaped, one line. */
const markdownAlt = (alt: string): string =>
  alt.replace(/[\\[\]]/g, "\\$&").replace(/\r\n|\r|\n/g, " ");

/** The body's pictures, as `bodyMediaIds` finds them. */
const BODY_PICTURE = /!\[[^\]]*\]\(media:([^)\s]+)\)/g;

/**
 * How the Markdown and the CSV name a library image: its copied file in the
 * site folder (`media/img_pizza.jpg`, from `exportMedia`), or, when it is not
 * in the package (a draft's media, an unknown id), its stored `media:<id>`.
 */
function mediaNamer(spec: SiteSpec) {
  const paths = mediaPathsOf(exportMedia(spec));
  const images = new Map(
    spec.mediaLibrary.flatMap((item) =>
      item.kind === "image" ? [[item.id, item] as const] : [],
    ),
  );
  const fileOf = (id: string) => {
    const item = images.get(id);
    const path = item ? paths[item.url] : undefined;
    return item && path ? { path, alt: item.alt } : undefined;
  };
  return {
    cover: (id: string) => fileOf(id)?.path ?? `${BODY_MEDIA_SCHEME}${id}`,
    /** A copied picture becomes `![<library alt>](<file>)`; any other is left as written. */
    body: (body: string) =>
      body.replace(BODY_PICTURE, (whole, id: string) => {
        const file = fileOf(id);
        return file ? `![${markdownAlt(file.alt)}](${file.path})` : whole;
      }),
  };
}

type Namer = ReturnType<typeof mediaNamer>;

/**
 * A post's file: frontmatter (`id`, `slug`, `title`, `date`, `author`,
 * `category` when set, `tags`, `excerpt`, `cover` when set, `status`, and
 * `draft`, the flag static site generators read), a blank line, the body as
 * stored with its pictures named as above, and a final newline.
 */
function postMarkdown(post: BlogPost, names: Namer): string {
  const front: [string, unknown][] = [
    ["id", post.id],
    ["slug", post.slug],
    ["title", post.title],
    ["date", post.date],
    ["author", post.author],
    ...(post.category !== undefined
      ? [["category", post.category] as [string, unknown]]
      : []),
    ["tags", post.tags],
    ["excerpt", post.excerpt],
    ...(post.cover !== undefined
      ? [["cover", names.cover(post.cover)] as [string, unknown]]
      : []),
    ["status", post.status],
    ["draft", post.status === "draft"],
  ];
  const lines = front.map(([key, value]) => `${key}: ${yamlValue(value)}`);
  return `---\n${lines.join("\n")}\n---\n\n${names.body(post.body)}\n`;
}

/**
 * A CSV cell (RFC 4180): always quoted, `"` doubled; line breaks stay inside
 * the quotes. A value starting with `=`, `+`, `-`, `@`, a tab or a carriage
 * return gets a leading `'`, so a spreadsheet shows it as text instead of
 * running it as a formula (OWASP's CSV injection advice). The JSON and the
 * Markdown keep the exact text.
 */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

const csvRow = (cells: readonly string[]) =>
  `${cells.map(csvCell).join(",")}\r\n`;

function postRow(post: BlogPost, names: Namer): string[] {
  return [
    post.id,
    post.slug,
    post.title,
    post.date,
    post.author,
    post.category ?? "",
    post.tags.join(", "),
    post.excerpt,
    post.cover !== undefined ? names.cover(post.cover) : "",
    post.status,
    names.body(post.body),
  ];
}

/**
 * The blog's data files (P9.4), pure and deterministic: each post's Markdown
 * (in stored order), then `blog.json` (the blog as stored, pretty-printed
 * with a final newline, as `spec.json`) and `blog.csv` (a header row, then a
 * row per post; CRLF line ends). A site with no posts writes the JSON and the
 * CSV header only. `input` goes through `migrateSpec`.
 */
export function exportBlogFiles(input: unknown): ExportFile[] {
  const spec = migrateSpec(input);
  const names = mediaNamer(spec);
  const { posts } = spec.blog;
  return [
    ...posts.map((post) => ({
      path: postMarkdownPath(post.slug),
      contents: postMarkdown(post, names),
    })),
    {
      path: BLOG_JSON_PATH,
      contents: `${JSON.stringify(spec.blog, null, 2)}\n`,
    },
    {
      path: BLOG_CSV_PATH,
      contents: [
        csvRow(BLOG_CSV_COLUMNS),
        ...posts.map((post) => csvRow(postRow(post, names))),
      ].join(""),
    },
  ];
}
