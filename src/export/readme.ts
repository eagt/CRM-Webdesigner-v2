import {
  CURATED_FONT_LICENSE,
  isCuratedFamily,
  migrateSpec,
  type SiteSpec,
} from "@/spec";
import { BLOG_CSV_PATH, BLOG_FOLDER, BLOG_JSON_PATH } from "./blog";
import { formsReadmeText, type ExportForm } from "./forms";
import { exportFontFolder, usedFonts } from "./fonts";
import { exportMedia, MEDIA_FOLDER, usedMediaIds } from "./media";
import {
  HTACCESS_PATH,
  NETLIFY_REDIRECTS_PATH,
  REDIRECTS_CSV_PATH,
  VERCEL_JSON_PATH,
} from "./redirects";
import {
  DATA_FOLDER,
  MEDIA_FILES_JSON_PATH,
  SPEC_JSON_PATH,
} from "./spec-json";
import type { ExportFile } from "./static-site";

/** The README's path from the package root, beside the site and data folders. */
export const README_PATH = "README.md";

/**
 * The folder the zip (P9.8) puts the site in: `files` and `media`, whose paths
 * start at the site folder. The README names it, so P9.8 must use it.
 */
export const SITE_FOLDER = "site";

/** What the README describes: the package's built parts (P9.1 to P9.6). */
export interface ReadmeParts {
  /** Site files (paths from the site folder): pages, stylesheet, redirect files. */
  files: readonly ExportFile[];
  /** Data files (paths from the package root). */
  data: readonly ExportFile[];
  /** The checked forms (P9.6). */
  forms: readonly ExportForm[];
}

/**
 * Text from the spec as plain Markdown text: line breaks become spaces, and
 * every character that could start markup (a link, emphasis, a table cell,
 * HTML, code) gets a backslash, so a name or note shows as written.
 */
