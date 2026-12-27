import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

/**
 * Finds the visible text of every button, and of every link made to look like
 * one, in `src/**\/*.tsx`. Labels live in string tables and are often
 * functions or conditionals, so each expression is resolved against the real
 * modules (`UI.save.undo`, `T.add("Name")`, `a ? b : c`). Anything that cannot
 * be resolved (user data such as a page title) is returned as `unresolved`.
 */

export type ButtonLabel = { file: string; line: number; label: string };

const PLACEHOLDER = "Name";

// Every string table, loaded up front (the scan itself is synchronous).
const TABLES = import.meta.glob<Record<string, unknown>>(
  "../../src/**/strings.ts",
  { eager: true },
);
const SRC = path.resolve(__dirname, "../../src");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    // `src/sections` is the exported site's own content, not the app's UI.
    if (full === path.join(SRC, "sections")) continue;
    if (entry.isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

type Scope = {
  /** import name → module path (absolute, no extension) and export name */
  imports: Map<string, { from: string; name: string }>;
  dir: string;
  load: (from: string, name: string) => unknown;
};

const NONE = Symbol("unresolved");

/** `const name = <expression>` in the nearest enclosing block or file. */
function findConst(from: ts.Node, name: string): ts.Expression | undefined {
  for (let node = from.parent; node; node = node.parent) {
    if (!ts.isBlock(node) && !ts.isSourceFile(node)) continue;
    for (const stmt of node.statements) {
      if (!ts.isVariableStatement(stmt)) continue;
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.name.text === name) {
          return decl.initializer;
        }
      }
    }
  }
  return undefined;
}

function evaluate(node: ts.Node, scope: Scope): unknown {
  if (ts.isParenthesizedExpression(node))
    return evaluate(node.expression, scope);
  if (ts.isAsExpression(node) || ts.isNonNullExpression(node)) {
    return evaluate(node.expression, scope);
  }
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (ts.isTemplateExpression(node)) {
    let text = node.head.text;
    for (const span of node.templateSpans) {
      const value = evaluate(span.expression, scope);
      text +=
        typeof value === "string" || typeof value === "number"
          ? value
          : (strings(value)[0] ?? PLACEHOLDER);
      text += span.literal.text;
    }
    return text;
  }
  if (ts.isIdentifier(node)) {
    const imported = scope.imports.get(node.text);
    if (imported) return scope.load(imported.from, imported.name);
    const local = findConst(node, node.text);
    if (local) return evaluate(local, scope);
    return NONE;
  }
  if (ts.isPropertyAccessExpression(node)) {
    const base = evaluate(node.expression, scope);
    if (base === NONE || base === null || typeof base !== "object") return NONE;
    const value = (base as Record<string, unknown>)[node.name.text];
    return value === undefined ? NONE : value;
  }
  if (ts.isElementAccessExpression(node)) {
    const base = evaluate(node.expression, scope);
    if (base === NONE || base === null || typeof base !== "object") return NONE;
    const key = evaluate(node.argumentExpression, scope);
    if (typeof key === "string" || typeof key === "number") {
      const value = (base as Record<string, unknown>)[key];
      return value === undefined ? NONE : value;
    }
    // An unknown key: every string the table holds.
    return {
      __any: Object.values(base as object).filter((v) => typeof v === "string"),
    };
  }
  if (ts.isCallExpression(node)) {
    const fn = evaluate(node.expression, scope);
    if (typeof fn !== "function") return NONE;
    const args = node.arguments.map((arg) => {
      const value = evaluate(arg, scope);
      if (typeof value === "string" || typeof value === "number") return value;
      return strings(value)[0] ?? PLACEHOLDER;
    });
    try {
      return (fn as (...a: unknown[]) => unknown)(...args);
    } catch {
      try {
        return (fn as (...a: unknown[]) => unknown)(PLACEHOLDER, PLACEHOLDER);
      } catch {
        return NONE;
      }
    }
  }
  if (ts.isConditionalExpression(node)) {
    return {
      __any: [
        evaluate(node.whenTrue, scope),
        evaluate(node.whenFalse, scope),
      ].flat(),
    };
  }
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
  ) {
    return { __any: [evaluate(node.left, scope), evaluate(node.right, scope)] };
  }
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.PlusToken
  ) {
    const l = evaluate(node.left, scope);
    const r = evaluate(node.right, scope);
    return typeof l === "string" && typeof r === "string" ? l + r : NONE;
  }
  return NONE;
}

/** Every string a value can be (a conditional gives several). */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value && typeof value === "object" && "__any" in value) {
    return (value as { __any: unknown[] }).__any.flatMap(strings);
  }
  return [];
}

