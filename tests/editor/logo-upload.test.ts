import { describe, expect, it } from "vitest";
import { altFromFileName } from "@/editor/logo-upload";

// P3.19: the logo's alt text comes from its file name, so nobody has to type it.

describe("altFromFileName", () => {
  it("drops the extension and turns dashes and underscores into spaces", () => {
    expect(altFromFileName("solart-gold-circle-S.png")).toBe(
      "solart gold circle S",
    );
    expect(altFromFileName("Studio_North.logo.webp")).toBe("Studio North logo");
    expect(altFromFileName("Shop Front.PNG")).toBe("Shop Front");
  });

  it("falls back to Logo when nothing readable is left", () => {
    expect(altFromFileName(".png")).toBe("Logo");
    expect(altFromFileName("---.png")).toBe("Logo");
    expect(altFromFileName("")).toBe("Logo");
  });
});
