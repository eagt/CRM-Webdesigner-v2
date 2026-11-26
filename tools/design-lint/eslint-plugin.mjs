// P2.6: ESLint rule `design/no-hardcoded-design-values`, applied to
// `src/sections/**/*.{ts,tsx}` (not tests) by `eslint.config.mjs`.
//
// It covers every way a component can put a style on the page without a
// stylesheet, and the imports that would bring a stylesheet in:
//
// - the `style` prop: an object literal written in place, with every value a
//   string literal, a number, or `var(--family-${...})` (see TOKEN_TEMPLATE);
//   anything the rule cannot read (a variable, a call, a concatenation, a
//   template with other expressions, a spread) is reported, because it could
//   hold a hard-coded value;
// - objects typed as `CSSProperties` and `style` keys in any object (for
//   `createElement`), `el.style.x = ...` and `el.style.setProperty(...)`;
// - `<style>` elements (section CSS lives in a `.css` file next to the
//   component, which the CSS check reads);
// - stylesheet imports: only `.css` / `.module.css` files inside
//   `src/sections` (other formats, packages and files elsewhere would skip the
//   check).
//
// Each value goes through `checkDeclaration`, the same function the CSS file
// check uses. See `design-values.mjs` for the policy.

import path from "node:path";
import { TOKEN_GROUPS, checkDeclaration } from "./design-values.mjs";

// Properties React writes without `px`: a bare number is not a length there.
const UNITLESS = new Set(
  (
    "animation-iteration-count aspect-ratio border-image-outset border-image-slice border-image-width " +
    "box-flex box-flex-group box-ordinal-group column-count columns flex flex-grow flex-positive " +
    "flex-shrink flex-negative flex-order grid-area grid-row grid-row-end grid-row-span grid-row-start " +
    "grid-column grid-column-end grid-column-span grid-column-start font-weight line-clamp line-height " +
    "opacity order orphans scale tab-size widows z-index zoom fill-opacity flood-opacity stop-opacity " +
    "stroke-dasharray stroke-dashoffset stroke-miterlimit stroke-opacity stroke-width"
  ).split(" "),
);

// `var(--space-${step})`: the one dynamic form accepted. The family must be
// in the contract; the expression's type (a closed union such as the spacing
// scale) is for TypeScript to enforce, the rule cannot see it.
const TOKEN_TEMPLATE = new RegExp(
  `^var\\(--(?:${Object.keys(TOKEN_GROUPS).join("|")})-$`,
);

/** @param {string} key */
const toCssProperty = (key) =>
  key.startsWith("--")
    ? key
    : key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Peels wrappers that do not change the value: `x as const`, `x satisfies T`, `x!`. */
function unwrap(node) {
  let n = node;
  while (
    n &&
    (n.type === "TSAsExpression" ||
      n.type === "TSSatisfiesExpression" ||
      n.type === "TSNonNullExpression" ||
      n.type === "TSTypeAssertion" ||
      n.type === "ParenthesizedExpression")
  ) {
    n = n.expression;
  }
  return n;
}

/** Does a type annotation mention `CSSProperties` (also `React.CSSProperties`, `Record<string, CSSProperties>`)? */
function mentionsCssProperties(node) {
  if (!node || typeof node !== "object") return false;
  if (node.type === "Identifier" && node.name === "CSSProperties") return true;
  return Object.entries(node).some(
    ([key, child]) =>
      key !== "parent" &&
      key !== "loc" &&
      key !== "range" &&
      (Array.isArray(child)
        ? child.some(mentionsCssProperties)
        : child && typeof child === "object" && mentionsCssProperties(child)),
  );
}

const dynamicMessage = (/** @type {string} */ prop) =>
  `The value of \`${prop}\` cannot be checked. Write a string literal such as "var(--space-16)" (or var(--space-\${step}) for a closed set of steps), not a variable, a call or a concatenation.`;

