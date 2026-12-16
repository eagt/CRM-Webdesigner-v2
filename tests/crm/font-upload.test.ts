import { describe, expect, it } from "vitest";
import { mayUploadFont, validateFontUpload } from "@/crm/font-upload";
import { readFileSync } from "node:fs";

const bytes = new Uint8Array(
  readFileSync("tests/fixtures/fonts/test-font.woff2"),
);
const valid = {
  bytes,
  licenceConfirmed: true,
  licenceNote: "Licensed for web and export",
};

describe("font upload authorization and validation", () => {
  it("allows only administrators and assigned team members with design rights", () => {
    expect(
      mayUploadFont({
        role: "admin",
        assigned: false,
        capabilities: [],
        sectionLimit: null,
      }),
    ).toBe(true);
    expect(
      mayUploadFont({
        role: "team",
        assigned: true,
        capabilities: ["design_tokens"],
        sectionLimit: null,
      }),
    ).toBe(true);
    expect(
      mayUploadFont({
        role: "team",
        assigned: false,
        capabilities: ["design_tokens"],
        sectionLimit: null,
      }),
    ).toBe(false);
    expect(
      mayUploadFont({
        role: "team",
        assigned: true,
        capabilities: [],
        sectionLimit: null,
      }),
    ).toBe(false);
    expect(
      mayUploadFont({
        role: "client",
        assigned: true,
        capabilities: ["design_tokens"],
        sectionLimit: null,
      }),
    ).toBe(false);
  });
  it("requires an explicit licence confirmation, note and valid bytes", () => {
    expect(validateFontUpload(valid)).toBe(true);
    expect(validateFontUpload({ ...valid, licenceConfirmed: false })).toBe(
      false,
    );
    expect(validateFontUpload({ ...valid, licenceNote: " " })).toBe(false);
    expect(validateFontUpload({ ...valid, bytes: new Uint8Array(64) })).toBe(
      false,
    );
    const corrupt = bytes.slice();
    corrupt.fill(0, 48);
    expect(validateFontUpload({ ...valid, bytes: corrupt })).toBe(false);
  });
});

it("rejects a request without licence confirmation before storage access", async () => {
  const { uploadFontFor } = await import("@/crm/font-upload");
  const actor = {} as import("@/crm/generation/actor").GenerationActor;
  expect(
    await uploadFontFor(
      actor,
      {
        siteId: "11111111-1111-4111-8111-111111111111",
        ...valid,
        licenceConfirmed: false,
      },
      "http://localhost:54631",
    ),
  ).toEqual({ ok: false });
});

it("refuses uploaded references to another organisation or storage origin", async () => {
  const { fontReferencesBelongTo } = await import("@/crm/font-upload");
  const { fixtureSpec } = await import("../renderer/helpers");
  const org = "11111111-1111-4111-8111-111111111111";
  const path = `org/${org}/22222222-2222-4222-8222-222222222222/font.woff2`;
  const url = `https://storage.example.invalid/storage/v1/object/public/media/${path}`;
  const spec = structuredClone(fixtureSpec("valid-small"));
  spec.design.tokens.fonts.heading = {
    family: "My Face",
    source: "upload",
    file: { path, url, licenceNote: "Licensed" },
  };
  expect(
    fontReferencesBelongTo(spec, org, "https://storage.example.invalid"),
  ).toBe(true);
  expect(
    fontReferencesBelongTo(
      spec,
      "33333333-3333-4333-8333-333333333333",
      "https://storage.example.invalid",
    ),
  ).toBe(false);
  expect(
    fontReferencesBelongTo(spec, org, "https://another.example.invalid"),
  ).toBe(false);
});
