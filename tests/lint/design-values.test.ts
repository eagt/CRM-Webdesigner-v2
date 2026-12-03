import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ESLint } from "eslint";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BREAKPOINTS, DEFAULT_TOKENS, OPTIONAL_BREAKPOINTS } from "@/spec";
import { tokensToCss, tokensToCssVariables } from "@/renderer";
import {
  ALLOWED_MEDIA_WIDTHS,
  TOKEN_NAMES,
  checkCss,
  checkDeclaration,
  checkMediaPrelude,
} from "../../tools/design-lint/design-values.mjs";
import { checkSectionStyles } from "../../tools/design-lint/check-css.mjs";

// P2.6: section components contain no hard-coded colours, fonts or spacing.
// Three layers are tested: the declaration policy (shared by both front
// ends), the CSS file checker, and the ESLint rule for TypeScript. See
// tools/design-lint/design-values.mjs for the policy and its allow-list.

// ---------------------------------------------------------------------------
// The contract with the renderer
// ---------------------------------------------------------------------------

describe("contract with the renderer and the spec", () => {
  it("allows exactly the custom properties tokensToCssVariables writes", () => {
    expect([...TOKEN_NAMES].sort()).toEqual(
      Object.keys(tokensToCssVariables(DEFAULT_TOKENS)).sort(),
    );
  });

  it("allows exactly the BREAKPOINTS and OPTIONAL_BREAKPOINTS widths", () => {
    expect([...ALLOWED_MEDIA_WIDTHS].sort((a, b) => a - b)).toEqual(
      [
        ...Object.values(BREAKPOINTS),
        ...Object.values(OPTIONAL_BREAKPOINTS),
      ].sort((a, b) => a - b),
    );
  });

  it("the generated stylesheet is the one place raw values are written (it fails the check)", () => {
    // Proves the check is not vacuous, and that tokens-css.ts is why it must
    // stay outside src/sections.
    expect(checkCss(tokensToCss(DEFAULT_TOKENS)).length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Declarations
// ---------------------------------------------------------------------------

const reported: [string, string][] = [
  // colours: hex, functions, named, system
  ["color", "#fff"],
  ["color", "#FF00AA"],
  ["background-color", "#12345678"],
  ["background", "#ffffff url(a.png) no-repeat"],
  ["color", "rgb(0 0 0)"],
  ["color", "rgba(0, 0, 0, 0.5)"],
  ["color", "hsl(210 50% 40%)"],
  ["color", "oklch(60% 0.2 250)"],
  ["color", "color(display-p3 1 0 0)"],
  ["color", "light-dark(white, black)"],
  ["color", "red"],
  ["color", "RebeccaPurple"],
  ["border", "1px solid black"],
  ["background", "linear-gradient(red, var(--color-primary))"],
  ["color", "CanvasText"],
  ["border-color", "grey"],
  ["fill", "#000"],
  ["color", "color-mix(in srgb, red 50%, var(--color-text))"],
  ["color", "color-mix(in srgb, #fff 8%, var(--color-background))"],
  ["color", "var(--space-16)"],
  // fonts
  ["font-family", "Inter"],
  ["font-family", '"Inter", sans-serif'],
  ["font-family", "Georgia, 'Times New Roman', serif"],
  ["font-family", "system-ui"],
  ["font-family", "monospace"],
  ["font-family", "var(--font-heading), Arial"],
  ["font-family", "var(--text-lg)"],
  ["font", "16px/1.5 Arial"],
  ["font", "bold Arial"],
  // spacing, sizes, font sizes
  ["margin", "16px"],
  ["margin", "0 auto 1rem"],
  ["margin-top", "-8px"],
  ["padding", "1.5rem"],
  ["padding", "0.5em 1em"],
  ["padding-inline", "2rem"],
  ["gap", "24px"],
  ["row-gap", "1rem"],
  ["column-gap", "2em"],
  ["width", "320px"],
  ["max-width", "40rem"],
  ["height", "3em"],
  ["min-height", "200px"],
  ["inset", "8px"],
  ["top", "1rem"],
  ["font-size", "16px"],
  ["font-size", "1.25rem"],
  ["font-size", "1.2em"],
  ["font-size", "large"],
  ["font-size", "calc(var(--text-base) + 2px)"],
  ["font-size", "var(--space-16)"],
  ["line-height", "1.4"],
  ["line-height", "24px"],
  ["letter-spacing", "0.05em"],
  ["padding", "5%"],
  ["margin", "calc(100% - 16px)"],
  ["padding", "clamp(1rem, 4vw, 3rem)"],
  ["padding", "var(--space-16, 1rem)"],
  ["padding", "10vh"],
  ["max-width", "72.5em"],
  ["border-width", "3px"],
  ["border-width", "thick"],
  ["border-radius", "8px"],
  ["border-radius", "9999px"],
  ["border-top-left-radius", "0.5rem"],
  ["border-radius", "var(--space-8)"],
  ["box-shadow", "0 1px 2px rgb(0 0 0 / 0.1)"],
  ["box-shadow", "0 0 0 2px var(--color-primary)"],
  ["box-shadow", "var(--space-8)"],
  ["text-shadow", "0 1px 0 var(--color-text)"],
  ["transition", "opacity 200ms ease"],
  ["transition-duration", "0.3s"],
  ["animation", "fade 1s var(--motion-easing)"],
  ["transition", "opacity var(--motion-duration) cubic-bezier(0.2, 0, 0, 1)"],
  ["transform", "translateY(8px)"],
  ["scroll-margin-top", "4rem"],
  ["column-width", "20rem"],
  ["grid-template-columns", "repeat(auto-fit, minmax(16rem, 1fr))"],
  // custom properties
  ["--hero-gap", "var(--space-16)"],
  ["--color-primary", "var(--color-text)"],
  ["margin", "var(--gap)"],
  ["color", "var(--color-brand)"],
  ["padding", "var(--space-12)"],
  ["padding", "var(--spacing-16)"],
  ["color", "var(--color-primary, red)"],
  ["color", "var(--color-primary, var(--color-text))"],
  ["color", "var(--${name})"],
  // !important and escapes
  ["color", "#fff !important"],
  ["color", "var(--color-text) !important"],
  ["padding", "16px ! important"],
  ["color", "\\72 ed"],
  ["font-family", "\\49 nter"],
  ["c\\6flor", "var(--color-text)"],
];

const allowed: [string, string][] = [
  // tokens
  ["color", "var(--color-text)"],
  ["color", "var(--color-primary)"],
  ["background-color", "var(--color-background)"],
  ["background", "var(--button-bg)"],
  ["border-color", "var(--button-border)"],
  ["color", "var(--button-fg)"],
  ["fill", "var(--color-primary)"],
  ["font-family", "var(--font-heading)"],
  ["font-family", "var(--font-body)"],
  ["font", "bold var(--text-lg)/var(--leading-tight) var(--font-heading)"],
  ["font-size", "var(--text-4xl)"],
  ["font-size", "calc(var(--text-base) * 1.2)"],
  ["line-height", "var(--leading-body)"],
  ["margin", "var(--space-16)"],
  ["margin", "0 auto"],
  ["padding", "var(--space-8) var(--space-24)"],
  ["padding", "calc(var(--space-16) * 2)"],
  ["margin-top", "calc(-1 * var(--space-8))"],
  ["gap", "clamp(var(--space-8), var(--space-16), var(--space-24))"],
  ["border-radius", "var(--radius-surface)"],
  ["border-radius", "var(--radius-control) var(--radius-control) 0 0"],
  ["box-shadow", "var(--shadow-surface)"],
  ["transition", "opacity var(--motion-duration) var(--motion-easing)"],
  ["transform", "translateY(var(--motion-distance))"],
  ["transition-duration", "var(--motion-duration)"],
  // colour keywords and mixes of tokens
  ["color", "currentColor"],
  ["background-color", "transparent"],
  ["border-color", "TRANSPARENT"],
  ["fill", "none"],
  ["color", "inherit"],
  ["font-family", "inherit"],
  ["font-size", "inherit"],
  [
    "background",
    "color-mix(in srgb, var(--color-primary) 8%, var(--color-background))",
  ],
  ["color", "color-mix(in oklab, var(--color-text) 70%, transparent)"],
  // documented allow-list
  ["margin", "0"],
  ["padding", "0px"],
  ["border", "1px solid var(--color-text)"],
  ["border-bottom", "2px solid var(--color-primary)"],
  ["border", "none"],
  ["outline", "2px solid var(--color-primary)"],
  ["outline-offset", "2px"],
  ["outline-offset", "-2px"],
  ["border-width", "1px"],
  ["width", "100%"],
  ["max-width", "100%"],
  ["height", "100%"],
  ["width", "calc(100% - var(--space-32))"],
  ["max-width", "65ch"],
  ["min-width", "20ch"],
  ["grid-template-columns", "repeat(auto-fit, minmax(24ch, 1fr))"],
  [
    "grid-template-columns",
    "repeat(auto-fit, minmax(calc(var(--space-96) * 3), 1fr))",
  ],
  ["grid-template-columns", "1fr 1fr"],
  ["grid-template-columns", "repeat(2, 50%)"],
  ["min-height", "100svh"],
  ["min-height", "60vh"],
  ["max-height", "80dvh"],
  ["width", "100vw"],
  ["inset", "0"],
  ["top", "50%"],
  ["transform", "translate(-50%, -50%)"],
  ["transform", "rotate(45deg) scale(1.05)"],
  ["object-position", "50% 50%"],
  ["border-radius", "50%"],
  ["border-radius", "0"],
  ["aspect-ratio", "16 / 9"],
  ["flex", "1 1 0"],
  ["z-index", "10"],
  ["opacity", "0.5"],
  ["font-weight", "700"],
  ["order", "2"],
  ["content", '"red"'],
  ["content", '"16px #fff"'],
  ["background-image", "url(img/hero.jpg)"],
  ["background-image", "url(data:image/svg+xml;utf8,<svg fill='%23fff'/>)"],
  ["display", "grid"],
  ["position", "relative"],
  ["animation-name", "fade"],
  ["tab-size", "4"],
  ["margin", "env(safe-area-inset-top)"],
];

describe("checkDeclaration", () => {
  it.each(reported)("reports %s: %s", (property, value) => {
    expect(checkDeclaration(property, value).length).toBeGreaterThan(0);
  });

  it.each(allowed)("accepts %s: %s", (property, value) => {
    expect(checkDeclaration(property, value)).toEqual([]);
  });

  it("names the replacement in the message", () => {
    expect(checkDeclaration("padding", "16px")[0]).toContain("var(--space-");
    expect(checkDeclaration("font-size", "16px")[0]).toContain("var(--text-");
    expect(checkDeclaration("color", "#fff")[0]).toContain("var(--color-");
    expect(checkDeclaration("font-family", "Inter")[0]).toContain(
      "var(--font-",
    );
    expect(checkDeclaration("transition", "opacity 1s")[0]).toContain(
      "var(--motion-duration)",
    );
    expect(checkDeclaration("color", "var(--color-brand)")[0]).toContain(
      "not a design token",
    );
  });

  it("still checks the value when !important is present", () => {
    const found = checkDeclaration("color", "#fff !important");
    expect(found.some((m) => m.includes("!important"))).toBe(true);
    expect(found.some((m) => m.includes("#fff"))).toBe(true);
  });

  it("is case-insensitive for properties, colours and units", () => {
    expect(checkDeclaration("COLOR", "RED").length).toBeGreaterThan(0);
    expect(checkDeclaration("Padding", "16PX").length).toBeGreaterThan(0);
    expect(
      checkDeclaration("-webkit-text-fill-color", "red").length,
    ).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Media queries
// ---------------------------------------------------------------------------

describe("checkMediaPrelude", () => {
  it.each([480, 640, 768, 1024, 1280, 1536])(
    "accepts (min-width: %ipx)",
    (n) => {
      expect(checkMediaPrelude(`(min-width: ${n}px)`)).toEqual([]);
      expect(checkMediaPrelude(`screen and (min-width:${n}px)`)).toEqual([]);
    },
  );

  it("accepts feature queries that do not measure the screen", () => {
    for (const q of [
      "(prefers-reduced-motion: reduce)",
      "(prefers-reduced-motion: no-preference) and (min-width: 768px)",
      "(hover: hover) and (pointer: fine)",
      "(forced-colors: active)",
      "print",
      "screen",
    ]) {
      expect(checkMediaPrelude(q)).toEqual([]);
    }
  });

  it.each([
    "(min-width: 600px)",
    "(min-width: 641px)",
    "(min-width: 40em)",
    "(min-width: 48rem)",
    "(min-width: 64.0px)",
    "(max-width: 639px)",
    "(max-width: 768px)",
    "(width >= 640px)",
    "(400px <= width <= 700px)",
    "(min-height: 640px)",
    "(min-width: calc(40rem))",
    "(min-aspect-ratio: 16/9)",
    "(min-resolution: 2dppx)",
    "(orientation: landscape) and (max-width: 1024px)",
  ])("reports %s", (query) => {
    expect(checkMediaPrelude(query).length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// CSS files (also CSS modules, which are plain CSS)
// ---------------------------------------------------------------------------

const goodCss = `
/* A section stylesheet: tokens only. Comments with #fff and 16px are ignored. */
.hero {
  display: grid;
  gap: var(--space-24);
  padding: var(--space-48) var(--space-16);
  color: var(--color-text);
  background: var(--color-background);
  font-family: var(--font-body);
  font-size: var(--text-base);
  line-height: var(--leading-body);
  max-width: 65ch;
  border-bottom: 1px solid var(--color-secondary);
}

.hero__title {
  font-family: var(--font-heading);
  font-size: var(--text-3xl);
  line-height: var(--leading-tight);
  margin: 0 0 var(--space-16);
}

.hero__cta {
  background: var(--button-bg);
  color: var(--button-fg);
  border: 1px solid var(--button-border);
  border-radius: var(--radius-control);
  transition: transform var(--motion-duration) var(--motion-easing);
}

.hero__cta:hover { transform: translateY(calc(-1 * var(--motion-distance))); }
.hero__cta:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 2px; }

.hero__image { width: 100%; aspect-ratio: 16 / 9; border-radius: var(--radius-surface); box-shadow: var(--shadow-surface); }
.hero__image[src*="#fff"] { object-fit: cover; }

@keyframes rise {
  from { opacity: 0; transform: translateY(var(--motion-distance)); }
  50% { opacity: 0.5; }
  to { opacity: 1; transform: none; }
}

@media (min-width: 768px) {
  .hero { grid-template-columns: 1fr 1fr; padding-block: var(--space-96); }
  @media (prefers-reduced-motion: no-preference) {
    .hero__cta { transition: none; }
  }
}

@media (min-width: 1280px) {
  .hero__title { font-size: var(--text-4xl); }
}

.hero { &:hover { color: var(--color-primary); } & .hero__title { margin: 0; } }
`;

describe("checkCss", () => {
  it("accepts a stylesheet that uses tokens and the allow-list", () => {
    expect(checkCss(goodCss)).toEqual([]);
  });

  it("reports each hard-coded value with its line", () => {
    const css = [
      ".a {", //                       1
      "  color: #fff;", //             2
      "  padding: 16px;", //           3
      "  font-family: Inter, sans-serif;", // 4
      "  background: red;", //         5
      "  margin: var(--space-16);", // 6 (fine)
      "}",
      "@media (max-width: 639px) {", // 8
      "  .b { gap: 1rem }", //         9, last declaration without `;`
      "}",
    ].join("\n");
    const found = checkCss(css);
    expect(found.map((f) => f.line)).toEqual([2, 3, 4, 5, 8, 9]);
  });

  it("reports a media query on a number that is not a breakpoint", () => {
    expect(
      checkCss("@media (min-width: 700px) { .a { margin: 0 } }"),
    ).toHaveLength(1);
    expect(checkCss("@media (min-width: 640px) { .a { margin: 0 } }")).toEqual(
      [],
    );
    expect(
      checkCss("@container (min-width: 400px) { .a { margin: 0 } }"),
    ).toHaveLength(1);
  });

  it("reports a custom property outside the contract, in use or in declaration", () => {
    expect(checkCss(".a { margin: var(--gap); }")).toHaveLength(1);
    expect(checkCss(".a { --gap: var(--space-16); }")).toHaveLength(1);
    expect(checkCss(".a { margin: var(--space-16); }")).toEqual([]);
    expect(
      checkCss("@property --x { syntax: '*'; inherits: false; }"),
    ).toHaveLength(1);
  });

  it("reports @import and @font-face", () => {
    expect(checkCss('@import url("https://fonts.example/css");')).toHaveLength(
      1,
    );
    expect(checkCss('@import "other.css";')).toHaveLength(1);
    expect(
      checkCss('@font-face { font-family: "X"; src: url(x.woff2); }').length,
    ).toBeGreaterThan(0);
  });

  it("cannot be bypassed by !important, escapes, comments or odd layout", () => {
    expect(checkCss(".a { color: #fff !important; }").length).toBeGreaterThan(
      0,
    );
    expect(checkCss(".a { padding: 16px!important }").length).toBeGreaterThan(
      0,
    );
    expect(checkCss(".a { color: \\72 ed; }")).toHaveLength(1);
    // A comment splits a word in two: `re d` is not a colour, so a colour
    // property refuses it (it takes tokens only).
    expect(checkCss(".a { color: re/**/d; }")).toHaveLength(1);
    expect(checkCss(".a { color: /* x */ #fff; }")).toHaveLength(1);
    expect(checkCss(".a{color:#fff;padding:16px}")).toHaveLength(2);
    expect(checkCss(".a {\n  color\n  :\n  #fff\n}")).toHaveLength(1);
    expect(
      checkCss(
        ".a { background: url(data:image/png;base64,AA==); color: #fff }",
      ),
    ).toHaveLength(1);
    expect(checkCss('.a { content: "}"; padding: 16px; }')).toHaveLength(1);
    expect(checkCss(".a { COLOR: RED; PADDING: 16PX }")).toHaveLength(2);
  });

  it("does not read selectors or keyframe selectors as declarations", () => {
    expect(
      checkCss('a:hover, .x[data-a="b:c"], 50% { margin: var(--space-4); }'),
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The CSS check over a folder: `.module.css`, other formats, exit code
// ---------------------------------------------------------------------------

describe("section style files", () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });
  const sections = (files: Record<string, string>) => {
    const dir = mkdtempSync(path.join(tmpdir(), "p26-sections-"));
    dirs.push(dir);
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      writeFileSync(path.join(dir, name), content);
    }
    return dir;
  };

  it("src/sections itself is clean", () => {
    expect(checkSectionStyles()).toEqual([]);
  });

  it("checks .css and .module.css files at any depth", () => {
    const dir = sections({
      "hero/hero.css": ".a { color: #fff; }",
      "hero/variants/split.module.css": ".b { padding: 16px; }",
      "footer/footer.module.css": ".c { margin: var(--space-8); }",
    });
    const found = checkSectionStyles(dir);
    expect(found.map((f) => path.basename(f.file)).sort()).toEqual([
      "hero.css",
      "split.module.css",
    ]);
  });

  it("refuses style formats the check cannot read", () => {
    const dir = sections({
      "hero/hero.scss": ".a { color: $brand; }",
      "hero/hero.less": ".a { color: @brand; }",
    });
    expect(checkSectionStyles(dir)).toHaveLength(2);
  });

  it("the command exits 1 with file:line messages, and 0 when clean", () => {
    const bad = sections({ "hero/hero.module.css": ".a {\n  color: #fff;\n}" });
    const good = sections({
      "hero/hero.css": ".a { color: var(--color-text); }",
    });
    const run = (dir: string) =>
      execFileSync(process.execPath, ["tools/design-lint/check-css.mjs", dir], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
    expect(() => run(good)).not.toThrow();
    try {
      run(bad);
      expect.unreachable("the command should fail");
    } catch (error) {
      const { status, stderr } = error as { status: number; stderr: string };
      expect(status).toBe(1);
      expect(stderr).toContain("hero.module.css:2");
      expect(stderr).toContain("#fff");
    }
  });
});

// ---------------------------------------------------------------------------
// The ESLint rule (TypeScript side), run through the real config
// ---------------------------------------------------------------------------

const eslint = new ESLint();
const RULE = "design/no-hardcoded-design-values";

// The first lint loads the whole config and TypeScript (about 2 s on an idle
// machine, over 5 s on a busy one); later ones take milliseconds. Pay that
// once here, under its own limit, so it is never charged to the first case.
beforeAll(async () => {
  await eslint.lintText("", { filePath: "src/sections/warm-up.tsx" });
}, 60_000);

async function designMessages(
  filePath: string,
  code: string,
): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((m) => m.ruleId === RULE).map((m) => m.message);
}

const SECTION = "src/sections/hero/Hero.tsx";
const jsx = (style: string) =>
  `export const Hero = () => <section style={${style}} />;`;

const tsxReported: [string, string][] = [
  ["hex colour", jsx(`{ color: "#fff" }`)],
  ["rgb colour", jsx(`{ backgroundColor: "rgb(0 0 0)" }`)],
  ["named colour", jsx(`{ color: "red" }`)],
  ["font name", jsx(`{ fontFamily: "Inter, sans-serif" }`)],
  ["font stack", jsx(`{ fontFamily: '"Helvetica Neue", Arial, sans-serif' }`)],
  ["px string", jsx(`{ padding: "16px" }`)],
  ["rem string", jsx(`{ margin: "1rem 0" }`)],
  ["em gap", jsx(`{ gap: "2em" }`)],
  ["number is px", jsx(`{ padding: 16 }`)],
  ["negative number is px", jsx(`{ marginTop: -8 }`)],
  ["width number", jsx(`{ width: 320 }`)],
  ["height number", jsx(`{ height: 48 }`)],
  ["inset", jsx(`{ inset: "8px" }`)],
  ["font size", jsx(`{ fontSize: 14 }`)],
  ["font size rem", jsx(`{ fontSize: "1.25rem" }`)],
  ["unitless line height", jsx(`{ lineHeight: 1.4 }`)],
  ["custom property outside the contract", jsx(`{ margin: "var(--gap)" }`)],
  [
    "custom property with a fallback",
    jsx(`{ color: "var(--color-primary, #000)" }`),
  ],
  ["custom property declared", jsx(`{ "--gap": "var(--space-16)" }`)],
  [
    "!important is not valid but is still checked",
    jsx(`{ color: "#fff !important" }`),
  ],
  ["template literal with a hex", jsx("{ color: `#fff` }")],
  [
    "template literal built from parts",
    jsx("{ color: `rgb(${r}, ${g}, ${b})` }"),
  ],
  ["template literal px", jsx("{ padding: `${n}px` }")],
  [
    "template literal with the wrong family",
    jsx("{ padding: `var(--gap-${n})` }"),
  ],
  [
    "template literal with a fallback",
    jsx("{ padding: `var(--space-${n}, 16px)` }"),
  ],
  ["concatenation", jsx(`{ color: "#" + hex }`)],
  ["variable", jsx(`{ color: props.color }`)],
  ["identifier", jsx(`{ padding: gap }`)],
  ["call", jsx(`{ padding: px(16) }`)],
  ["tagged template", jsx("{ color: css`#fff` }")],
  [
    "conditional with a bad branch",
    jsx(`{ color: dark ? "var(--color-text)" : "#000" }`),
  ],
  ["logical with a bad branch", jsx(`{ padding: wide || "24px" }`)],
  ["as const", jsx(`{ color: "#fff" as const }`)],
  ["spread", jsx(`{ ...extra }`)],
  ["computed key", jsx(`{ [key]: "var(--space-8)" }`)],
  ["nested object", jsx(`{ color: { a: 1 } }`)],
  [
    "style from a variable",
    `const s = { color: "#fff" };\nexport const A = () => <p style={s} />;`,
  ],
  [
    "style from props",
    `export const A = (p: { style: object }) => <p style={p.style} />;`,
  ],
  ["style as a string", `export const A = () => <p style="color: red" />;`],
  ["boolean", jsx(`{ color: true }`)],
  [
    "CSSProperties const",
    `import type { CSSProperties } from "react";\nconst s: CSSProperties = { color: "#fff" };\nexport const x = s;`,
  ],
  [
    "React.CSSProperties const",
    `import type React from "react";\nconst s: React.CSSProperties = { padding: 16 };\nexport const x = s;`,
  ],
  [
    "CSSProperties map",
    `import type { CSSProperties } from "react";\nconst s: Record<string, CSSProperties> = { a: { color: "red" } };\nexport const x = s;`,
  ],
  [
    "satisfies CSSProperties",
    `import type { CSSProperties } from "react";\nexport const s = { color: "red" } satisfies CSSProperties;`,
  ],
  [
    "as CSSProperties",
    `import type { CSSProperties } from "react";\nexport const s = { color: "red" } as CSSProperties;`,
  ],
  [
    "style key in createElement",
    `import { createElement } from "react";\nexport const x = createElement("p", { style: { color: "red" } });`,
  ],
  [
    "DOM style assignment",
    `export function f(el: HTMLElement) { el.style.color = "red"; }`,
  ],
  [
    "DOM style assignment px",
    `export function f(el: HTMLElement) { el.style.padding = "16px"; }`,
  ],
  [
    "DOM cssText",
    `export function f(el: HTMLElement) { el.style.cssText = "color: var(--color-text)"; }`,
  ],
  [
    "DOM setProperty",
    `export function f(el: HTMLElement) { el.style.setProperty("color", "#fff"); }`,
  ],
  [
    "DOM setProperty dynamic name",
    `export function f(el: HTMLElement, n: string) { el.style.setProperty(n, "var(--color-text)"); }`,
  ],
  [
    "style element",
    "export const A = () => <style>{`.a { color: var(--color-text) }`}</style>;",
  ],
  ["scss import", `import "./hero.scss";\nexport const x = 1;`],
  [
    "less module import",
    `import styles from "./hero.module.less";\nexport const x = styles;`,
  ],
  [
    "package css import",
    `import "some-library/styles.css";\nexport const x = 1;`,
  ],
  [
    "css import from another folder",
    `import "../../app/globals.css";\nexport const x = 1;`,
  ],
  [
    "css import from the renderer",
    `import "@/renderer/theme.css";\nexport const x = 1;`,
  ],
  ["css re-export", `export * from "../../app/globals.css";`],
];

const tsxAllowed: [string, string][] = [
  ["colour token", jsx(`{ color: "var(--color-text)" }`)],
  ["spacing token", jsx(`{ padding: "var(--space-16) var(--space-24)" }`)],
  ["font token", jsx(`{ fontFamily: "var(--font-heading)" }`)],
  [
    "text token",
    jsx(`{ fontSize: "var(--text-xl)", lineHeight: "var(--leading-tight)" }`),
  ],
  [
    "button tokens",
    jsx(`{ background: "var(--button-bg)", color: "var(--button-fg)" }`),
  ],
  ["zero", jsx(`{ margin: 0, padding: "0" }`)],
  [
    "unitless properties",
    jsx(`{ opacity: 0.5, zIndex: 2, flex: 1, fontWeight: 700 }`),
  ],
  ["percent size", jsx(`{ width: "100%", height: "50%" }`)],
  ["measure", jsx(`{ maxWidth: "65ch" }`)],
  [
    "hairline",
    jsx(
      `{ borderWidth: 1, borderStyle: "solid", borderColor: "var(--color-secondary)" }`,
    ),
  ],
  [
    "transparent and currentColor",
    jsx(`{ background: "transparent", color: "currentColor" }`),
  ],
  ["no-expression template", jsx("{ padding: `var(--space-8)` }")],
  ["token template for a closed set", jsx("{ gap: `var(--space-${gap})` }")],
  [
    "conditional of tokens",
    jsx(`{ color: dark ? "var(--color-background)" : "var(--color-text)" }`),
  ],
  ["logical with a token", jsx(`{ padding: wide && "var(--space-48)" }`)],
  ["undefined and null", jsx(`{ color: undefined, padding: null }`)],
  ["as const token", jsx(`{ color: "var(--color-text)" as const }`)],
  [
    "motion tokens",
    jsx(
      `{ transition: "opacity var(--motion-duration) var(--motion-easing)" }`,
    ),
  ],
  [
    "class names",
    `export const A = () => <p className="hero__title">Colour: #fff, 16px</p>;`,
  ],
  [
    "text content and props",
    `export const A = (p: { color: string }) => <p title="red">{p.color}</p>;`,
  ],
  [
    "object that is not a style",
    `export const o = { color: "#fff", padding: 16 };`,
  ],
  ["style key that is not an object", `export const o = { style: "bold" };`],
  [
    "CSSProperties with tokens",
    `import type { CSSProperties } from "react";\nexport const s: CSSProperties = { color: "var(--color-text)", padding: 0 };`,
  ],
  ["plain css import", `import "./hero.css";\nexport const x = 1;`],
  [
    "css module import",
    `import styles from "./hero.module.css";\nexport const x = styles;`,
  ],
  [
    "css from a sibling folder in sections",
    `import "../shared/card.css";\nexport const x = 1;`,
  ],
  [
    "DOM style with a token",
    `export function f(el: HTMLElement) { el.style.color = "var(--color-text)"; el.style.setProperty("margin", "var(--space-8)"); }`,
  ],
  ["a DOM style read", `export const f = (el: HTMLElement) => el.style.color;`],
  ["other imports", `import { x } from "@/spec";\nimport y from "./y";`],
];

describe("design/no-hardcoded-design-values (src/sections)", () => {
  it.each(tsxReported)("reports %s", async (_name, code) => {
    expect((await designMessages(SECTION, code)).length).toBeGreaterThan(0);
  });

  it.each(tsxAllowed)("accepts %s", async (_name, code) => {
    expect(await designMessages(SECTION, code)).toEqual([]);
  });

  it("applies to .ts files and nested folders under src/sections", async () => {
    const code = `export const s = { style: { color: "#fff" } };`;
    expect(
      await designMessages("src/sections/hero/variants/split.ts", code),
    ).toHaveLength(1);
    expect(
      await designMessages(
        "src/sections/footer/Footer.tsx",
        jsx(`{ padding: 8 }`),
      ),
    ).toHaveLength(1);
  });

  it("reports one message per bad value, with the replacement named", async () => {
    const found = await designMessages(
      SECTION,
      jsx(`{ color: "#fff", padding: 16, fontFamily: "Inter" }`),
    );
    expect(found).toHaveLength(3);
    expect(found[0]).toContain("var(--color-");
    expect(found[1]).toContain("var(--space-");
    expect(found[2]).toContain("var(--font-");
  });

  it("leaves test files in src/sections alone (they never ship)", async () => {
    const code = jsx(`{ color: "#fff", padding: 16 }`);
    expect(
      await designMessages("src/sections/hero/Hero.test.tsx", code),
    ).toEqual([]);
    expect(
      await designMessages("src/sections/hero/Hero.spec.ts", code),
    ).toEqual([]);
  });
});

describe("design/no-hardcoded-design-values (outside src/sections)", () => {
  const raw = jsx(`{ color: "#fff", padding: 16, fontFamily: "Inter" }`);
  const rawCss = [
    `export const css = "body { color: #fff; padding: 16px }";`,
    `export const o = { "--color-primary": "#2563eb", "--space-16": "1rem" };`,
    `export const el = (e: HTMLElement) => { e.style.color = "red"; };`,
    `import "../../app/globals.css";`,
    `import "./theme.scss";`,
  ].join("\n");

  it.each([
    "src/renderer/tokens-css.ts",
    "src/renderer/page.tsx",
    "src/editor/panel.tsx",
    "src/crm/review.tsx",
    "src/export/build.ts",
    "src/spec/color.ts",
    "src/app/page.tsx",
    "src/app/layout.tsx",
    "tests/renderer/tokens-css.test.ts",
  ])("%s may write raw values", async (filePath) => {
    expect(await designMessages(filePath, raw)).toEqual([]);
    expect(await designMessages(filePath, rawCss)).toEqual([]);
  });
});
