# src/export

Builds the static site and the data export from a spec: HTML, CSS, assets, redirects, blog Markdown, JSON and CSV, and the form swap.

**Principle:** an exported site must run without our servers. Anything that runs on our servers needs a documented swap here (for example, forms switch to Web3Forms).

**Belongs here:** export builders that reuse `renderer`, the swaps for server-dependent features, and the check that an export makes no requests to our domains.

**Must not:** import from `crm`, `editor` or `ai` (enforced by lint), or leave a reference to our domains in the output.

The stylesheet of an exported site is `tokensToCss` from `@/renderer` (P2.4): plain CSS with no `@import` or `url()`, so it needs no swap.

## Current contents

- `static-site.ts` (P9.1): `buildStaticSite(spec, { sectionCss })`, a pure builder from a spec to the files of the static site (`ExportFile`: `path` and `contents`). `site.css` (`STYLESHEET_PATH`, the site's `siteCss` written once), then every slug of `siteSlugs` as the `index.html` of its folder (nested slugs are nested folders), with relative links, no Google font address and a stylesheet link relative to the page's folder. A one-page site writes `index.html` for its pages (they are groups) and the blog's own pages as files. Every media address is the path of its copy in `media/`, relative to the page's folder (P9.2); fonts are P9.10. The caller passes `sectionCss` (`readSectionCss()` where the files are on disk).
- `media.ts` (P9.2): `exportMedia(spec)`, the media files the site shows (`usedMediaIds`), each as `{ path, source, mediaId }`: `media/<id>.<ext>`, srcset copies `media/<id>.<width>w.<ext>`, caption tracks `media/<id>.<n>.<language>.vtt`; `~2` after the id when two names differ only in case. Uploaded videos are copied; `url` videos, YouTube and Vimeo stay links. `mediaPathsOf` gives the renderer's `mediaPaths`. `fetchExportMedia(media, fetcher)` reads the bytes through the `MediaFetcher` seam (binary files are `MediaBytes`, not `ExportFile`). `packageSize`, `isLargePackage` and `LARGE_PACKAGE_BYTES` (100 MB) for the export screen's warning.
- `media-fetch.ts` (P9.2): `httpMediaFetcher({ origin })`, the free adapter: a library path from `origin`, an absolute address from the web, refusing other protocols, credentials, IP addresses and local names before each request and redirect. Node only (`node:net`).
- `spec-json.ts` (P9.3): `exportSpecFiles(spec)`, the package's data files: `data/spec.json` (`SPEC_JSON_PATH`, the full spec as stored, through `migrateSpec`, pretty-printed in the schema's key order with a final newline) and `data/media-files.json` (`MEDIA_FILES_JSON_PATH`, each copied file's `mediaId`, stored `source` and `path` in the site folder, for a re-import). The data folder (`DATA_FOLDER`) is never part of the site: the spec holds drafts, hidden sections, questionnaire answers and the source address.
- `blog.ts` (P9.4): `exportBlogFiles(spec)`, the blog's data files, every post (drafts too, since `data/` is never published): `data/blog/<slug>.md` per post (`postMarkdownPath`; frontmatter of JSON values, which is YAML 1.2, so nothing needs YAML quoting rules; `draft` for site generators), `data/blog.json` (`BLOG_JSON_PATH`, the blog as stored) and `data/blog.csv` (`BLOG_CSV_PATH`, `BLOG_CSV_COLUMNS`; RFC 4180, every cell quoted, CRLF, `'` before a cell starting with `= + - @`, tab or CR). In the Markdown and the CSV a library image copied into the package is its path in the site folder (`media/img_pizza.jpg`; a body picture gets the library's alt), any other keeps `media:<id>`; the JSON keeps stored ids.
- `package.ts` (P9.2, P9.3, P9.4): `buildExportPackage(spec, { sectionCss, fetcher })`: the static site (`files`), the media bytes (`media`), the data files (`data`: spec files, then the blog's), `totalBytes` (all three) and `large`. Site and media paths start at the site folder, data paths at the package root. The zip is P9.8's.
