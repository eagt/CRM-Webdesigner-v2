import { expect, it } from "vitest";
import { renderPreviewDocument } from "@/editor/preview-document";
import { siteSpecSchema } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";

it("renders an uploaded font face in the editor preview", () => {
  const raw = structuredClone(fixtureSpec("valid-small"));
  const path =
    "org/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/font.woff2";
  const url = `https://storage.example.invalid/storage/v1/object/public/media/${path}`;
  raw.design.tokens.fonts.heading = {
    family: "My Face",
    source: "upload",
    file: { path, url, licenceNote: "Licensed" },
  };
  const html = renderPreviewDocument(siteSpecSchema.parse(raw), "", []).html;
  expect(html).toContain("@font-face");
  expect(html).toContain(url);
});
