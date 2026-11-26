import validSmall from "../fixtures/spec/valid-small.json";

/** Plain JSON object, as read from the database or an API body. */
export type Json = Record<string, unknown>;

/** A fresh deep copy of the valid fixture, ready to be edited by a test. */
export function validSpec(): Json {
  return structuredClone(validSmall) as Json;
}

/** Copy the valid fixture, let `edit` break it, and return it. */
export function brokenSpec(edit: (spec: Json) => void): Json {
  const spec = validSpec();
  edit(spec);
  return spec;
}

/** Read a nested object by path, e.g. `at(spec, "meta", "seo")`, to edit it. */
export function at(root: unknown, ...path: (string | number)[]): Json {
  let node: unknown = root;
  for (const key of path) {
    node = (node as Record<string | number, unknown>)[key];
  }
  return node as Json;
}
