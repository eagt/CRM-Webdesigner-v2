// P2.6: the no-hard-coded-design-values check. Pure functions, no dependency.
//
// One policy, two front ends. The CSS checker in this file reads plain `.css`
// and `.module.css` files; the ESLint rule (`eslint-plugin.mjs`) reads inline
// `style` objects in `.ts`/`.tsx` and calls the same `checkDeclaration`, so
// the two cannot disagree. Both apply to `src/sections` only (see
// `src/sections/README.md` and `docs/testing.md`).
//
// The policy (CLAUDE.md, principle 3: design is constrained by tokens):
//
// - Colours, fonts and spacing come from the custom properties the renderer
//   writes (`TOKEN_GROUPS`, the contract in `src/renderer/README.md`), never
//   from a literal. Any other `--*` name is reported; a section may not declare
//   a custom property either, because it could shadow a token.
// - `@media` takes `(min-width: Npx)` with N one of `ALLOWED_MEDIA_WIDTHS` and
//   nothing else that measures the screen. Feature queries such as
//   `prefers-reduced-motion` are not about size and pass.
// - A short, documented allow-list covers what the tokens do not offer (zero,
//   `%` for layout sizes, 1px/2px strokes, `ch` for a reading measure, viewport
//   units for hero heights, `fr`, angles). Every entry has its reason below.
//
// This is a static check, not a proof: it reads the text of a declaration. It
// cannot see what a CSS custom property or a prop will hold at run time, which
// is why those forms are refused instead of trusted.

/**
 * The custom properties a section may use, by group. The group is the first
 * word after `--`. This must equal the keys of `tokensToCssVariables`
 * (`src/renderer/tokens-css.ts`); `tests/lint/design-values.test.ts` fails if
 * they drift apart.
 */
export const TOKEN_GROUPS = {
  color: [
    "primary",
    "secondary",
    "background",
    "text",
    "success",
    "warning",
    "error",
    "info",
  ],
  font: ["heading", "body"],
  text: ["sm", "base", "lg", "xl", "2xl", "3xl", "4xl"],
  leading: ["body", "tight"],
  space: ["4", "8", "16", "24", "32", "48", "64", "96"],
  radius: ["control", "surface"],
  shadow: ["surface", "raised"],
  button: ["bg", "fg", "border"],
  motion: ["duration", "distance", "easing"],
};

/** Every allowed custom property name, for example `--space-16`. */
export const TOKEN_NAMES = Object.entries(TOKEN_GROUPS).flatMap(
  ([group, names]) => names.map((name) => `--${group}-${name}`),
);
const TOKEN_SET = new Set(TOKEN_NAMES);

/**
 * The `min-width` values (px) an `@media` query may use: `BREAKPOINTS` and
 * `OPTIONAL_BREAKPOINTS` in `src/spec/breakpoints.ts` (checked by the test).
 */
export const ALLOWED_MEDIA_WIDTHS = [480, 640, 768, 1024, 1280, 1536];

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

// Private-use characters stand in for text that has been dealt with, so the
// scans below cannot match inside it. A letter says what a `var()` was.
const GROUP_LETTER = {
  color: "a",
  font: "b",
  text: "c",
  leading: "d",
  space: "e",
  radius: "f",
  shadow: "g",
  button: "h",
  motion: "i",
};
/** A value that has already been reported. */
const BAD = "x";
const mark = (/** @type {string} */ letter) => `${letter}`;
const markRe = (/** @type {string} */ letter) =>
  new RegExp(`\\uE000${letter}\\uE001`, "g");

/**
 * Replaces every `name(...)` call (balanced parentheses) with what `replacer`
 * returns for its inner text. `nameSource` is a regex source, so `a|b` works.
 * @param {string} value
 * @param {string} nameSource
 * @param {(inner: string) => string} replacer
 */
function replaceCalls(value, nameSource, replacer) {
  const re = new RegExp(`(?<![\\w-])(?:${nameSource})\\(`, "gi");
  let out = "";
  let last = 0;
  let match;
  while ((match = re.exec(value))) {
    const open = match.index + match[0].length;
    let depth = 1;
    let i = open;
    for (; i < value.length && depth > 0; i++) {
      if (value[i] === "(") depth++;
      else if (value[i] === ")") depth--;
    }
    const inner = value.slice(open, depth === 0 ? i - 1 : i);
    out += value.slice(last, match.index) + replacer(inner);
    last = i;
    re.lastIndex = i;
  }
  return out + value.slice(last);
}