export function markdownText(text: string): string {
  return text
    .replace(/[\r\n\u2028\u2029]+/g, " ")
    .replace(/[\\`*_[\]<>|#&!]/g, (c) => `\\${c}`);
}

const code = (path: string) => `\`${path}\``;
const site = (path: string) => code(`${SITE_FOLDER}/${path}`);

/** A paragraph list joined into sections: one blank line between blocks, one newline at the end. */
const blocks = (...parts: (string | false | undefined)[]) =>
  `${parts
    .filter((p): p is string => typeof p === "string" && p !== "")
    .map((p) => p.replace(/\n+$/, ""))
    .join("\n\n")}\n`;

const DATA_DESCRIPTIONS: Record<string, string> = {
  [SPEC_JSON_PATH]:
    "the whole site as data (pages, sections, text, settings, blog), including drafts, hidden sections and questionnaire answers. It can be imported again.",
  [MEDIA_FILES_JSON_PATH]:
    "which file in the site's `media/` folder holds which picture or video, and where it was stored.",
  [BLOG_JSON_PATH]: "the blog's posts and settings, as data.",
  [BLOG_CSV_PATH]:
    "the blog's posts as a table, for a spreadsheet or an import.",
  [REDIRECTS_CSV_PATH]:
    "the redirects (old address, new address, status), for a host that reads none of the redirect files.",
};

function packageSection(spec: SiteSpec, parts: ReadmeParts): string {
  const dataLines: string[] = [];
  let blogFolder = false;
  for (const { path } of parts.data) {
    if (path.startsWith(`${BLOG_FOLDER}/`)) {
      if (!blogFolder)
        dataLines.push(
          `  - ${code(`${BLOG_FOLDER}/`)}: one Markdown file per blog post.`,
        );
      blogFolder = true;
      continue;
    }
    const description = DATA_DESCRIPTIONS[path];
    dataLines.push(`  - ${code(path)}${description ? `: ${description}` : ""}`);
  }
  const hasMedia = exportMedia(spec).length > 0;
  const pageCount = parts.files.filter((f) => f.path.endsWith(".html")).length;
  return blocks(
    "## What is in this package",
    [
      `- ${code(`${SITE_FOLDER}/`)}: the website. Every page is an \`index.html\` file in its own folder (${pageCount} page file${pageCount === 1 ? "" : "s"}), with one stylesheet, \`site.css\`${hasMedia ? ", and the pictures and videos in `media/`" : ""}. This is the folder you upload to a host.`,
      `- ${code(`${DATA_FOLDER}/`)}: the site's content as data, for your records or to move it to another system. **Never upload this folder to a host**: it holds drafts, hidden sections and the answers given when the site was set up, which were never meant to be public.`,
      ...dataLines,
      `- ${code(README_PATH)}: this file.`,
    ].join("\n"),
  );
}

function hostingSection(): string {
  return blocks(
    "## Putting the site online",
    `The site is plain HTML and CSS. It needs no server code and no database, so any host that serves static files works (for example Netlify, Cloudflare Pages, Vercel, GitHub Pages, or a web host running Apache).`,
    [
      `1. Make a new site at the host.`,
      `2. Upload the **contents** of the ${code(`${SITE_FOLDER}/`)} folder, so that \`index.html\` sits at the top, not inside a \`${SITE_FOLDER}\` folder. Most hosts let you drag the folder in, or connect a Git repository that holds it.`,
      `3. Open the address the host gives you and check the pages, pictures and forms.`,
      `4. Connect your domain (see "Moving the domain" below).`,
    ].join("\n"),
    `Serve the site from the root of the domain (\`https://example.com/\`), not from a sub-folder (\`https://example.com/shop/\`): the redirects and the social image addresses assume the root.`,
  );
}

const HOSTS: [file: string, hosts: string][] = [
  [NETLIFY_REDIRECTS_PATH, "Netlify and Cloudflare Pages"],
  [VERCEL_JSON_PATH, "Vercel"],
  [
    HTACCESS_PATH,
    "Apache web servers with `mod_rewrite` turned on (most shared web hosts)",
  ],
];

function redirectsSection(parts: ReadmeParts): string | undefined {
  const written = new Set(parts.files.map((f) => f.path));
  const hasCsv = parts.data.some((f) => f.path === REDIRECTS_CSV_PATH);
  if (!hasCsv) return undefined;
  const rows = HOSTS.filter(([file]) => written.has(file)).map(
    ([file, hosts]) => `| ${site(file)} | ${hosts} |`,
  );
  return blocks(
    "## Redirects",
    `Some old addresses send visitors on to new ones (status 301, so search engines move their listing too). The rules are written in the format of the common hosts. Each host reads its own file and ignores the others, so you can leave them all in place.`,
    ["| File | Read by |", "| --- | --- |", ...rows].join("\n"),
    `The rules only work when the site is served from the root of the domain. A file whose name starts with a dot (\`.htaccess\`) is hidden on many computers: make sure it is uploaded.`,
    `On any other host, add the rules by hand in its own redirect settings. They are listed in ${code(REDIRECTS_CSV_PATH)} (old address, new address, status), one per line.`,
  );
}

function hasSocialImage(spec: SiteSpec): boolean {
  return (
    spec.meta.seo.ogImage !== undefined ||
    spec.pages.some((p) => p.seo?.ogImage !== undefined)
  );
}

function domainSection(spec: SiteSpec): string {
  const domain = spec.meta.domain;
  const social = hasSocialImage(spec);
  return blocks(
    "## Moving the domain",
    domain
      ? `This site was set up for the domain ${code(domain)}.`
      : `No domain was set for this site when it was exported.`,
    `Moving the website does not mean moving the domain itself: you can keep the domain where it is registered and only point it at the new host.`,
    [
      `1. Before the move, check which DNS records the domain has now, at the company that manages its DNS (often where it was bought). Keep a copy.`,
      `2. A day ahead, lower the "TTL" of the records you will change (for example to 300 seconds), so the change takes effect sooner.`,
      `3. Add the domain in the new host's settings. The host shows the records it needs: usually a \`CNAME\` record for \`www\`, and an \`A\` record (or \`ALIAS\`/\`ANAME\`) for the domain without \`www\`.`,
      `4. Change those records at the DNS provider. Change only the records the host names. Leave the \`MX\` and \`TXT\` records alone, or the domain's email stops working.`,
      `5. Wait until the new records are seen everywhere. It is often under an hour, and can take up to 48 hours.`,
      `6. Turn on HTTPS at the host (most do it on their own once the domain points at them), and check that \`https://\` addresses work, with and without \`www\`.`,
      `7. Only then cancel the old hosting.`,
    ].join("\n"),
    `To move the domain's registration to another company as well, unlock the domain at the current registrar and ask it for the transfer code. This is a separate step, and can wait.`,
    social &&
      (domain
        ? `When a page is shared on social media, the preview image is read from the page's \`og:image\` address, which starts with ${code(`https://${domain}/`)}. If the site moves to another domain, change the domain in the site's settings and export again, or change that address in each page file.`
        : `When a page is shared on social media, the preview image is read from the page's \`og:image\` address. With no domain set, that address is relative, and most social sites cannot read it, so shared links show no picture. Set the domain in the site's settings and export again, or write the full address (\`https://your-domain/media/...\`) in each page file's \`og:image\`.`),
  );
}

function blogSection(spec: SiteSpec): string | undefined {
  if (spec.blog.posts.length === 0) return undefined;
  return blocks(
    "## Blog posts",
    `The blog is in ${code(`${DATA_FOLDER}/`)} three ways, so it can move to another system. Every post is there, **drafts included** (each says whether it is a draft), since they are your work.`,
    [
      `- ${code(`${BLOG_FOLDER}/`)}: one Markdown file per post, with its details (title, date, author, tags, \`draft\`) at the top. Most site generators (Hugo, Jekyll, Astro, Eleventy) read this form.`,
      `- ${code(BLOG_JSON_PATH)}: the posts and blog settings as stored, the exact copy.`,
      `- ${code(BLOG_CSV_PATH)}: one row per post, for a spreadsheet or a blog import tool.`,
    ].join("\n"),
    `Pictures in the Markdown and the CSV point at files such as \`media/img_cover.jpg\`. These addresses are relative to the \`${SITE_FOLDER}/\` folder: copy that folder's \`media/\` folder next to the posts when you use them elsewhere. A picture written as \`media:...\` was not copied into the package (for example the cover of a draft), so it must be added again.`,
    `In the CSV, a cell that started with \`=\`, \`+\`, \`-\`, \`@\` or a tab has a \`'\` in front of it, so a spreadsheet shows it as text instead of running it as a formula. Remove that \`'\` if the import needs the exact text (the Markdown and JSON files have it).`,
  );
}

function videoLink(source: SiteSpec["mediaLibrary"][number]): string | null {
  if (source.kind !== "video") return null;
  const s = source.source;
  switch (s.type) {
    case "upload":
      return null;
    case "url":
      return `${markdownText(s.url)} (a video file on another website)`;
    case "youtube":
      return `https://www.youtube.com/watch?v=${s.videoId} (YouTube)`;
    case "vimeo":
      return `https://vimeo.com/${s.videoId} (Vimeo)`;
  }
}

function videosSection(spec: SiteSpec): string | undefined {
  const used = usedMediaIds(spec);
  const lines = spec.mediaLibrary.flatMap((item) => {
    if (!used.has(item.id) || item.kind !== "video") return [];
    const link = videoLink(item);
    return link ? [`- ${markdownText(item.title)}: ${link}`] : [];
  });
  if (lines.length === 0) return undefined;
  return blocks(
    "## Videos that stay online",
    `These videos are not in the package: the pages play them from where they are kept now. Keep them online there. If one is taken down or made private, it stops playing on the site.`,
    lines.join("\n"),
  );
}

const LICENCE_NAMES: Record<string, string> = {
  "OFL-1.1": "SIL Open Font License 1.1",
};

/**
 * The README's fonts section (P9.10). A curated Google family is in the
 * package: its files and licence text are in `fonts/<family>/` and `site.css`
 * loads them, so the pages make no request to Google. A licence is named only
 * for a listed Google family (checked for the list in P2.5). A Google family
 * outside the list and a legacy upload without a file are not in the package.
 * Uploaded fonts with files are included with their recorded licence note.
 */
export function fontsReadmeText(spec: SiteSpec): string {
  const licence = LICENCE_NAMES[CURATED_FONT_LICENSE] ?? CURATED_FONT_LICENSE;
  const fonts = usedFonts(spec);
  const lines = fonts.map((f) => {
    if (f.source === "upload" && f.file)
      return `- ${f.family}: uploaded font included in the package. Licence note as recorded: ${markdownText(f.file.licenceNote)}`;
    if (f.source === "upload")
      return `- ${f.family}: a font file that was uploaded for this site. It is not in the package. Its licence was not recorded with the site: check that it allows use on a website you host yourself.`;
    if (isCuratedFamily(f.family))
      return `- ${f.family}: from Google Fonts, under the ${licence}. Its files and the licence text with the copyright notice are in \`${exportFontFolder(f.family)}\`. It may be used on any website, including commercial ones, and may be copied to your host with the site; keep \`OFL.txt\` with the font files, and do not sell the font on its own.`;
    return `- ${f.family}: from Google Fonts. It is not in the package, and its licence was not checked: see the font's page on Google Fonts before copying its files.`;
  });
  const included = fonts.some(
    (f) =>
      (f.source === "google" && isCuratedFamily(f.family)) ||
      (f.source === "upload" && !!f.file),
  );
  const missing = fonts.some((f) =>
    f.source === "upload" ? !f.file : !isCuratedFamily(f.family),
  );
  return blocks(
    "## Fonts",
    `The site uses these fonts:`,
    lines.join("\n"),
    included
      ? `The fonts marked as in the package are served from your own host (the \`fonts\` folder of the site, loaded by \`@font-face\` rules at the start of \`site.css\`). The pages do not load anything from Google, so they work offline and visitors' browsers never contact Google. Upload the whole site folder, \`fonts\` included.`
      : `No font file is in this package, and the pages do not load any from Google.`,
    missing &&
      `For a font that is not in the package, visitors see a similar font from their own device instead. To show the exact font, add its file to the site with an \`@font-face\` rule in \`site.css\`, where the host serves it, and keep the font's licence file with it.`,
  );
}

function mediaSection(spec: SiteSpec): string {
  const used = usedMediaIds(spec);
  const fileOf = new Map<string, string>();
  for (const f of exportMedia(spec))
    if (!fileOf.has(f.mediaId)) fileOf.set(f.mediaId, f.path);
  const notes = spec.mediaLibrary.flatMap((item) => {
    if (!used.has(item.id) || !item.licenceNote) return [];
    const file = fileOf.get(item.id);
    const where = file
      ? site(file)
      : (videoLink(item) ?? markdownText(item.id));
    return [`- ${where}: ${markdownText(item.licenceNote)}`];
  });
  return blocks(
    "## Media and licences",
    `The pictures and uploaded videos are in ${site(`${MEDIA_FOLDER}/`)}. Each one stays under whatever terms it came with: your own photos are yours, a stock photo keeps the stock site's licence, and a photo used with permission keeps the terms of that permission. This package does not change those terms or give any new rights.`,
    notes.length > 0
      ? `These credit and licence notes were written down when the files were added to the site. They are copied here as recorded: they were not checked, and a file without a note may still have conditions.`
      : `No licence notes were recorded for the pictures and videos of this site. That does not mean they are free to use: check where each one came from before using it elsewhere.`,
    notes.length > 0 && notes.join("\n"),
    `Some licences ask for a credit next to the picture (for example "Photo by A. Smith, CC BY 4.0"). Keep any credit the site shows, and add one where a licence asks for it.`,
  );
}

/**
 * The package's README (P9.7): Markdown at the package root (`README.md`),
 * written for the site's owner. It says what the package holds, how to put
 * the site online and move the domain, which file each host reads for the
 * redirects (only those written), the forms (`formsReadmeText`), the blog's
 * data files (only with posts), the videos that stay online (only when there
 * are some), and the fonts' and media's licence notes, without claiming a
 * licence that was not checked. Pure and deterministic: no clock, no network.
 */
export function exportReadme(input: unknown, parts: ReadmeParts): ExportFile {
  const spec = migrateSpec(input);
  const contents = blocks(
    `# ${markdownText(spec.meta.name)}: website export`,
    `This package holds the website and all its content, ready to put on any web host. It runs on its own: nothing in it depends on the people who built it.`,
    packageSection(spec, parts),
    hostingSection(),
    redirectsSection(parts),
    domainSection(spec),
    formsReadmeText(parts.forms),
    blogSection(spec),
    videosSection(spec),
    fontsReadmeText(spec),
    mediaSection(spec),
  );
  return { path: README_PATH, contents };
}
