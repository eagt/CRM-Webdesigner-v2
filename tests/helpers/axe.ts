import axe, { type AxeResults, type RunOptions } from "axe-core";

// WCAG 2.2 AA is the project bar (CLAUDE.md).
export const WCAG_22_AA_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
];

export interface AxeCheckOptions {
  /**
   * The container is a whole page, so landmark rules (`region`) apply. Leave
   * false for section components, which sit inside a page's landmarks.
   */
  page?: boolean;
  /**
   * Look inside `<iframe>`s. Leave true (the default) unless the markup has an
   * embed: jsdom cannot load a frame, and axe fails trying to talk to it. Then
   * pass false; the frame's own attributes (title, src) are checked in the
   * outer document and the embedded page is the provider's.
   */
  iframes?: boolean;
  /**
   * Extra axe rules to run besides the WCAG 2.2 A and AA ones, by rule id. For
   * the best-practice rules a whole page should meet too (landmark rules,
   * `heading-order`, `skip-link`). Each must exist in axe, or the run fails.
   */
  extraRules?: readonly string[];
}

/**
 * Run axe on a rendered element under jsdom.
 *
 * `color-contrast` is switched off here: jsdom has no layout or paint, so axe
 * cannot compute colours and the rule would be unreliable. Contrast is covered
 * by the token contrast checker (P2.3) and by the Playwright screenshot pass.
 */
export async function runAxe(
  container: Element,
  { page = false, iframes = true, extraRules = [] }: AxeCheckOptions = {},
): Promise<AxeResults> {
  const options: RunOptions = {
    runOnly:
      extraRules.length === 0
        ? { type: "tag", values: WCAG_22_AA_TAGS }
        : {
            type: "rule",
            values: [
              ...axe.getRules(WCAG_22_AA_TAGS).map((rule) => rule.ruleId),
              ...extraRules,
            ],
          },
    iframes,
    rules: {
      "color-contrast": { enabled: false },
      region: { enabled: page },
    },
  };
  return axe.run(container, options);
}

/** Fail with a readable list of violations. Use in every component test. */
export async function expectNoA11yViolations(
  container: Element,
  options?: AxeCheckOptions,
): Promise<void> {
  const { violations } = await runAxe(container, options);
  if (violations.length === 0) return;
  const report = violations
    .map(
      (v) =>
        `- ${v.id} (${v.impact ?? "n/a"}): ${v.help}\n` +
        v.nodes.map((n) => `    ${n.html}`).join("\n"),
    )
    .join("\n");
  throw new Error(`Accessibility violations found:\n${report}`);
}
