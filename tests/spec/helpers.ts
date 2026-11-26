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

/** The same JSON with every object's keys in the opposite order. */
export function reverseKeys<T>(value: T): T {
  if (Array.isArray(value)) return value.map(reverseKeys) as T;
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .reverse()
        .map(([key, child]) => [key, reverseKeys(child)]),
    ) as T;
  }
  return value;
}

export function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}
