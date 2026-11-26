# src/export

Builds the static site and the data export from a spec: HTML, CSS, assets, redirects, blog Markdown, JSON and CSV, and the form swap.

**Principle:** an exported site must run without our servers. Anything that runs on our servers needs a documented swap here (for example, forms switch to Web3Forms).

**Belongs here:** export builders that reuse `renderer`, the swaps for server-dependent features, and the check that an export makes no requests to our domains.

**Must not:** import from `crm`, `editor` or `ai` (enforced by lint), or leave a reference to our domains in the output.

The stylesheet of an exported site is `tokensToCss` from `@/renderer` (P2.4): plain CSS with no `@import` or `url()`, so it needs no swap.