/** Problems for the value expression of one style property. */
function valueProblems(valueNode, cssProp) {
  const node = unwrap(valueNode);
  switch (node?.type) {
    case "Literal":
      if (typeof node.value === "string") {
        return checkDeclaration(cssProp, node.value);
      }
      if (typeof node.value === "number") {
        return numberProblems(cssProp, node.value);
      }
      return node.value === null ? [] : [dynamicMessage(cssProp)];
    case "UnaryExpression": {
      const arg = unwrap(node.argument);
      if (
        (node.operator === "-" || node.operator === "+") &&
        arg?.type === "Literal" &&
        typeof arg.value === "number"
      ) {
        return numberProblems(
          cssProp,
          node.operator === "-" ? -arg.value : arg.value,
        );
      }
      return [dynamicMessage(cssProp)];
    }
    case "TemplateLiteral": {
      if (node.expressions.length === 0) {
        return checkDeclaration(cssProp, node.quasis[0].value.cooked ?? "");
      }
      const [head, tail] = node.quasis;
      if (
        node.expressions.length === 1 &&
        TOKEN_TEMPLATE.test(head.value.cooked ?? "") &&
        tail.value.cooked === ")"
      ) {
        return [];
      }
      return [dynamicMessage(cssProp)];
    }
    case "ConditionalExpression":
      return [
        ...valueProblems(node.consequent, cssProp),
        ...valueProblems(node.alternate, cssProp),
      ];
    case "LogicalExpression":
      return node.operator === "&&"
        ? valueProblems(node.right, cssProp)
        : [
            ...valueProblems(node.left, cssProp),
            ...valueProblems(node.right, cssProp),
          ];
    case "Identifier":
      return node.name === "undefined" ? [] : [dynamicMessage(cssProp)];
    default:
      return [dynamicMessage(cssProp)];
  }
}

/** React writes a bare number as px, except for the unitless properties. */
function numberProblems(cssProp, n) {
  const css = UNITLESS.has(cssProp.replace(/^-(?:webkit|moz|ms)-/, ""))
    ? String(n)
    : n === 0
      ? "0"
      : `${n}px`;
  return checkDeclaration(cssProp, css);
}

/** The CSS property name of a style object key, or null when it is computed. */
function keyName(property) {
  if (property.computed) return null;
  if (property.key.type === "Identifier") return property.key.name;
  if (
    property.key.type === "Literal" &&
    typeof property.key.value === "string"
  ) {
    return property.key.value;
  }
  return null;
}

