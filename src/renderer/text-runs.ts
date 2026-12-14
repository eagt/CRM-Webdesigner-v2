import {
  runThemeColour,
  textBoxSchema,
  textRunSchema,
  type Section,
  type SectionStyle,
  type TextBox,
  type TextBoxes,
  type TextRun,
  type TextStyles,
} from "@/spec";
import { hexColorSchema } from "@/spec/primitives";
import type { SitePalette } from "./page";
import { fontStack } from "./tokens-css";

/**
 * Styled texts and words (P3.17). The section components draw plain strings,
 * so a styled stretch is marked inside the string with private-use characters
 * before the section is drawn (`markSection`), and `finishMarkup` turns the
 * marks into `<span>`s in the finished HTML. The mark carries the run itself
 * (URL-encoded JSON); `finishMarkup` checks it with the schema again, so only
 * a value the schema allows can reach the page. No script is needed, so the
 * export is the same HTML.
 */

const OPEN = "";
const SEP = "";
const CLOSE = "";

function getAt(content: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((value, step) => {
    if (value === null || typeof value !== "object") return undefined;
    return (value as Record<string, unknown>)[step];
  }, content);
}

function setAt(content: unknown, steps: string[], value: string): unknown {
  if (steps.length === 0) return value;
  const [head, ...rest] = steps;
  if (Array.isArray(content)) {
    return content.map((item, i) =>
      String(i) === head ? setAt(item, rest, value) : item,
    );
  }
  const record = content as Record<string, unknown>;
  return { ...record, [head!]: setAt(record[head!], rest, value) };
}

/**
 * What a run looks like on the page. On a site with a dark theme (P3.20a) its
 * colour is the light one, and `darkColor` is added when the dark theme needs
 * another (`runThemeColour`): a highlighted run gets its colour pinned.
 */
function lookOf(
  run: TextRun,
  style: SectionStyle | undefined,
  palette: SitePalette | undefined,
): Record<string, unknown> {
  const { start, end, ...look } = run;
  void start;
  void end;
  if (!palette?.dark) return look;
  const themed = runThemeColour(run, style, palette.light, palette.dark);
  if (!themed) return look;
  return {
    ...look,
    color: themed.light,
    ...(themed.dark !== themed.light ? { darkColor: themed.dark } : {}),
  };
}

function mark(
  text: string,
  runs: readonly TextRun[],
  style: SectionStyle | undefined,
  palette: SitePalette | undefined,
): string {
  let out = "";
  let at = 0;
  for (const run of runs) {
    if (run.start < at || run.end > text.length) continue;
    const look = lookOf(run, style, palette);
    out += text.slice(at, run.start);
    out += `${OPEN}${encodeURIComponent(JSON.stringify(look))}${SEP}`;
    out += text.slice(run.start, run.end) + CLOSE;
    at = run.end;
  }
  return out + text.slice(at);
}

/**
 * The section with its styled texts marked; the section itself when it has
 * none. `palette` is the site's colours (`PagePlan.palette`): with a dark
 * theme, a run's colour follows the switch.
 */
export function markSection<S extends Section>(
  section: S,
  palette?: SitePalette,
): S {
  const styles = section.textStyles as TextStyles | undefined;
  const boxes = section.textBoxes as TextBoxes | undefined;
  if (!styles && !boxes) return section;
  let content: unknown = section.content;
  for (const [path, runs] of Object.entries(styles ?? {})) {
    const text = getAt(content, path);
    if (typeof text !== "string") continue;
    content = setAt(
      content,
      path.split("."),
      mark(text, runs, section.style, palette),
    );
  }
  for (const [path, box] of Object.entries(boxes ?? {})) {
    const text = getAt(content, path);
    if (typeof text !== "string") continue;
    content = setAt(content, path.split("."), markBox(text, box, path));
  }
  return { ...section, content };
}

/**
 * A text with a box (X.17) is wrapped in marks that become a `<span>` in the
 * finished HTML, like a run. Each paragraph of a long text (or each line of an
 * address) gets its own box, so the marks never straddle two `<p>`s.
 */
const BOX_OPEN = "\ue003";
const BOX_SEP = "\ue004";
const BOX_CLOSE = "\ue005";

function markBox(text: string, box: TextBox, path: string): string {
  const key = path.split(".").pop();
  const split = key === "address" ? /(\r?\n)/ : /(\r?\n\s*\r?\n)/;
  const open = `${BOX_OPEN}${encodeURIComponent(JSON.stringify(box))}${BOX_SEP}`;
  return text
    .split(split)
    .map((part, i) =>
      i % 2 === 1 || part.trim() === "" ? part : `${open}${part}${BOX_CLOSE}`,
    )
    .join("");
}

