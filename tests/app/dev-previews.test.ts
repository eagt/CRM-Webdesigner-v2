import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { requirePreviewState } from "@/app/(app)/dev/generation/guard";
import {
  isPreviewState,
  PREVIEW_STATES,
} from "@/app/(app)/dev/generation/states";
import { requireImportPreviewState } from "@/app/(app)/dev/site-import/guard";
import { requireImportScreenState } from "@/app/(app)/dev/import-screen/guard";
import {
  IMPORT_AGAIN_STATES,
  IMPORT_SCREEN_STATES,
  importScreenParams,
} from "@/app/(app)/dev/import-screen/states";
import {
  IMPORT_PREVIEW_STATES,
  importPreviewParams,
} from "@/app/(app)/dev/site-import/states";
import { allParams, planFor } from "@/app/(site)/dev/site/plan";
import { proxy } from "@/proxy";

// P3.8: the /dev/* preview pages exist only while ENABLE_DEV_PREVIEWS=true.
// (A build and serve without the flag are checked in e2e/dev-previews.spec.ts,
// which serves the same build without the flag.)

afterEach(() => vi.unstubAllEnvs());

const on = () => vi.stubEnv("ENABLE_DEV_PREVIEWS", "true");
const off = () => vi.stubEnv("ENABLE_DEV_PREVIEWS", "");

/** What `notFound()` throws. */
const NOT_FOUND = /NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/;

describe("devPreviewsEnabled", () => {
  it("is on only for exactly 'true'", () => {
    for (const value of ["", "false", "1", "TRUE", "yes", " true"]) {
      vi.stubEnv("ENABLE_DEV_PREVIEWS", value);
      expect(devPreviewsEnabled(), value).toBe(false);
    }
    vi.stubEnv("ENABLE_DEV_PREVIEWS", "true");
    expect(devPreviewsEnabled()).toBe(true);
  });

  it("is off when the variable is not set at all", () => {
    vi.stubEnv("ENABLE_DEV_PREVIEWS", undefined);
    expect(devPreviewsEnabled()).toBe(false);
  });
});

describe("isPreviewState (bug fix: `in` found names on the prototype)", () => {
  it("knows the states and nothing inherited from Object", () => {
    for (const name of Object.keys(PREVIEW_STATES)) {
      expect(isPreviewState(name), name).toBe(true);
    }
    for (const name of [
      "constructor",
      "toString",
      "hasOwnProperty",
      "valueOf",
      "__proto__",
      "isPrototypeOf",
      "nope",
      "",
    ]) {
      expect(isPreviewState(name), name).toBe(false);
    }
  });

  it("is the case the old `in` check got wrong", () => {
    // Kept as the record of the bug: this is what the page used to ask.
    expect("constructor" in PREVIEW_STATES).toBe(true);
    expect("toString" in PREVIEW_STATES).toBe(true);
  });
});

describe("the generation preview page guard", () => {
  it("is a 404 for everything while the flag is off", () => {
    off();
    for (const name of Object.keys(PREVIEW_STATES)) {
      expect(() => requirePreviewState(name), name).toThrow(NOT_FOUND);
    }
  });

  it("returns a real state, and 404s a prototype name, while the flag is on", () => {
    on();
    expect(requirePreviewState("working")).toBe("working");
    for (const name of ["constructor", "toString", "nope"]) {
      expect(() => requirePreviewState(name), name).toThrow(NOT_FOUND);
    }
  });
});

describe("the site import preview page guard (P7.5)", () => {
  it("is a 404 for everything, and builds only a placeholder, while the flag is off", () => {
    off();
    expect(importPreviewParams()).toEqual([{ state: "off" }]);
    for (const name of Object.keys(IMPORT_PREVIEW_STATES)) {
      expect(() => requireImportPreviewState(name), name).toThrow(NOT_FOUND);
    }
  });

  it("returns a real state, and 404s a prototype name, while the flag is on", () => {
    on();
    expect(importPreviewParams()).toEqual(
      Object.keys(IMPORT_PREVIEW_STATES).map((state) => ({ state })),
    );
    expect(requireImportPreviewState("suggested")).toBe("suggested");
    for (const name of ["constructor", "toString", "nope"]) {
      expect(() => requireImportPreviewState(name), name).toThrow(NOT_FOUND);
    }
  });
});

