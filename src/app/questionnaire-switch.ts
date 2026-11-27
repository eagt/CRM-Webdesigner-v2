/**
 * The switch for the `/questionnaire` page (P3.8a), a stopgap until P5.1.
 *
 * Nobody can sign in yet, and `generateSiteAction` refuses every anonymous
 * request (P3.8), so the form cannot be submitted. Rather than let a visitor
 * fill in six steps and only learn at the end that sign-in is not set up, the
 * page answers 404 unless `ENABLE_QUESTIONNAIRE=true`. Off by default;
 * Playwright and CI set it. P5.1 gates the page behind sign-in and removes
 * this switch.
 *
 * Unlike `ENABLE_DEV_PREVIEWS`, it only has to hold at serve time: the check
 * runs in `src/proxy.ts` on every request, so nothing about it is baked into
 * the build.
 *
 * Server only: never read this in a client component.
 */
export function questionnaireEnabled(): boolean {
  return process.env.ENABLE_QUESTIONNAIRE === "true";
}