function buttonText(
  el: ts.JsxElement,
  scope: Scope,
): { texts: string[]; unresolved: boolean } {
  const texts: string[] = [];
  let unresolved = false;
  const visit = (child: ts.JsxChild) => {
    if (ts.isJsxText(child)) {
      const text = child.text.replace(/\s+/g, " ").trim();
      if (text) texts.push(text);
    } else if (ts.isJsxExpression(child) && child.expression) {
      const found = strings(evaluate(child.expression, scope));
      if (found.length === 0) unresolved = true;
      else texts.push(...found);
    } else if (ts.isJsxElement(child)) {
      // Hidden helper text (the Tailwind `sr-only` too, UI4.4), meta and hint spans describe the button; they are
      // not its label.
      if (
        /visuallyHidden|srOnly|sr-only|[mM]eta|[hH]int|[wW]idth|[nN]umber/.test(
          child.openingElement.attributes.getText(),
        )
      )
        return;
      child.children.forEach(visit);
    }
  };
  el.children.forEach(visit);
  // An icon-only button has no visible words: its `aria-label` is its label.
  const iconOnly = texts.every((t) => !/\p{L}/u.test(t));
  for (const attr of iconOnly ? el.openingElement.attributes.properties : []) {
    if (!ts.isJsxAttribute(attr) || attr.name.getText() !== "aria-label")
      continue;
    const init = attr.initializer;
    if (!init) continue;
    const found = strings(
      ts.isStringLiteral(init)
        ? init.text
        : ts.isJsxExpression(init) && init.expression
          ? evaluate(init.expression, scope)
          : NONE,
    );
    if (found.length === 0) unresolved = true;
    else texts.push(...found);
  }
  return { texts, unresolved };
}

// Components from `src/components/ui` that render a button. Their label is
// their children.
const BUTTON_COMPONENTS = new Set([
  "Button",
  "DialogTrigger",
  "DialogClose",
  "SheetTrigger",
  "SheetClose",
  "DropdownMenuTrigger",
  "DropdownMenuItem",
  "DropdownMenuCheckboxItem",
  "DropdownMenuRadioItem",
  "SidebarTrigger",
  "SidebarMenuButton",
  "TabsTrigger",
  "ToastAction",
  "ToastClose",
]);

/** The `render={<... />}` prop of a Base UI primitive, as source text. */
function renderProp(el: ts.JsxOpeningElement): string | undefined {
  for (const attr of el.attributes.properties) {
    if (ts.isJsxAttribute(attr) && attr.name.getText() === "render") {
      return attr.initializer?.getText();
    }
  }
  return undefined;
}

function isButtonLike(el: ts.JsxOpeningElement): boolean {
  const tag = el.tagName.getText();
  const attrs = el.attributes.getText();
  if (tag === "button" || BUTTON_COMPONENTS.has(tag)) return true;
  if (tag === "Link" || tag === "a") return /[bB]utton/.test(attrs);
  // `render={<Button />}` or a link-button, `render={<a className="button" />}`.
  const render = renderProp(el);
  if (!render) return false;
  return (
    /^\{\s*<(Button|button)\b/.test(render) ||
    /^\{\s*<(a|Link)\b[^]*[bB]utton/.test(render)
  );
}

export function findButtonLabels(): {
  labels: ButtonLabel[];
  unresolved: string[];
} {
  const labels: ButtonLabel[] = [];
  const unresolved: string[] = [];
  for (const file of walk(SRC)) {
    const found = scanSource(file, readFileSync(file, "utf8"));
    labels.push(...found.labels);
    unresolved.push(...found.unresolved);
  }
  return { labels, unresolved };
}

/** Scans one source text as if it were `file` (a path under `src/`). */
export function scanSource(
  file: string,
  source: string,
): { labels: ButtonLabel[]; unresolved: string[] } {
  const labels: ButtonLabel[] = [];
  const unresolved: string[] = [];
  {
    const sf = ts.createSourceFile(
      file,
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const dir = path.dirname(file);
    const scope: Scope = {
      imports: new Map(),
      dir,
      load(from, name) {
        const key = Object.keys(TABLES).find((k) =>
          path.resolve(__dirname, k).startsWith(from + "."),
        );
        const mod = key ? TABLES[key] : undefined;
        return mod?.[name];
      },
    };
    for (const stmt of sf.statements) {
      if (
        ts.isImportDeclaration(stmt) &&
        stmt.importClause?.namedBindings &&
        ts.isNamedImports(stmt.importClause.namedBindings)
      ) {
        const spec = (stmt.moduleSpecifier as ts.StringLiteral).text;
        const resolved = spec.startsWith("@/")
          ? path.join(SRC, spec.slice(2))
          : spec.startsWith(".")
            ? path.resolve(dir, spec)
            : null;
        if (!resolved || !/strings|copy|text/i.test(resolved)) continue;
        for (const el of stmt.importClause.namedBindings.elements) {
          scope.imports.set(el.name.text, {
            from: resolved,
            name: (el.propertyName ?? el.name).text,
          });
        }
      }
    }
    const visit = (node: ts.Node) => {
      if (ts.isJsxElement(node) && isButtonLike(node.openingElement)) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        const where = `${path.relative(SRC, file)}:${line}`;
        const { texts, unresolved: partial } = buttonText(node, scope);
        if (partial) unresolved.push(where);
        // The accessible text of one button is the joined pieces; each
        // alternative of a conditional is a label of its own.
        for (const text of texts)
          labels.push({ file: path.relative(SRC, file), line, label: text });
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return { labels, unresolved };
}