describe("the import screen preview page guard (P7.10)", () => {
  it("is a 404 for everything, and builds only a placeholder, while the flag is off", () => {
    off();
    expect(importScreenParams()).toEqual([{ state: "off" }]);
    for (const name of [
      ...Object.keys(IMPORT_SCREEN_STATES),
      ...Object.keys(IMPORT_AGAIN_STATES),
    ]) {
      expect(() => requireImportScreenState(name), name).toThrow(NOT_FOUND);
    }
  });

  it("returns a real state, and 404s a prototype name, while the flag is on", () => {
    on();
    expect(importScreenParams()).toEqual(
      [
        ...Object.keys(IMPORT_SCREEN_STATES),
        ...Object.keys(IMPORT_AGAIN_STATES),
      ].map((state) => ({ state })),
    );
    // P7.11: Import Again shares the route.
    expect(Object.keys(IMPORT_AGAIN_STATES)).toEqual([
      "again-ready",
      "again-failed",
      "again-done",
    ]);
    expect(requireImportScreenState("again-done")).toBe("again-done");
    expect(Object.keys(IMPORT_SCREEN_STATES)).toEqual([
      "address",
      "address-error",
      "reading",
      "confirm-notes",
      "failed",
      "done",
    ]);
    expect(requireImportScreenState("done")).toBe("done");
    for (const name of ["constructor", "toString", "nope"]) {
      expect(() => requireImportScreenState(name), name).toThrow(NOT_FOUND);
    }
  });
});

describe("the dev site", () => {
  it("builds one placeholder page, and renders no fixture, while the flag is off", () => {
    off();
    expect(allParams()).toEqual([{ fixture: "off", slug: [] }]);
    expect(() => planFor("valid-studio", [])).toThrow(NOT_FOUND);
  });

  it("builds every fixture page and renders them while the flag is on", () => {
    on();
    const params = allParams();
    expect(params.length).toBeGreaterThan(5);
    expect(params).toContainEqual({ fixture: "valid-studio", slug: [] });
    expect(planFor("valid-studio", []).plan.head.lang).toBeTruthy();
    expect(() => planFor("off", [])).toThrow(NOT_FOUND);
  });
});

describe("the proxy in front of /dev/*", () => {
  const run = (path: string) =>
    proxy(new NextRequest(`http://localhost:3100${path}`));
  const rewritten = (response: Response) =>
    response.headers.get("x-middleware-rewrite");
  const passes = (response: Response) =>
    response.headers.get("x-middleware-next") === "1";

  it("answers a 404 to every /dev address while the flag is off", async () => {
    off();
    for (const path of [
      "/dev/generation/done",
      "/dev/generation/constructor",
      "/dev/site/valid-studio",
      "/dev/site/valid-studio/about",
      "/dev",
    ]) {
      const response = await run(path);
      expect(response.status, path).toBe(404);
      expect(rewritten(response), path).toBeTruthy();
      expect(passes(response), path).toBe(false);
    }
  });

  it("lets real previews through while the flag is on", async () => {
    on();
    for (const path of [
      "/dev/generation/done",
      "/dev/generation/working/",
      "/dev/site/valid-studio",
      "/dev/site/valid-studio/about",
    ]) {
      const response = await run(path);
      expect(passes(response), path).toBe(true);
      expect(response.status, path).toBe(200);
    }
  });

  it("answers a 404 to a generation state that does not exist, even with the flag on", async () => {
    on();
    for (const path of [
      "/dev/generation/constructor",
      "/dev/generation/toString",
      "/dev/generation/%63onstructor",
      "/dev/generation/nope",
      "/dev/generation/%E0%A4%A", // malformed percent-encoding
    ]) {
      const response = await run(path);
      expect(response.status, path).toBe(404);
      expect(passes(response), path).toBe(false);
    }
  });
});
