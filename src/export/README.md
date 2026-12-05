# src/export

Builds the static site and the data export from a spec: HTML, CSS, assets, redirects, blog Markdown, JSON and CSV, and the form swap.

**Principle:** an exported site must run without our servers. Anything that runs on our servers needs a documented swap here (for example, forms switch to Web3Forms).

**Belongs here:** export builders that reuse `renderer`, the swaps for server-dependent features, and the check that an export makes no requests to our domains.

**Must not:** import from `crm`, `editor` or `ai` (enforced by lint), or leave a reference to our domains in the output.

The stylesheet of an exported site is `tokensToCss` from `@/renderer` (P2.4): plain CSS with no `@import` or `url()`, so it needs no swap.

## Current contents

- `static-site.ts` (P9.1): `buildStaticSite(spec, { sectionCss })`, a pure builder from a spec to the files of the static site (`ExportFile`: `path` and `contents`). `site.css` (`STYLESHEET_PATH`, the site's `siteCss` written once), then every slug of `siteSlugs` as the `index.html` of its folder (nested slugs are nested folders), with relative links, no Google font address and a stylesheet link relative to the page's folder. A one-page site writes `index.html` for its pages (they are groups) and the blog's own pages as files. Media keep their library paths until P9.2; fonts are P9.10. The caller passes `sectionCss` (`readSectionCss()` where the files are on disk).
