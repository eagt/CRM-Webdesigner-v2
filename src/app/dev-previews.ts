/**
 * The switch for the `/dev/*` preview pages (P3.8): fixed-data views that the
 * screenshot and end-to-end tests open (`/dev/generation/<state>`,
 * `/dev/site/<fixture>/<page>`). They are a testing aid, not part of the
 * product, so they exist only where `ENABLE_DEV_PREVIEWS=true` is set;
 * anywhere else (a Vercel preview, production) they answer 404.
 *
 * The pages are generated at `pnpm build` (`generateStaticParams`), so the
 * flag must be the same at build time and at serve time. A build without it
 * prerenders none of them; a build with it keeps the pages it made even if
 * the flag is off when serving. Playwright and CI set it for both steps.
 *
 * Server only: never read this in a client component.
 */
export function devPreviewsEnabled(): boolean {
  return process.env.ENABLE_DEV_PREVIEWS === "true";
}
