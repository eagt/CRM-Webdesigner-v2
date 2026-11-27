import { describe, expect, it } from "vitest";
import {
  FREE_STORAGE_BYTES,
  checkUpload,
  storageLevel,
  uploadLimitBytes,
} from "@/crm/media/limits";

const MB = 1024 * 1024;

describe("uploadLimitBytes", () => {
  it("is the lower of the organisation's setting and the 50 MB platform cap", () => {
    expect(uploadLimitBytes(10)).toBe(10 * MB);
    expect(uploadLimitBytes(50)).toBe(50 * MB);
    expect(uploadLimitBytes(500)).toBe(50 * MB);
  });
  it("falls back to the cap for a missing or broken setting", () => {
    expect(uploadLimitBytes(undefined)).toBe(50 * MB);
    expect(uploadLimitBytes(Number.NaN)).toBe(50 * MB);
  });
  it("never goes below 1 MB", () => {
    expect(uploadLimitBytes(0)).toBe(1 * MB);
    expect(uploadLimitBytes(-5)).toBe(1 * MB);
  });
});

describe("checkUpload", () => {
  const limit = 5 * MB;
  it("accepts an image under the limit, and exactly at it", () => {
    expect(checkUpload({ size: 1, type: "image/png" }, "image", limit).ok).toBe(
      true,
    );
    expect(
      checkUpload({ size: limit, type: "image/webp" }, "image", limit).ok,
    ).toBe(true);
  });
  it("refuses one byte over", () => {
    expect(
      checkUpload({ size: limit + 1, type: "image/png" }, "image", limit),
    ).toEqual({
      ok: false,
      reason: "too-large",
      limitBytes: limit,
    });
  });
  it("refuses SVG, a video as an image, and an empty file", () => {
    for (const type of ["image/svg+xml", "video/mp4", "text/html", ""]) {
      expect(checkUpload({ size: 10, type }, "image", limit)).toMatchObject({
        reason: "type",
      });
    }
    expect(
      checkUpload({ size: 0, type: "image/png" }, "image", limit),
    ).toMatchObject({
      reason: "empty",
    });
  });
  it("takes mp4 and webm as video, and caps captions at 1 MB", () => {
    expect(
      checkUpload({ size: 10, type: "video/webm" }, "video", limit).ok,
    ).toBe(true);
    expect(
      checkUpload({ size: 2 * MB, type: "text/vtt" }, "captions", limit),
    ).toMatchObject({
      reason: "too-large",
      limitBytes: 1 * MB,
    });
  });
});

describe("storageLevel", () => {
  it("warns from 80% and says full from 95% of the free gigabyte", () => {
    expect(storageLevel(0).level).toBe("ok");
    expect(storageLevel(FREE_STORAGE_BYTES * 0.79).level).toBe("ok");
    expect(storageLevel(FREE_STORAGE_BYTES * 0.8).level).toBe("warn");
    expect(storageLevel(FREE_STORAGE_BYTES * 0.95).level).toBe("full");
    expect(storageLevel(FREE_STORAGE_BYTES * 3).percent).toBe(100);
  });
});
