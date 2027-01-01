import { describe, expect, it } from "vitest";
import {
  CLIENT_PHOTO_MAX_BYTES,
  CLIENT_PHOTO_SLOTS,
  clientPhotoPath,
  clientPhotoPathFromUrl,
  clientPhotoPrefix,
  isClientPhotoPath,
} from "@/crm/media/client-photo";
import { clientLogoPath } from "@/crm/media/client-logo";

// P3.25b: where a client's photo lives. The server builds the name; the
// browser never chooses it. A photo address in the answers is only accepted
// when it is one of these names in this company.

const ORG = "00000000-0000-4000-8000-00000000000a";
const A = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const B = "8d0f7780-8536-41ef-a55c-f18fd2f91bf8";
const API = "http://127.0.0.1:54621";

describe("client photo names", () => {
  it("has a fixed 5 MB limit and twelve slots", () => {
    expect(CLIENT_PHOTO_MAX_BYTES).toBe(5 * 1024 * 1024);
    expect(CLIENT_PHOTO_SLOTS).toBe(12);
  });

  it("builds the name from a slot and the checked type", () => {
    expect(clientPhotoPath(ORG, A, 2, "image/webp")).toBe(
      `org/${ORG}/company/${A}/client-photo/2/photo.webp`,
    );
    expect(clientPhotoPath(ORG, A, 12, "image/jpeg")).toBe(
      `org/${ORG}/company/${A}/client-photo/12/photo.jpg`,
    );
  });

  it("refuses a type that is not PNG, JPEG or WebP, and a bad id or slot", () => {
    expect(clientPhotoPath(ORG, A, 1, "image/gif")).toBeNull();
    expect(clientPhotoPath(ORG, A, 1, "image/svg+xml")).toBeNull();
    expect(clientPhotoPath(ORG, "nope", 1, "image/png")).toBeNull();
    expect(clientPhotoPath(ORG, A, 0, "image/png")).toBeNull();
    expect(clientPhotoPath(ORG, A, 13, "image/png")).toBeNull();
    expect(clientPhotoPath(ORG, A, 1.5, "image/png")).toBeNull();
  });

  it("knows its own company's photo names only", () => {
    const own = clientPhotoPath(ORG, A, 1, "image/png")!;
    expect(isClientPhotoPath(ORG, A, own)).toBe(true);
    expect(isClientPhotoPath(ORG, B, own)).toBe(false);
    expect(isClientPhotoPath(ORG, A, own.replace("client-photo", "x"))).toBe(
      false,
    );
    // A client's logo is not a photo, and a photo is not a logo.
    const logo = clientLogoPath(ORG, A, 1, "logo", "image/png")!;
    expect(isClientPhotoPath(ORG, A, logo)).toBe(false);
    expect(
      isClientPhotoPath(ORG, A, `${clientPhotoPrefix(ORG, A)}../x.png`),
    ).toBe(false);
    expect(
      isClientPhotoPath(ORG, A, `${clientPhotoPrefix(ORG, A)}1/a.html`),
    ).toBe(false);
  });

  it("turns a public address of such a file back into its name", () => {
    const own = clientPhotoPath(ORG, A, 1, "image/png")!;
    const url = `${API}/storage/v1/object/public/media/${own}`;
    expect(clientPhotoPathFromUrl(API, ORG, A, url)).toBe(own);
    expect(clientPhotoPathFromUrl(`${API}/`, ORG, A, url)).toBe(own);
  });

  it("refuses an address that is not one of the company's client photos", () => {
    const other = clientPhotoPath(ORG, B, 1, "image/png")!;
    for (const url of [
      "https://evil.example/photo.png",
      `${API}/storage/v1/object/public/media/${other}`,
      `${API}/storage/v1/object/public/media/org/${ORG}/company/${A}/abc/photo.png`,
      `${API}/storage/v1/object/public/media/${clientPhotoPrefix(ORG, A)}1/photo.png?x=1`,
      `https://evil.example/storage/v1/object/public/media/${clientPhotoPrefix(ORG, A)}1/photo.png`,
      "not a url",
    ]) {
      expect(clientPhotoPathFromUrl(API, ORG, A, url)).toBeNull();
    }
  });
});
