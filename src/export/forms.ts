import { parse } from "parse5";
import { endpointProblem, ownDomainProblem, type SiteSpec } from "@/spec";
import type { ExportFile } from "./static-site";

/**
 * The forms check of the export (P9.6): every `<form>` in every built page
 * must post to a third-party https endpoint, never to our servers, the site's
 * own domain or a relative address (core principle 2). Pure: it reads the
 * pages' text with parse5 (the parser browsers and jsdom follow), so what is
 * checked is what a browser will send. No DNS lookup: see P9.6's Decisions.
 */

/** One form of the exported site. */
export interface ExportForm {
  /** The page file it is on, from the site folder (`contact/index.html`). */
  page: string;
  /** Where it posts: the `action` as the browser reads it. */
  action: string;
  /** Always `post` for a form that passes. */
  method: string;
  /** The endpoint's host (`formspree.io`). */
  host: string;
  /** The spec forms with this endpoint (`forms[].id`), in spec order. */
  formIds: string[];
}

/** A form (or a submit button's `formaction`) that must not be exported. */
export interface FormProblem {
  page: string;
  /** The address as written in the page (`""` when missing). */
  action: string;
  problem: string;
}

export interface FormsCheck {
  forms: ExportForm[];
  problems: FormProblem[];
}

interface Node {
  nodeName: string;
  attrs?: { name: string; value: string }[];
  childNodes?: Node[];
  /** A `<template>`'s content. */
  content?: Node;
}

function* elements(node: Node): Generator<Node> {
  yield node;
  for (const child of node.childNodes ?? []) yield* elements(child);
  if (node.content) yield* elements(node.content);
}

const attr = (node: Node, name: string): string | undefined =>
  node.attrs?.find((a) => a.name === name)?.value;

const NOT_ABSOLUTE =
  "A form must post to a full https:// address of a third-party form service, not to the site itself";

/** Why `address` is not an allowed endpoint for this site, or `null`. */
function addressProblem(address: string, spec: SiteSpec): string | null {
  // `URL.canParse` accepts no relative address, so `/api`, `send.php`,
  // `//host` and `""` all land here (a browser would resolve them against the
  // page, that is, the site's own host).
  if (!URL.canParse(address)) return NOT_ABSOLUTE;
  return (
    endpointProblem(address) ?? ownDomainProblem(address, spec.meta.domain)
  );
}

/**
 * Every form in the HTML files of `files` (other files are skipped), in file
 * then document order, and every problem found. A form passes when its
 * `action` is an absolute https URL that `endpointProblem` and
 * `ownDomainProblem` accept and that is the endpoint of a form in the spec,
 * and its `method` is `post` (any case). A `formaction` attribute (it
 * overrides `action` when its button submits) is checked the same way.
 */
export function checkExportForms(
  files: readonly ExportFile[],
  spec: SiteSpec,
): FormsCheck {
  const forms: ExportForm[] = [];
  const problems: FormProblem[] = [];
  const endpoints = new Map<string, string[]>();
  for (const form of spec.forms) {
    endpoints.set(form.endpoint, [
      ...(endpoints.get(form.endpoint) ?? []),
      form.id,
    ]);
  }

  /** The address's problem, including "not a form of the spec". */
  const check = (address: string): string | null =>
    addressProblem(address, spec) ??
    (endpoints.has(address)
      ? null
      : `${address} is not the endpoint of any form in the site spec`);

  for (const file of files) {
    if (!file.path.endsWith(".html")) continue;
    const document = parse(file.contents) as unknown as Node;
    for (const node of elements(document)) {
      const overriding = attr(node, "formaction");
      if (overriding !== undefined) {
        const problem = check(overriding);
        if (problem)
          problems.push({ page: file.path, action: overriding, problem });
      }
      if (node.nodeName !== "form") continue;

      const action = attr(node, "action") ?? "";
      const method = (attr(node, "method") ?? "").toLowerCase();
      const problem =
        check(action) ??
        (method === "post"
          ? null
          : `A form must use method="post" (it has ${method === "" ? "no method, so it sends a GET" : `method="${method}"`})`);
      if (problem) {
        problems.push({ page: file.path, action, problem });
        continue;
      }
      forms.push({
        page: file.path,
        action,
        method,
        host: new URL(action).hostname,
        formIds: endpoints.get(action) ?? [],
      });
    }
  }
  return { forms, problems };
}

