import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { siteSpecSchema, type SiteSpec } from "@/spec";

/**
 * The spec fixtures the dev site renders (`/dev/site/<fixture>/<slug>`): the
 * `valid-*.json` files of `tests/fixtures/spec`, read from disk when the app is
 * built, so the route needs no database and calls no server. P2.10's screenshot
 * tests open the same addresses.
 */
const DIR = join(process.cwd(), "tests", "fixtures", "spec");

/** Names such as `valid-studio`, sorted. */
export function fixtureNames(): string[] {
  return readdirSync(DIR)
    .filter((file) => /^valid-[a-z0-9-]+\.json$/.test(file))
    .map((file) => file.replace(/\.json$/, ""))
    .sort();
}

/** The parsed fixture, or `undefined` for a name that is not a fixture. */
export function loadFixture(name: string): SiteSpec | undefined {
  if (!fixtureNames().includes(name)) return undefined;
  return siteSpecSchema.parse(
    JSON.parse(readFileSync(join(DIR, `${name}.json`), "utf8")),
  );
}
