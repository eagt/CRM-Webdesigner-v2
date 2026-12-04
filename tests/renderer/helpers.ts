import { siteSlugs } from "@/renderer";
import { siteSpecSchema, type SiteSpec } from "@/spec";
import { at, type Json } from "../spec/helpers";

// `import.meta.glob` (Vite), not tests/spec/fixtures.ts: that file builds a file
// URL, which the jsdom environment of the component tests cannot read, and the
// renderer tests run in both environments.
const fixtures = import.meta.glob<Json>("../fixtures/spec/valid-*.json", {
  eager: true,
  import: "default",
});

const validFixtureNames = (): string[] =>
  Object.keys(fixtures)
    .map((path) => path.replace(/^.*\/(valid-[^/]+)\.json$/, "$1"))
    .sort();

const validFixture = (name: string): Json =>
  structuredClone(fixtures[`../fixtures/spec/${name}.json`]);

/** A valid fixture, parsed (so tests work with the same typed value the renderer gets). */
export function fixtureSpec(name: string): SiteSpec {
  return siteSpecSchema.parse(validFixture(name));
}

/**
 * A fixture changed by `edit` (a plain JSON object) and then parsed with the
 * real schema, so a test can only build a spec the renderer might receive.
 */
export function editedSpec(name: string, edit: (spec: Json) => void): SiteSpec {
  const raw = validFixture(name);
  edit(raw);
  return siteSpecSchema.parse(raw);
}

/** Every valid fixture and each of its page slugs, post pages included (P8.4a). */
export function allFixturePages(): { fixture: string; slug: string }[] {
  return validFixtureNames().flatMap((fixture) =>
    siteSlugs(fixtureSpec(fixture)).map((slug) => ({ fixture, slug })),
  );
}

export { at };
