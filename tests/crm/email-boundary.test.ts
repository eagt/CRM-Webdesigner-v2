import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

describe("provider code stays in adapter files (P6.5)", () => {
  it("imports nodemailer only from src/crm/email/adapters", () => {
    const offenders = files("src")
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .filter((f) => !f.startsWith(join("src", "crm", "email", "adapters")))
      .filter((f) =>
        /from\s+["']nodemailer|require\(["']nodemailer/.test(
          readFileSync(f, "utf8"),
        ),
      )
      .map((f) => relative(".", f));
    expect(offenders).toEqual([]);
  });
  it("does not let the shared interface mention a provider", () => {
    const source = readFileSync("src/crm/email/types.ts", "utf8");
    expect(source).not.toMatch(/nodemailer|mailtrap|mailpit|resend|postmark/i);
  });
});