/** @param {string} text */
function shorten(text) {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > 60 ? `${t.slice(0, 57)}...` : t;
}

/**
 * Lower-cased property name without a vendor prefix; custom properties are
 * kept as written.
 * @param {string} property
 */
function normaliseProperty(property) {
  const p = property.trim();
  if (p.startsWith("--")) return p;
  return p.toLowerCase().replace(/^-(?:webkit|moz|ms|o)-/, "");
}

// ---------------------------------------------------------------------------
// Colours
// ---------------------------------------------------------------------------

// The 148 named colours of CSS Color 4, then the system colours (a forced-
// colours stylesheet is the browser's job, not a section's).
const COLOR_NAMES = (
  "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown " +
  "burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan " +
  "darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid " +
  "darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet " +
  "deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro " +
  "ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki " +
  "lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow " +
  "lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray " +
  "lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine " +
  "mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise " +
  "mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab " +
  "orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru " +
  "pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown " +
  "seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan " +
  "teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen " +
  "canvas canvastext linktext visitedtext activetext buttonface buttontext buttonborder field fieldtext " +
  "highlight highlighttext selecteditem selecteditemtext mark marktext graytext accentcolor accentcolortext"
).split(" ");

const NAMED_COLOR_RE = new RegExp(
  `(?<![\\w-])(?:${COLOR_NAMES.join("|")})(?![\\w-]|\\()`,
  "gi",
);
const COLOR_FUNCTIONS =
  "rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|device-cmyk|light-dark|contrast-color";

/** Keywords every property accepts. */
const WIDE_KEYWORDS = "inherit|initial|unset|revert|revert-layer";

// ---------------------------------------------------------------------------
// Lengths: what is reported and the allow-list
// ---------------------------------------------------------------------------

const LENGTH_UNITS = new Set(
  (
    "px rem em ex ch cap ic lh rlh rex rch rcap ric cm mm q in pt pc " +
    "vw vh vi vb vmin vmax svw svh svi svb svmin svmax lvw lvh lvi lvb lvmin lvmax " +
    "dvw dvh dvi dvb dvmin dvmax cqw cqh cqi cqb cqmin cqmax"
  ).split(" "),
);
const VIEWPORT_UNITS = new Set(
  (
    "vw vh vi vb vmin vmax svw svh svi svb svmin svmax lvw lvh lvi lvb lvmin lvmax " +
    "dvw dvh dvi dvb dvmin dvmax"
  ).split(" "),
);
const TIME_UNITS = new Set(["s", "ms"]);
// Not lengths, so they pass: `fr` (a share of a grid, not a size), angles and
// resolution. Everything else with a unit is a length or a time.

