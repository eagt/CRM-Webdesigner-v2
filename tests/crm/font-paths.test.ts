import { expect, it } from "vitest";
import { fontPathsOf } from "@/crm/font-upload";
import { siteSpecSchema, type SiteSpec } from "@/spec";
import { validSpec } from "../spec/helpers";

const fresh = (): SiteSpec => siteSpecSchema.parse(validSpec());

// X.20: the save guard trusts this list. Only the two token slots can hold an
// uploaded font today (section, header and text-run fonts are curated only);
// the walk still covers those slots, so a later schema change stays safe.

const org = "11111111-1111-4111-8111-111111111111";
const file = (n: number) => ({
  path: `org/${org}/company/${org}/${String(n).repeat(8)}-1111-4111-8111-111111111111/font.woff2`,
  url: `https://x.test/storage/v1/object/public/media/org/${org}/company/${org}/${String(n).repeat(8)}-1111-4111-8111-111111111111/font.woff2`,
  licenceNote: "ok",
});
const slot = (n: number) => ({
  family: "My Face",
  source: "upload" as const,
  file: file(n),
});

it("is empty for a spec with only curated fonts", () => {
  expect(fontPathsOf(fresh())).toEqual(new Set());
});

it("finds the uploaded fonts of both token slots, and ignores a curated one", () => {
  const spec = fresh();
  spec.design.tokens.fonts.heading = slot(1);
  expect([...fontPathsOf(spec)]).toEqual([file(1).path]);
  spec.design.tokens.fonts.body = slot(2);
  expect([...fontPathsOf(spec)].sort()).toEqual(
    [1, 2].map((n) => file(n).path).sort(),
  );
});