const BOX_MARK = new RegExp(
  `${BOX_OPEN}([A-Za-z0-9%_.~!*'()-]*)${BOX_SEP}`,
  "g",
);
const BOX_ANY = /[\ue003-\ue005]/g;

function boxSpanOf(encoded: string): string {
  let box: unknown;
  try {
    box = JSON.parse(decodeURIComponent(encoded));
  } catch {
    return "";
  }
  const parsed = textBoxSchema.safeParse(box);
  if (!parsed.success) return "";
  const { width, above, below } = parsed.data;
  const classes = ["section-textbox"];
  if (above !== undefined)
    classes.push(`section-textbox--above-${spaceName(above)}`);
  if (below !== undefined)
    classes.push(`section-textbox--below-${spaceName(below)}`);
  if (width !== undefined) classes.push(`section-textbox--w-${width}`);
  return `<span data-text-box="" class="${classes.join(" ")}">`;
}

/** A space as a class name part: `16`, or `n16` for -16 (a class cannot have a minus sign there safely). */
function spaceName(px: number): string {
  return px < 0 ? `n${-px}` : String(px);
}

/** Turns the box marks in finished HTML into spans, with the same care as the runs. */
function finishBoxes(html: string): string {
  if (!html.includes(BOX_OPEN)) return html;
  const clean = html.replace(TAG, (tag) => tag.replace(BOX_ANY, ""));
  const opened = clean.replace(BOX_MARK, (_all, encoded: string) =>
    boxSpanOf(encoded),
  );
  let depth = 0;
  return opened.replace(
    new RegExp(`<span data-text-box=|${BOX_CLOSE}`, "g"),
    (token) => {
      if (token === BOX_CLOSE) {
        if (depth === 0) return "";
        depth -= 1;
        return "</span>";
      }
      depth += 1;
      return token;
    },
  );
}

const MARK = new RegExp(`${OPEN}([A-Za-z0-9%_.~!*'()-]*)${SEP}`, "g");
const TAG = /<[^>]*>/g;
const ANY = /[-]/g;

function spanOf(encoded: string): string {
  let look: unknown;
  try {
    look = JSON.parse(decodeURIComponent(encoded));
  } catch {
    return "";
  }
  const { darkColor, ...rest } = (look ?? {}) as { darkColor?: unknown };
  const parsed = textRunSchema.safeParse({ ...rest, start: 0, end: 1 });
  if (!parsed.success) return "";
  const run = parsed.data;
  const dark = hexColorSchema.safeParse(darkColor);
  const classes = ["text-run"];
  if (run.bold) classes.push("text-run--bold");
  if (run.size) classes.push(`text-run--size-${run.size}`);
  const css: string[] = [];
  if (run.color && dark.success) {
    // The stylesheet fills `--if-dark-color` only in the dark theme (P3.20a).
    css.push(`color:var(--if-dark-color,${run.color.toLowerCase()})`);
    css.push(`--dark-color:${dark.data.toLowerCase()}`);
  } else if (run.color) {
    css.push(`color:${run.color.toLowerCase()}`);
  }
  if (run.highlight)
    css.push(`background-color:${run.highlight.toLowerCase()}`);
  if (run.font)
    css.push(`font-family:${fontStack(run.font).replace(/"/g, "'")}`);
  const style = css.length > 0 ? ` style="${css.join(";")}"` : "";
  return `<span data-text-run="" class="${classes.join(" ")}"${style}>`;
}

/**
 * Turns the marks in finished HTML into spans. A mark that landed inside a tag
 * (a text also used as an attribute) is dropped, so the markup stays valid.
 */
export function finishMarkup(source: string): string {
  const html = finishBoxes(source);
  if (!html.includes(OPEN)) return html;
  const clean = html.replace(TAG, (tag) => tag.replace(ANY, ""));
  const opened = clean.replace(MARK, (_all, encoded: string) =>
    spanOf(encoded),
  );
  // A close mark whose span was refused would leave a stray `</span>`: pair them.
  let depth = 0;
  return opened.replace(/<span data-text-run=|/g, (token) => {
    if (token === "") {
      if (depth === 0) return "";
      depth -= 1;
      return "</span>";
    }
    depth += 1;
    return token;
  });
}
