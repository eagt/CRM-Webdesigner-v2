import {
  textRunSchema,
  type Section,
  type TextRun,
  type TextStyles,
} from "@/spec";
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

function mark(text: string, runs: readonly TextRun[]): string {
  let out = "";
  let at = 0;
  for (const run of runs) {
    if (run.start < at || run.end > text.length) continue;
    const { start, end, ...look } = run;
    void start;
    void end;
    out += text.slice(at, run.start);
    out += `${OPEN}${encodeURIComponent(JSON.stringify(look))}${SEP}`;
    out += text.slice(run.start, run.end) + CLOSE;
    at = run.end;
  }
  return out + text.slice(at);
}

/** The section with its styled texts marked; the section itself when it has none. */
export function markSection<S extends Section>(section: S): S {
  const styles = section.textStyles as TextStyles | undefined;
  if (!styles) return section;
  let content: unknown = section.content;
  for (const [path, runs] of Object.entries(styles)) {
    const text = getAt(content, path);
    if (typeof text !== "string") continue;
    content = setAt(content, path.split("."), mark(text, runs));
  }
  return { ...section, content };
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
  const parsed = textRunSchema.safeParse({
    ...(look as object),
    start: 0,
    end: 1,
  });
  if (!parsed.success) return "";
  const run = parsed.data;
  const classes = ["text-run"];
  if (run.bold) classes.push("text-run--bold");
  if (run.size) classes.push(`text-run--size-${run.size}`);
  const css: string[] = [];
  if (run.color) css.push(`color:${run.color.toLowerCase()}`);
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
export function finishMarkup(html: string): string {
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
