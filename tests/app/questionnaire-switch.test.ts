import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { questionnaireEnabled } from "@/app/questionnaire-switch";
import { config, proxy } from "@/proxy";

// P3.8a: /questionnaire is served only while ENABLE_QUESTIONNAIRE=true (a
// stopgap until P5.1). The same build served with and without the flag is
// checked in e2e/questionnaire-switch.spec.ts.

afterEach(() => vi.unstubAllEnvs());

describe("questionnaireEnabled", () => {
  it("is on only for exactly 'true'", () => {
    for (const value of ["", "false", "1", "TRUE", "yes", " true"]) {
      vi.stubEnv("ENABLE_QUESTIONNAIRE", value);
      expect(questionnaireEnabled(), value).toBe(false);
    }
    vi.stubEnv("ENABLE_QUESTIONNAIRE", "true");
    expect(questionnaireEnabled()).toBe(true);
  });

  it("is off when the variable is not set at all", () => {
    vi.stubEnv("ENABLE_QUESTIONNAIRE", undefined);
    expect(questionnaireEnabled()).toBe(false);
  });

  it("does not depend on the preview flag, nor the other way round", () => {
    vi.stubEnv("ENABLE_DEV_PREVIEWS", "true");
    vi.stubEnv("ENABLE_QUESTIONNAIRE", "");
    expect(questionnaireEnabled()).toBe(false);
  });
});

describe("the proxy in front of /questionnaire", () => {
  const run = (path: string) =>
    proxy(new NextRequest(`http://localhost:3100${path}`));
  const rewritten = (response: Response) =>
    response.headers.get("x-middleware-rewrite");
  const passes = (response: Response) =>
    response.headers.get("x-middleware-next") === "1";

  const PATHS = ["/questionnaire", "/questionnaire/", "/questionnaire/extra"];

  it("answers a 404 while the flag is off, even with the previews on", () => {
    vi.stubEnv("ENABLE_DEV_PREVIEWS", "true");
    vi.stubEnv("ENABLE_QUESTIONNAIRE", "");
    for (const path of PATHS) {
      const response = run(path);
      expect(response.status, path).toBe(404);
      expect(rewritten(response), path).toBeTruthy();
      expect(passes(response), path).toBe(false);
    }
  });

  it("answers a 404 for a flag that is not exactly 'true'", () => {
    for (const value of ["false", "1", "TRUE"]) {
      vi.stubEnv("ENABLE_QUESTIONNAIRE", value);
      expect(run("/questionnaire").status, value).toBe(404);
    }
  });

  it("lets the page through while the flag is on", () => {
    vi.stubEnv("ENABLE_QUESTIONNAIRE", "true");
    for (const path of PATHS) {
      const response = run(path);
      expect(passes(response), path).toBe(true);
      expect(response.status, path).toBe(200);
    }
  });

  it("does not open the /dev previews when only the questionnaire flag is on", () => {
    vi.stubEnv("ENABLE_QUESTIONNAIRE", "true");
    vi.stubEnv("ENABLE_DEV_PREVIEWS", "");
    expect(run("/dev/generation/done").status).toBe(404);
    expect(run("/dev/site/valid-studio").status).toBe(404);
  });

  it("matches the questionnaire address, and nothing else besides /dev", () => {
    expect(config.matcher).toEqual(["/dev/:path*", "/questionnaire/:path*"]);
  });
});
