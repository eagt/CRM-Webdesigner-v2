import type { FontFetcher } from "@/export/fonts";

/**
 * A `FontFetcher` for tests (P9.10): no network. It answers like Google's CSS
 * API for a modern browser: per weight, a `latin` and a `latin-ext` face on
 * `fonts.gstatic.com`, a `wOF2` file (the real container's first four bytes)
 * and an OFL text with the family's copyright line. `calls` records every
 * request, so a test can say what was asked and what was not.
 */
export interface MockFontFetcher extends FontFetcher {
  calls: { css: string[]; file: string[]; licence: string[] };
}

const SUBSETS: [string, string][] = [
  ["latin-ext", "U+0100-02BA, U+02BD-02C5"],
  ["latin", "U+0000-00FF, U+0131, U+0152-0153"],
];

export const WOFF2_MAGIC = [0x77, 0x4f, 0x46, 0x32];

/** The file at a gstatic address: `wOF2` then the address, so each address has its own bytes. */
export const woff2Bytes = (url: string): Uint8Array =>
  Uint8Array.from([...WOFF2_MAGIC, ...new TextEncoder().encode(url)]);

export const oflText = (family: string): string =>
  `Copyright 2020 The ${family} Project Authors (https://example.invalid/${encodeURIComponent(family)})\n\nThis Font Software is licensed under the SIL Open Font License, Version 1.1.\n`;

export function mockFontCss(
  requestUrl: string,
  options: { sameFilePerWeight?: boolean } = {},
): string {
  const url = new URL(requestUrl);
  const blocks: string[] = [];
  for (const param of url.searchParams.getAll("family")) {
    const [family, axes = ""] = param.split(":wght@");
    const slug = family.replace(/ /g, "").toLowerCase();
    for (const weight of axes.split(";").filter(Boolean)) {
      for (const [subset, range] of SUBSETS) {
        const file = options.sameFilePerWeight
          ? `${slug}-${subset}`
          : `${slug}-${subset}-${weight}`;
        blocks.push(
          `/* ${subset} */\n@font-face {\n  font-family: '${family}';\n  font-style: normal;\n  font-weight: ${weight};\n  font-display: swap;\n  src: url(https://fonts.gstatic.com/s/${slug}/v1/${file}.woff2) format('woff2');\n  unicode-range: ${range};\n}`,
        );
      }
    }
  }
  return blocks.join("\n");
}

export function mockFontFetcher(
  options: {
    sameFilePerWeight?: boolean;
    failOn?: "css" | "file" | "licence";
    css?: (url: string) => string;
    /** The bytes of every font file; default: `woff2Bytes(url)`. */
    fileBytes?: () => Uint8Array;
  } = {},
): MockFontFetcher {
  const calls = {
    css: [] as string[],
    file: [] as string[],
    licence: [] as string[],
  };
  return {
    calls,
    async css(url) {
      calls.css.push(url);
      if (options.failOn === "css") throw new Error("css down");
      return options.css ? options.css(url) : mockFontCss(url, options);
    },
    async file(url) {
      calls.file.push(url);
      if (options.failOn === "file") throw new Error("file down");
      return options.fileBytes ? options.fileBytes() : woff2Bytes(url);
    },
    async licence(family) {
      calls.licence.push(family);
      if (options.failOn === "licence") throw new Error("licence down");
      return oflText(family);
    },
  };
}
