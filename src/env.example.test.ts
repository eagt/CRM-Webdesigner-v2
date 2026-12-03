import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const example = readFileSync(join(process.cwd(), ".env.example"), "utf8");

function entries(text: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of text.split("\n")) {
    const match = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line.trim());
    if (match) map.set(match[1], match[2]);
  }
  return map;
}

describe(".env.example", () => {
  const vars = entries(example);

  it("documents every variable the Supabase setup needs", () => {
    expect([...vars.keys()]).toEqual(
      expect.arrayContaining([
        "NEXT_PUBLIC_SUPABASE_URL",
        "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
        "SUPABASE_SECRET_KEY",
        "DATABASE_URL",
        "ANTHROPIC_API_KEY",
        "AI_KEY_ENCRYPTION_SECRET",
        "AI_KEY_ENCRYPTION_SECRET_PREVIOUS",
      ]),
    );
  });

  it("documents the email variables, with email off by default (P6.5)", () => {
    for (const key of [
      "EMAIL_PROVIDER",
      "SMTP_HOST",
      "SMTP_PORT",
      "SMTP_USER",
      "SMTP_PASS",
      "APP_URL",
    ]) {
      expect(vars.get(key)).toBe("");
    }
  });

  it("leaves a local AI service off by default (P3.7b)", () => {
    expect(vars.has("AI_ALLOW_LOCAL_SERVICE")).toBe(false);
    expect(example).toMatch(/^# AI_ALLOW_LOCAL_SERVICE=true$/m);
  });

  it("leaves the import's test site off by default (P7.10)", () => {
    expect(vars.has("IMPORT_TEST_SITE_SERVER")).toBe(false);
    expect(example).toMatch(
      /^# IMPORT_TEST_SITE_SERVER=http:\/\/127\.0\.0\.1:3190$/m,
    );
  });

  it("leaves the /dev preview pages off by default (P3.8)", () => {
    expect(vars.has("ENABLE_DEV_PREVIEWS")).toBe(false);
    expect(example).toMatch(/^# ENABLE_DEV_PREVIEWS=true$/m);
  });

  it("holds no switch that opens the app without sign-in (P5.1)", () => {
    // The questionnaire switch (P3.8a) and the end-to-end test actor (P3.9)
    // were removed when sign-in landed; neither may come back as a setting.
    expect(example).not.toMatch(/ENABLE_QUESTIONNAIRE|ENABLE_E2E_ACTOR/);
  });

  it("holds no key or token values (secrets are never committed)", () => {
    for (const name of [
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_SECRET_KEY",
      "ANTHROPIC_API_KEY",
      "AI_KEY_ENCRYPTION_SECRET",
      "AI_KEY_ENCRYPTION_SECRET_PREVIOUS",
    ]) {
      expect(vars.get(name)).toBe("");
    }
    expect(example).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/); // JWT
    expect(example).not.toMatch(/sb_(publishable|secret)_\w+/);
    expect(example).not.toMatch(/sk-ant-[A-Za-z0-9_-]{10,}/); // Anthropic key
  });

  it("points local URLs at this project's own ports, not the 543xx defaults", () => {
    expect(vars.get("NEXT_PUBLIC_SUPABASE_URL")).toContain(":54621");
    expect(vars.get("DATABASE_URL")).toContain(":54622");
  });
});