/** The export stops: a form would post somewhere the exported site cannot rely on. */
export class ExportFormsError extends Error {
  readonly problems: readonly FormProblem[];

  constructor(problems: readonly FormProblem[]) {
    super(
      `The export stopped: ${problems.length} form${problems.length === 1 ? "" : "s"} would not work without our servers.\n` +
        problems
          .map(
            (p) => `- ${p.page}: ${p.action || "(no address)"}: ${p.problem}`,
          )
          .join("\n"),
    );
    this.name = "ExportFormsError";
    this.problems = problems;
  }
}

/** Throws an `ExportFormsError` when `check` found a problem. */
export function assertFormsPostToThirdParty(check: FormsCheck): void {
  if (check.problems.length > 0) throw new ExportFormsError(check.problems);
}

/** `&`, `"`, `<`, `>` as they are written inside an HTML attribute. */
const asAttribute = (text: string): string =>
  text
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

/**
 * The export README's text on the site's forms (P9.7 puts it in the README):
 * which page file holds which form, where it posts, and how to move a form to
 * another service. Markdown, ending with a newline. Deterministic.
 */
export function formsReadmeText(forms: readonly ExportForm[]): string {
  if (forms.length === 0) {
    return "## Forms\n\nThis site has no forms.\n";
  }
  const rows = forms
    .map(
      (f) =>
        `| \`${f.page}\` | ${f.action} | \`action="${asAttribute(f.action)}"\` |`,
    )
    .join("\n");
  return `## Forms

Each form on this site sends its answers straight to a form service, not to the people who built the site. The site needs no server of its own for them.

| Page file | Sends to | Written in the page as |
| --- | --- | --- |
${rows}

### Changing where a form sends its answers

1. Make a form at the form service you want to use (for example Formspree, Basin or Web3Forms). It gives you an address that starts with \`https://\`.
2. Open the page file from the table above in a text editor.
3. Find the text in the last column and replace the address between the quotes with the new one. Keep the quotes. If the new address contains \`&\`, write it as \`&amp;\`.
4. Do the same in every page file that lists the old address, then upload the changed files.

The form sends a normal web form post. Each field is sent under its own name (the \`name\` of the field in the page). After sending, the visitor sees the form service's own thank-you page, so set that page up at the service if it offers it. Use an address that starts with \`https://\`, so the answers are encrypted on the way.

### Hidden fields and spam protection

A form can carry extra fields the visitor never sees. They are in the page as \`<input type="hidden" ...>\` lines inside the \`<form>\`, and as one empty text field (the "honeypot", inside a block with \`aria-hidden="true"\`). Keep them when you change the address, and change them to what the new service asks for.

| Service | Needs | Spam trap | Redirect after sending |
| --- | --- | --- | --- |
| Web3Forms | A hidden field \`access_key\` with your key. The key is public by design (the service says you need not hide it), but it only works for the account that made it. | \`botcheck\`. The service calls this trap deprecated and less effective, and recommends a captcha. | A hidden field \`redirect\` with a full https address. The free plan allows only an address on the same domain, and the service says it is for forms without JavaScript. |
| Formspree | Nothing extra. | A text field \`_gotcha\`. A send that fills it is ignored. | Set in the form's settings at the service, not in the page. A paid feature. |
| Basin | Nothing extra. | \`_gotcha\` by default; a custom name needs a paid plan. | A paid feature. |

Other services may need other fields. Read the service's own page before you rely on any of this: the limits of the free plans change.

Where this was checked (6 December 2026):

- Web3Forms: <https://docs.web3forms.com/getting-started/faq.md>, <https://docs.web3forms.com/getting-started/customizations/spam-protection/spam-protection.md>, <https://docs.web3forms.com/getting-started/customizations/redirection.md>. The free plan's limits (messages per month and so on) are on its pricing page, which could not be read when this was written, so they are not stated here.
- Formspree: <https://help.formspree.io/articles/building-your-form/honeypot-spam-filtering>, <https://help.formspree.io/articles/form-and-project-settings/thank-you-redirect>, <https://formspree.io/plans> (Free: 50 submissions a month, described as "for testing and development"; no commercial-use rule was found on those pages).
- Basin: <https://usebasin.com/pricing>, <https://docs.usebasin.com/spam-protection/advanced-filters/>, <https://docs.usebasin.com/advanced-features/redirects/> (Free: 1 form, 50 submissions a month).
`;
}
