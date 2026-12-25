import { expect, test } from "@playwright/test";
import { blockOtherHosts } from "./support/questionnaire";

/**
 * UI1.3: Tailwind's reset must not change an element the CRM styles by
 * default. Each bare element is built in the app page and in a blank frame
 * (browser defaults only); the properties the reset touches must match.
 * `src/app/(app)/globals.css` restores them in its `crm-restore` layer.
 * Properties that the CRM's own global rules set on purpose (box-sizing, the
 * body font and colour) are left out.
 */

const ELEMENTS = [
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "ul",
  "ol",
  "blockquote",
  "dl",
  "dd",
  "pre",
  "code",
  "hr",
  "figure",
  "fieldset",
  "legend",
  "a[href=x]",
  "b",
  "small",
  "table",
  "img",
  "svg",
  "button",
  "input",
  "input[type=file]",
  "select",
  "textarea",
];

// Inherited from the CRM's body on purpose, except where the browser sets
// them itself.
const OWN_FONT = [
  "code",
  "pre",
  "button",
  "input",
  "input[type=file]",
  "select",
  "textarea",
];
const OWN_COLOUR = ["a[href=x]", "button", "input", "select", "textarea"];

const PROPERTIES = [
  "display",
  "verticalAlign",
  "marginTop",
  "marginRight",
  "marginBottom",
  "marginLeft",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "borderTopWidth",
  "borderTopStyle",
  "borderLeftWidth",
  "borderLeftStyle",
  "borderRadius",
  "backgroundColor",
  "fontSize",
  "fontWeight",
  "letterSpacing",
  "listStyleType",
  "textDecorationLine",
  "maxWidth",
  "height",
  "resize",
  "opacity",
];

test("Tailwind's reset leaves the browser defaults the CRM relies on", async ({
  page,
}) => {
  await blockOtherHosts(page);
  await page.goto("/dev/auth/sign-in");
  const differences = await page.evaluate(
    async ({ elements, properties, ownFont, ownColour }) => {
      const build = (doc: Document) => {
        const host = doc.createElement("div");
        doc.body.append(host);
        return elements.map((selector) => {
          const [tag, attribute] = selector.split("[");
          const el = doc.createElement(tag);
          if (attribute) {
            const [name, value] = attribute.replace("]", "").split("=");
            el.setAttribute(name, value);
          }
          host.append(el);
          return el;
        });
      };
      const frame = document.createElement("iframe");
      // Same as the app's own global rules (font size, box-sizing), so only the
      // reset is compared.
      frame.srcdoc =
        "<!doctype html><style>*,*::before,*::after{box-sizing:border-box}body{font-size:1rem}</style><body></body>";
      document.body.append(frame);
      await new Promise((resolve) => frame.addEventListener("load", resolve));
      const here = build(document);
      const blank = build(frame.contentDocument as Document);
      const found: string[] = [];
      elements.forEach((selector, i) => {
        const a = getComputedStyle(here[i]) as unknown as Record<
          string,
          string
        >;
        const b = getComputedStyle(blank[i]) as unknown as Record<
          string,
          string
        >;
        const checked = [
          ...properties,
          ...(ownFont.includes(selector) ? ["fontFamily"] : []),
          ...(ownColour.includes(selector) ? ["color", "borderTopColor"] : []),
        ];
        for (const property of checked) {
          if (a[property] !== b[property]) {
            found.push(
              `${selector} ${property}: app "${a[property]}", default "${b[property]}"`,
            );
          }
        }
      });
      return found;
    },
    {
      elements: ELEMENTS,
      properties: PROPERTIES,
      ownFont: OWN_FONT,
      ownColour: OWN_COLOUR,
    },
  );
  expect(differences).toEqual([]);
});
