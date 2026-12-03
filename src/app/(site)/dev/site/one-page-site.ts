import { readFileSync } from "node:fs";
import { join } from "node:path";
import { siteSpecSchema, type SiteSpec } from "@/spec";

/**
 * The `one-page` dev site (P3.20c): the studio fixture as a one-page site
 * (`meta.layout: "single"`, P3.18): its three pages are groups on one page.
 * The editor opens it at `/dev/editor/fixture/one-page`. The dev site does not
 * draw it (see `plan.ts`): the menu needs `ONE_PAGE_SCRIPT`, which only the
 * finished document of `renderPageHtml` carries, so its screenshot and e2e
 * tests serve that, as the export will.
 */
export const ONE_PAGE_FIXTURE = "one-page";

export function loadOnePageSite(): SiteSpec {
  const raw = JSON.parse(
    readFileSync(
      join(process.cwd(), "tests", "fixtures", "spec", "valid-studio.json"),
      "utf8",
    ),
  ) as { meta: Record<string, unknown> };
  raw.meta.layout = "single";
  return siteSpecSchema.parse(raw);
}
