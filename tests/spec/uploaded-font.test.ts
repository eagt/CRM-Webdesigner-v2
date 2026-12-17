import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isValidUploadedFont } from "@/spec/uploaded-font";

const valid = new Uint8Array(
  readFileSync("tests/fixtures/fonts/test-font.woff2"),
);

describe("uploaded font validation", () => {
  it("accepts the real woff2 fixture", () => {
    expect(isValidUploadedFont(valid)).toBe(true);
  });

  it("rejects empty, truncated, and disguised files", () => {
    expect(isValidUploadedFont(new Uint8Array())).toBe(false);
    expect(isValidUploadedFont(valid.slice(0, 20))).toBe(false);
    expect(isValidUploadedFont(new TextEncoder().encode("<script>"))).toBe(
      false,
    );
  });

  it("rejects files larger than the upload limit", () => {
    const oversized = new Uint8Array(4 * 1024 * 1024 + 1);
    oversized.set(valid);
    new DataView(oversized.buffer).setUint32(8, oversized.length);
    expect(isValidUploadedFont(oversized)).toBe(false);
  });

  it("rejects a signature pasted onto a hostile file or an inconsistent header", () => {
    const forged = new Uint8Array(100);
    forged.set([0x77, 0x4f, 0x46, 0x32]);
    expect(isValidUploadedFont(forged)).toBe(false);
    const altered = valid.slice();
    altered[8] = 0xff;
    expect(isValidUploadedFont(altered)).toBe(false);
  });
});

import { createDefaultTokens, tokensSchema } from "@/spec";

describe("uploaded font metadata", () => {
  const file = {
    path: "org/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/font.woff2",
    url: "https://storage.example.invalid/storage/v1/object/public/media/org/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/font.woff2",
    licenceNote: "Licensed for self-hosting and export",
  };
  function withFont(font: unknown) {
    const tokens = createDefaultTokens();
    return { ...tokens, fonts: { ...tokens.fonts, heading: font } };
  }
  it("retains the file and recorded licence for a new upload", () => {
    const input = withFont({ family: "My Font", source: "upload", file });
    expect(tokensSchema.parse(input)).toEqual(input);
  });
  it("accepts a file stored under its project (X.3c)", () => {
    const path =
      "org/11111111-1111-4111-8111-111111111111/project/33333333-3333-4333-8333-333333333333/22222222-2222-4222-8222-222222222222/font.woff2";
    const input = withFont({
      family: "My Font",
      source: "upload",
      file: {
        ...file,
        path,
        url: `https://storage.example.invalid/storage/v1/object/public/media/${path}`,
      },
    });
    expect(tokensSchema.parse(input)).toEqual(input);
  });
  it("continues accepting legacy uploads without a file", () => {
    expect(
      tokensSchema.safeParse(withFont({ family: "My Font", source: "upload" }))
        .success,
    ).toBe(true);
  });
  it("rejects hostile paths, URLs, empty notes and file metadata on Google fonts", () => {
    for (const bad of [
      { ...file, path: "../../secret.woff2" },
      ...["project/nope", "other/33333333-3333-4333-8333-333333333333"].map(
        (middle) => {
          const path = `org/11111111-1111-4111-8111-111111111111/${middle}/22222222-2222-4222-8222-222222222222/font.woff2`;
          return {
            ...file,
            path,
            url: `https://storage.example.invalid/storage/v1/object/public/media/${path}`,
          };
        },
      ),
      { ...file, url: 'https://example.invalid/")}</style><script>x</script>' },
      { ...file, licenceNote: "   " },
      {
        ...file,
        url: file.url.replace("storage.example", 'storage"evil.example'),
      },
    ])
      expect(
        tokensSchema.safeParse(
          withFont({ family: "My Font", source: "upload", file: bad }),
        ).success,
      ).toBe(false);
    expect(
      tokensSchema.safeParse(
        withFont({ family: "Inter", source: "google", file }),
      ).success,
    ).toBe(false);
  });
});