/** @type {import("eslint").Rule.RuleModule} */
const rule = {
  meta: {
    type: "problem",
    schema: [],
    messages: { problem: "{{detail}}" },
    docs: {
      description:
        "Section components must use design tokens only: no hard-coded colours, fonts, spacing or breakpoints (P2.6).",
    },
  },
  create(context) {
    const report = (node, detail) =>
      context.report({ node, messageId: "problem", data: { detail } });

    /** @param {*} object an ObjectExpression used as a style object */
    function checkStyleObject(object, { nested = false } = {}) {
      for (const property of object.properties) {
        if (property.type === "SpreadElement") {
          report(
            property,
            "A spread in a style object cannot be checked. Write the properties in place.",
          );
          continue;
        }
        if (property.type !== "Property") continue;
        const name = keyName(property);
        if (name === null) {
          report(
            property,
            "A computed style property name cannot be checked. Write the name in place.",
          );
          continue;
        }
        const value = unwrap(property.value);
        if (value?.type === "ObjectExpression") {
          if (nested) checkStyleObject(value, { nested });
          else
            report(
              value,
              `Nested object in the style value of \`${name}\`; a style object is flat.`,
            );
          continue;
        }
        for (const detail of valueProblems(
          property.value,
          toCssProperty(name),
        )) {
          report(property.value, detail);
        }
      }
    }

    /** Resolves a relative import against the file being linted. */
    function checkImport(node) {
      const source = node.source.value;
      if (typeof source !== "string") return;
      const clean = source.split(/[?#]/)[0];
      if (/\.(?:scss|sass|less|styl|stylus|pcss|postcss)$/.test(clean)) {
        report(
          node,
          `\`${source}\`: only plain .css and .module.css files are supported in src/sections; other formats are not read by the design-value check.`,
        );
        return;
      }
      if (!clean.endsWith(".css")) return;
      const sectionsRoot = path.join(context.cwd, "src", "sections");
      const resolved = clean.startsWith(".")
        ? path.resolve(path.dirname(context.filename), clean)
        : null;
      if (
        resolved === null ||
        path.relative(sectionsRoot, resolved).startsWith("..")
      ) {
        report(
          node,
          `\`${source}\`: a section may only import a .css file that lives inside src/sections, where the design-value check reads it.`,
        );
      }
    }

    return {
      ImportDeclaration: checkImport,
      ExportAllDeclaration: checkImport,
      ExportNamedDeclaration(node) {
        if (node.source) checkImport(node);
      },
      JSXAttribute(node) {
        if (node.name.type !== "JSXIdentifier" || node.name.name !== "style") {
          return;
        }
        const container = node.value;
        const expression =
          container?.type === "JSXExpressionContainer"
            ? unwrap(container.expression)
            : null;
        if (expression?.type === "ObjectExpression") {
          checkStyleObject(expression);
        } else {
          report(
            node,
            "The style prop must be an object literal written in place, so its values can be checked. Put reusable styles in a .css file.",
          );
        }
      },
      JSXOpeningElement(node) {
        if (node.name.type === "JSXIdentifier" && node.name.name === "style") {
          report(
            node,
            "Do not use a <style> element in a section. Put the styles in a .css file next to the component, where the design-value check reads them.",
          );
        }
      },
      // `{ style: { ... } }`, as in createElement(type, { style: { ... } }).
      "Property[computed=false]"(node) {
        const name = keyName(node);
        const value = unwrap(node.value);
        if (name === "style" && value?.type === "ObjectExpression") {
          checkStyleObject(value);
        }
      },
      // `const s: CSSProperties = { ... }`
      VariableDeclarator(node) {
        const init = unwrap(node.init);
        if (
          init?.type === "ObjectExpression" &&
          mentionsCssProperties(node.id.typeAnnotation)
        ) {
          checkStyleObject(init, { nested: true });
        }
      },
      // `{ ... } as CSSProperties`, `{ ... } satisfies CSSProperties`
      "TSAsExpression, TSSatisfiesExpression"(node) {
        if (
          node.expression.type === "ObjectExpression" &&
          mentionsCssProperties(node.typeAnnotation)
        ) {
          checkStyleObject(node.expression, { nested: true });
        }
      },
      // `el.style.color = "red"`
      AssignmentExpression(node) {
        const left = node.left;
        if (
          left.type !== "MemberExpression" ||
          left.object.type !== "MemberExpression" ||
          left.object.computed ||
          left.object.property.type !== "Identifier" ||
          left.object.property.name !== "style"
        ) {
          return;
        }
        if (left.computed || left.property.type !== "Identifier") {
          report(node, "A computed style property name cannot be checked.");
          return;
        }
        if (left.property.name === "cssText") {
          report(
            node,
            "Do not write style.cssText in a section; it cannot be checked.",
          );
          return;
        }
        for (const detail of valueProblems(
          node.right,
          toCssProperty(left.property.name),
        )) {
          report(node.right, detail);
        }
      },
      // `el.style.setProperty("color", "red")`
      CallExpression(node) {
        const callee = node.callee;
        if (
          callee.type !== "MemberExpression" ||
          callee.computed ||
          callee.property.type !== "Identifier" ||
          callee.property.name !== "setProperty" ||
          callee.object.type !== "MemberExpression" ||
          callee.object.property.type !== "Identifier" ||
          callee.object.property.name !== "style"
        ) {
          return;
        }
        const nameNode = unwrap(node.arguments[0]);
        if (
          nameNode?.type !== "Literal" ||
          typeof nameNode.value !== "string"
        ) {
          report(
            node,
            "The property name of style.setProperty must be a string literal.",
          );
          return;
        }
        if (node.arguments[1]) {
          for (const detail of valueProblems(
            node.arguments[1],
            toCssProperty(nameNode.value),
          )) {
            report(node.arguments[1], detail);
          }
        }
      },
    };
  },
};

const plugin = {
  meta: { name: "design-lint" },
  rules: { "no-hardcoded-design-values": rule },
};

export default plugin;