// A number with a unit. The look-behind keeps it out of identifiers and hex
// colours (`h1`, `col-2`, `#1a2b3c`) and out of the markers above.
const NUMBER_WITH_UNIT_RE =
  /(?<![\w.#-])([+-]?)(\d*\.?\d+(?:e[+-]?\d+)?)(%|[a-z]+)(?![\w-])/gi;

const isRadius = (/** @type {string} */ p) => /radius$/.test(p);
const isStroke = (/** @type {string} */ p) =>
  /^(?:border|outline|column-rule)(?:-|$)/.test(p) && !isRadius(p);

// `%` is a share of the parent, so it is allowed where the property is a
// size or a position. Not in margin, padding, gap or font-size, where it
// would be a spacing value in disguise.
const PERCENT_PROPERTIES =
  /^(?:inset(?:-.*)?|top|right|bottom|left|(?:min-|max-)?(?:width|height|inline-size|block-size)|flex-basis|translate|scale|transform|transform-origin|(?:background|mask|object)-(?:position|size)|clip-path|grid-template-(?:columns|rows)|grid-auto-(?:columns|rows))$/;
const SIZE_PROPERTIES =
  /^(?:min-|max-)?(?:width|height|inline-size|block-size)$/;
const MEASURE_PROPERTIES =
  /^(?:(?:min-|max-)?(?:width|inline-size)|flex-basis|grid-template-columns|grid-auto-columns)$/;

/**
 * Why a length is fine, or null when it is not.
 * @param {string} prop
 * @param {string} unit lower case
 * @param {number} n
 */
function lengthIsAllowed(prop, unit, n) {
  // A share of the parent in a size or position property; a circle (50%).
  if (unit === "%") {
    return PERCENT_PROPERTIES.test(prop) || (isRadius(prop) && n === 50);
  }
  if (TIME_UNITS.has(unit)) return false;
  // A hairline or a focus ring: 1px and 2px, in border and outline
  // properties only (outline-offset can be negative to sit inside).
  if (unit === "px" && isStroke(prop))
    return Math.abs(n) === 1 || Math.abs(n) === 2;
  // A hero that fills the screen: viewport units, in width and height only.
  if (VIEWPORT_UNITS.has(unit)) return SIZE_PROPERTIES.test(prop);
  // A reading measure (`max-width: 65ch`) and a grid column that is wide
  // enough for N characters: `ch`, in width-like properties only.
  if (unit === "ch") return MEASURE_PROPERTIES.test(prop);
  return false;
}

/** @param {string} prop */
function sizeHint(prop) {
  if (prop === "font-size") return "Use var(--text-sm|base|lg|xl|2xl|3xl|4xl).";
  if (isRadius(prop))
    return "Use var(--radius-control) or var(--radius-surface).";
  if (prop === "box-shadow" || prop === "text-shadow")
    return "Use var(--shadow-surface) or var(--shadow-raised).";
  return "Use var(--space-4|8|16|24|32|48|64|96), or calc() of them.";
}

// ---------------------------------------------------------------------------
// The per-property rules that go beyond "no literals"
// ---------------------------------------------------------------------------

/**
 * Properties that take exactly one kind of token. For these, anything that is
 * not that token (or a listed keyword) is reported, which also catches names
 * the literal scans cannot know (a font name, a new colour keyword).
 * @param {string} prop
 * @returns {null | { what: string, groups: string[], words: string, numbers: boolean, math: boolean, marks: string, hint: string }}
 */
function exclusiveRule(prop) {
  if (prop === "font-family") {
    return {
      what: "font",
      groups: ["font"],
      words: WIDE_KEYWORDS,
      numbers: false,
      math: false,
      marks: ",",
      hint: "Use var(--font-heading) or var(--font-body).",
    };
  }
  if (prop === "font") {
    return {
      what: "font",
      groups: ["font", "text", "leading"],
      words: `${WIDE_KEYWORDS}|normal|bold|bolder|lighter|italic|oblique|small-caps`,
      numbers: true,
      math: false,
      marks: ",/",
      hint: "Use var(--font-*), var(--text-*) and var(--leading-*), or the longhand properties.",
    };
  }
  if (/(?:^|-)color$|^(?:fill|stroke)$/.test(prop)) {
    return {
      what: "colour",
      groups: ["color", "button"],
      words: `${WIDE_KEYWORDS}|transparent|currentcolor${/^(?:fill|stroke)$/.test(prop) ? "|none" : ""}`,
      numbers: false,
      math: false,
      marks: ",",
      hint: "Use var(--color-*) or var(--button-bg|fg|border), or color-mix() of them.",
    };
  }
  if (prop === "font-size") {
    return {
      what: "font size",
      groups: ["text"],
      words: WIDE_KEYWORDS,
      numbers: true,
      math: true,
      marks: ",",
      hint: sizeHint(prop),
    };
  }
  if (prop === "line-height") {
    return {
      what: "line height",
      groups: ["leading"],
      words: `${WIDE_KEYWORDS}|normal`,
      numbers: false,
      math: true,
      marks: ",",
      hint: "Use var(--leading-body) or var(--leading-tight).",
    };
  }
  if (isRadius(prop)) {
    return {
      what: "corner radius",
      groups: ["radius"],
      words: WIDE_KEYWORDS,
      numbers: true,
      math: true,
      marks: ",/",
      hint: sizeHint(prop),
    };
  }
  if (prop === "box-shadow") {
    return {
      what: "shadow",
      groups: ["shadow"],
      words: `${WIDE_KEYWORDS}|none`,
      numbers: false,
      math: false,
      marks: ",",
      hint: sizeHint(prop),
    };
  }
  return null;
}

/**
 * What is left of a value after the allowed parts are removed. Empty means the
 * value is made only of allowed parts.
 * @param {string} value
 * @param {NonNullable<ReturnType<typeof exclusiveRule>>} rule
 */
function leftover(value, rule) {
  let r = value.replace(markRe(BAD), "");
  for (const group of rule.groups) {
    r = r.replace(
      markRe(GROUP_LETTER[/** @type {keyof typeof GROUP_LETTER} */ (group)]),
      "",
    );
  }
  r = r.replace(new RegExp(`(?<![\\w-])(?:${rule.words})(?![\\w-])`, "gi"), "");
  if (rule.math) r = r.replace(/(?<![\w-])(?:calc|min|max|clamp)\(/gi, "(");
  if (rule.numbers) {
    r = r.replace(/[+-]?\d*\.?\d+(?:e[+-]?\d+)?(?:%|[a-z]+)?/gi, "");
  }
  const operators = rule.math ? "*+\\-" : "";
  const marks = rule.marks.replace(/[\\\]^-]/g, "\\$&");
  r = r.replace(new RegExp(`[\\s()${marks}${operators}/]`, "g"), "");
  return r;
}

// ---------------------------------------------------------------------------
// checkDeclaration
// ---------------------------------------------------------------------------

/**
 * Problems in one declaration, as human-readable messages (empty when it is
 * fine). `property` and `value` are CSS text: `padding`, `var(--space-16)`.
 * The inline-style rule converts camelCase keys and numbers to this form first.
 * @param {string} property
 * @param {string} value
 * @returns {string[]}
 */
export function checkDeclaration(property, value) {
  /** @type {string[]} */
  const problems = [];
  const prop = normaliseProperty(property);
  const text = String(value);
  const label = `\`${prop}: ${shorten(text)}\``;

  // A CSS escape can spell any name or colour (`\72 ed` is `red`), so the
  // text cannot be trusted. Nothing in a section needs one.
  if (/\\/.test(prop) || /\\/.test(text)) {
    return [
      `CSS escapes are not allowed in section styles, they hide values from the check (${label}).`,
    ];
  }

  if (prop.startsWith("--")) {
    return [
      `Sections do not declare custom properties (\`${prop}\`): the tokens are written by the renderer, and a local one could shadow them. Use a class or modifier instead.`,
    ];
  }

  let v = text.replace(/\/\*[\s\S]*?\*\//g, " ").trim();

  // `!important` defeats the cascade the tokens and the reduced-motion rule
  // rely on. It is reported, and stripped so the value is still checked.
  if (/!\s*important/i.test(v)) {
    problems.push(
      `\`!important\` is not allowed in section styles (${label}); fix the specificity instead.`,
    );
    v = v.replace(/!\s*important/gi, "").trim();
  }

  const exclusive = exclusiveRule(prop);
  const keepsStrings = prop === "font-family" || prop === "font";

  // url() holds no design value (and a string is text, not a colour).
  v = replaceCalls(v, "url", () => "url()");
  if (!keepsStrings) {
    v = v.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""');
  }

  // var(): the name must be a token and there must be no fallback (a
  // fallback is a literal in disguise).
  v = replaceCalls(v, "var", (inner) => {
    const named = /^\s*(--[A-Za-z0-9_-]+)\s*$/.exec(inner);
    if (!named) {
      problems.push(
        `var() with a fallback or a computed name is not allowed (${label}); tokens always exist, so write var(--name) alone.`,
      );
      return mark(BAD);
    }
    const name = named[1];
    if (!TOKEN_SET.has(name)) {
      problems.push(
        `\`${name}\` is not a design token (${label}). The contract: ${Object.keys(
          TOKEN_GROUPS,
        )
          .map((g) => `--${g}-*`)
          .join(", ")}.`,
      );
      return mark(BAD);
    }
    const group = /** @type {keyof typeof GROUP_LETTER} */ (
      name.slice(2).split("-")[0]
    );
    return mark(GROUP_LETTER[group]);
  });

  if (prop === "font-family") {
    const rest = leftover(
      v,
      /** @type {NonNullable<typeof exclusive>} */ (exclusive),
    );
    if (rest) {
      problems.push(
        `Hard-coded font in ${label}. ${/** @type {NonNullable<typeof exclusive>} */ (exclusive).hint}`,
      );
    }
    return unique(problems);
  }

  // Colour literals: #hex, colour functions, named and system colours.
  v = v.replace(/#[0-9a-f]{3,}(?![\w-])/gi, (hex) => {
    problems.push(
      `Hard-coded colour \`${hex}\` in ${label}. Use var(--color-*).`,
    );
    return mark(BAD);
  });
  v = replaceCalls(v, COLOR_FUNCTIONS, () => {
    problems.push(
      `Hard-coded colour function in ${label}. Use var(--color-*).`,
    );
    return mark(BAD);
  });
  v = v.replace(NAMED_COLOR_RE, (name) => {
    problems.push(
      `Hard-coded colour \`${name}\` in ${label}. Use var(--color-*), or transparent / currentColor.`,
    );
    return mark(BAD);
  });

  // color-mix() is allowed when it mixes tokens: its colours were already
  // reported above if they were literals, its `%` shares are not lengths.
  for (let depth = 0; depth < 4; depth++) {
    v = v.replace(/color-mix\(([^()]*)\)/gi, (_whole, inner) => {
      const rest = inner
        .replace(markRe(BAD), "")
        .replace(markRe("a"), "")
        .replace(markRe("h"), "")
        .replace(/(?<![\w-])(?:transparent|currentcolor)(?![\w-])/gi, "")
        .replace(
          /(?<![\w-])in\s+[a-z0-9-]+(?:\s+(?:shorter|longer|increasing|decreasing)\s+hue)?/gi,
          "",
        )
        .replace(/[\d.]+%/g, "")
        .replace(/[\s,]/g, "");
      if (rest) {
        problems.push(
          `color-mix() may only mix var(--color-*) tokens (${label}).`,
        );
      }
      return mark("a");
    });
  }

  // Easing curves are tokens too.
  if (/(?<![\w-])cubic-bezier\(/i.test(v)) {
    problems.push(`Hard-coded easing in ${label}. Use var(--motion-easing).`);
    v = replaceCalls(v, "cubic-bezier", () => mark(BAD));
  }

  // Lengths and times.
  v = v.replace(NUMBER_WITH_UNIT_RE, (whole, _sign, num, rawUnit) => {
    const unit = String(rawUnit).toLowerCase();
    const n = Number(num);
    const isLength = unit === "%" || LENGTH_UNITS.has(unit);
    const isTime = TIME_UNITS.has(unit);
    if (!isLength && !isTime) return whole; // fr, angles, resolution
    if (n === 0) return whole; // zero is zero, in any unit
    if (lengthIsAllowed(prop, unit, n)) return whole;
    problems.push(
      isTime
        ? `Hard-coded duration \`${whole}\` in ${label}. Use var(--motion-duration).`
        : `Hard-coded size \`${whole}\` in ${label}. ${sizeHint(prop)}`,
    );
    return mark(BAD);
  });

  // Named widths.
  if (isStroke(prop)) {
    v = v.replace(/(?<![\w-])(?:thin|medium|thick)(?![\w-])/gi, (word) => {
      problems.push(
        `Hard-coded border width \`${word}\` in ${label}. Use 1px or 2px.`,
      );
      return mark(BAD);
    });
  }

  if (exclusive) {
    const rest = leftover(v, exclusive);
    if (rest) {
      problems.push(
        `Hard-coded ${exclusive.what} in ${label}. ${exclusive.hint}`,
      );
    }
  }
  return unique(problems);
}

/** @param {string[]} list */
const unique = (list) => [...new Set(list)];

// ---------------------------------------------------------------------------
// At-rules
// ---------------------------------------------------------------------------

/**
 * Problems in the condition of `@media` or `@container`: the only size query
 * is `(min-width: Npx)` with N a breakpoint. Mobile-first means no `max-width`.
 * @param {string} prelude text after the at-rule name
 * @returns {string[]}
 */
export function checkMediaPrelude(prelude) {
  /** @type {string[]} */
  const problems = [];
  if (/\\/.test(prelude)) {
    return ["CSS escapes are not allowed in section styles."];
  }
  const groups = prelude.match(/\(([^()]*)\)/g) ?? [];
  for (const group of groups) {
    const inner = group.slice(1, -1);
    const exact = /^\s*min-width\s*:\s*(\d+)px\s*$/i.exec(inner);
    if (exact) {
      if (!ALLOWED_MEDIA_WIDTHS.includes(Number(exact[1]))) {
        problems.push(
          `\`${shorten(inner)}\` is not a breakpoint. Use one of ${ALLOWED_MEDIA_WIDTHS.join(", ")} (BREAKPOINTS in @/spec).`,
        );
      }
    } else if (
      /(?<![\w-])(?:width|height|aspect-ratio|resolution|(?:min-|max-)?(?:device-)?(?:width|height|aspect-ratio)|inline-size|block-size)(?![\w-])/i.test(
        inner,
      ) ||
      /\d(?:%|[a-z]+)/i.test(inner)
    ) {
      problems.push(
        `\`(${shorten(inner)})\` measures the screen in a form that is not allowed. Write (min-width: Npx) with N one of ${ALLOWED_MEDIA_WIDTHS.join(", ")}, mobile-first.`,
      );
    }
  }
  return unique(problems);
}

/**
 * @param {string} name at-rule name without the `@`, lower case
 * @param {string} prelude text after the name
 * @returns {string[]}
 */
function checkAtRule(name, prelude) {
  switch (name) {
    case "media":
    case "container":
      return checkMediaPrelude(prelude);
    case "import":
      return [
        "@import is not allowed in section styles: it loads a file the check cannot see, and the exported site must not depend on other hosts.",
      ];
    case "font-face":
      return [
        "@font-face is not allowed in section styles. Fonts come from the design tokens (var(--font-heading|body)); the page loads them.",
      ];
    case "property":
      return [
        "@property is not allowed in section styles: sections do not declare custom properties.",
      ];
    default:
      return [];
  }
}

// ---------------------------------------------------------------------------
// checkCss
// ---------------------------------------------------------------------------

/**
 * Problems in the text of a plain CSS file (also CSS modules), each with the
 * line it starts on. Handles nesting, `@media` blocks, strings, `url()` and
 * comments; it is not a full CSS parser and does not need to be: it splits the
 * text into preludes and declarations and checks each one.
 * @param {string} source
 * @returns {{ line: number, message: string }[]}
 */
export function checkCss(source) {
  /** @type {{ line: number, message: string }[]} */
  const found = [];
  // Comments become spaces (newlines are kept, so line numbers stay right).
  const text = source.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, (c) =>
    c.replace(/[^\n]/g, " "),
  );

  /** @param {number} index */
  const lineAt = (index) => {
    let line = 1;
    for (let i = 0; i < index && i < text.length; i++) {
      if (text[i] === "\n") line++;
    }
    return line;
  };

  /**
   * @param {string} chunk
   * @param {string} end `;`, `{` or `}`
   * @param {number} startIndex
   */
  const handle = (chunk, end, startIndex) => {
    const body = chunk.trim();
    if (!body) return;
    const line = lineAt(startIndex + chunk.indexOf(body));
    /** @param {string[]} messages */
    const add = (messages) => {
      for (const message of messages) found.push({ line, message });
    };

    if (body.startsWith("@")) {
      const named = /^@([\w-]+)\s*([\s\S]*)$/.exec(body);
      if (named) add(checkAtRule(named[1].toLowerCase(), named[2]));
      return;
    }
    if (end === "{") return; // a selector
    const colon = firstTopLevelColon(body);
    if (colon < 0) return;
    add(checkDeclaration(body.slice(0, colon), body.slice(colon + 1)));
  };

  let start = 0;
  let paren = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'") {
      for (i++; i < text.length && text[i] !== c; i++) {
        if (text[i] === "\\") i++;
      }
      continue;
    }
    if (c === "(") paren++;
    else if (c === ")") paren = Math.max(0, paren - 1);
    else if (paren === 0 && (c === ";" || c === "{" || c === "}")) {
      handle(text.slice(start, i), c, start);
      start = i + 1;
    }
  }
  handle(text.slice(start), ";", start);
  return found;
}

/** @param {string} body */
function firstTopLevelColon(body) {
  let paren = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '"' || c === "'") {
      for (i++; i < body.length && body[i] !== c; i++) {
        if (body[i] === "\\") i++;
      }
    } else if (c === "(") paren++;
    else if (c === ")") paren = Math.max(0, paren - 1);
    else if (c === ":" && paren === 0) return i;
  }
  return -1;
}
