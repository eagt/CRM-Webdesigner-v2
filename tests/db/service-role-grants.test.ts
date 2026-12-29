import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Found on the first hosted try of custom domains (P11.3): the hosted database
// gave `service_role` no read or write on `site_domains`, because the table's
// migration never granted it (the local database hands those rights out by
// default, so no local test could see it). Every list and add was refused.
// A table the server writes with `service_role` must say so in a migration.

const dir = join(process.cwd(), "supabase/migrations");
const all = readdirSync(dir)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(join(dir, f), "utf8"))
  .join("\n");

describe("service_role grants written down in migrations", () => {
  it("site_domains: select, insert, update and delete are granted to service_role", () => {
    const grants = [
      ...all.matchAll(
        /grant\s+([a-z,\s]+?)\s+on\s+(?:table\s+)?public\.site_domains\s+to\s+([a-z_,\s]+?);/gi,
      ),
    ].filter((m) => /service_role/.test(m[2]));
    const given = new Set(
      grants.flatMap((m) =>
        m[1]
          .toLowerCase()
          .split(",")
          .map((p) => p.trim()),
      ),
    );
    for (const right of ["select", "insert", "update", "delete"]) {
      expect(given, right).toContain(right);
    }
  });
});
