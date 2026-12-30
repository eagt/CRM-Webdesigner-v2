import { describe, expect, it } from "vitest";
import {
  CLIENT_LOGO_MAX_BYTES,
  clientLogoPath,
  clientLogoPathFromUrl,
  clientLogoPrefix,
  isClientLogoPath,
} from "@/crm/media/client-logo";

// X.32: where a client's logo lives. The server builds the name; the browser
// never chooses it. A logo URL in the answers is only accepted when it is one
// of these names in this company.

const ORG = "00000000-0000-4000-8000-00000000000a";
const A = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const B = "8d0f7780-8536-41ef-a55c-f18fd2f91bf8";
const API = "http://127.0.0.1:54621";

describe("client logo names", () => {
  it("has a fixed 2 MB limit", () => {
    expect(CLIENT_LOGO_MAX_BYTES).toBe(2 * 1024 * 1024);
  });

  it("builds the name from a slot, a role and the checked type", () => {
    expect(clientLogoPath(ORG, A, 2, "logo", "image/webp")).toBe(
      `org/${ORG}/company/${A}/client-logo/2/logo.webp`,
    );
    expect(clientLogoPath(ORG, A, 1, "icon", "image/png")).toBe(
      `org/${ORG}/company/${A}/client-logo/1/icon.png`,
    );
  });

  it("refuses a type that is not PNG, JPEG or WebP, and a bad id or slot", () => {
    expect(clientLogoPath(ORG, A, 1, "logo", "image/gif")).toBeNull();
    expect(clientLogoPath(ORG, A, 1, "logo", "image/svg+xml")).toBeNull();
    expect(clientLogoPath(ORG, "nope", 1, "logo", "image/png")).toBeNull();
    expect(clientLogoPath(ORG, A, 0, "logo", "image/png")).toBeNull();
    expect(clientLogoPath(ORG, A, 1.5, "logo", "image/png")).toBeNull();
  });

  it("knows its own company's names only", () => {
    const own = clientLogoPath(ORG, A, 1, "logo", "image/png")!;
    expect(isClientLogoPath(ORG, A, own)).toBe(true);
    expect(isClientLogoPath(ORG, B, own)).toBe(false);
    expect(isClientLogoPath(ORG, A, own.replace("client-logo", "x"))).toBe(
      false,
    );
    expect(
      isClientLogoPath(ORG, A, `${clientLogoPrefix(ORG, A)}../x.png`),
    ).toBe(false);
    expect(
      isClientLogoPath(ORG, A, `${clientLogoPrefix(ORG, A)}1/a.html`),
    ).toBe(false);
  });

  it("turns a public address of such a file back into its name", () => {
    const own = clientLogoPath(ORG, A, 1, "logo", "image/png")!;
    const url = `${API}/storage/v1/object/public/media/${own}`;
    expect(clientLogoPathFromUrl(API, ORG, A, url)).toBe(own);
    expect(clientLogoPathFromUrl(`${API}/`, ORG, A, url)).toBe(own);
  });

  it("refuses an address that is not one of the company's client logos", () => {
    const other = clientLogoPath(ORG, B, 1, "logo", "image/png")!;
    for (const url of [
      "https://evil.example/logo.png",
      `${API}/storage/v1/object/public/media/${other}`,
      `${API}/storage/v1/object/public/media/org/${ORG}/company/${A}/abc/logo.png`,
      `${API}/storage/v1/object/public/media/${clientLogoPrefix(ORG, A)}1/logo.png?x=1`,
      `https://evil.example/storage/v1/object/public/media/${clientLogoPrefix(ORG, A)}1/logo.png`,
      "not a url",
    ]) {
      expect(clientLogoPathFromUrl(API, ORG, A, url)).toBeNull();
    }
  });
});
