# src/renderer

Turns a spec into pages: spec → pages → sections. Used by the live preview, the published site and the static export.

**Principle:** an exported site must run without our servers. The renderer must render statically, with no runtime calls to our servers.

**Belongs here:** page and layout composition, the section registry that maps `type` and `variant` to a component, navigation, and token-to-CSS output.

**Must not:** import from `crm`, `ai`, `editor` or `export` (enforced by lint), read the database, or call our APIs. Data comes in as a validated spec.

## Current contents

- `tokens-css.ts` (P2.4): `tokensToCss(tokens)` (the whole stylesheet as one string) and `tokensToCssVariables(tokens)` (name to value, for a live preview that sets styles directly). Pure string-building, deterministic, and safe: the tokens are parsed with `tokensSchema` first and anything invalid throws a `RangeError` instead of reaching the output. See "Tokens to CSS" below.
- `type-scale.ts` (P2.4): `typeScaleSteps`, `typeStepValue`, the step names (`TYPE_STEPS`) and the fluid range (`FLUID_MIN_VIEWPORT` 320, `FLUID_MAX_VIEWPORT` 1280).
- `index.ts`: the public names. Import from `@/renderer`. The export (`src/export`) imports the same functions, so the preview, the published site and the exported site share one stylesheet builder.

## Tokens to CSS

`tokensToCss(DEFAULT_TOKENS)` gives, in this order: a `:root` block with every custom property, one `body` rule, and a `prefers-reduced-motion: reduce` block. The names are the contract with the section components (`src/sections` may use only these, never a raw value):

| Group  | Properties                                                                                                  | From                                                                                                                                                      |
| ------ | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Colour | `--color-primary`, `-secondary`, `-background`, `-text`, `-success`, `-warning`, `-error`, `-info`          | `colors` (lower-cased hex)                                                                                                                                |
| Font   | `--font-heading`, `--font-body`                                                                             | `fonts` (`"Family", ` then the fallback of its category: `system-ui, sans-serif` or `Georgia, "Times New Roman", serif`; `fontFallbackStack` in `@/spec`) |
| Type   | `--text-sm`, `-base`, `-lg`, `-xl`, `-2xl`, `-3xl`, `-4xl`, `--leading-body` (1.5), `--leading-tight` (1.2) | `typeScale`                                                                                                                                               |
| Space  | `--space-4`, `-8`, `-16`, `-24`, `-32`, `-48`, `-64`, `-96` (in `rem`)                                      | `spacing.scale`                                                                                                                                           |
| Radius | `--radius-control` (buttons, inputs), `--radius-surface` (cards, images)                                    | `radius` (`RADIUS_VALUES`)                                                                                                                                |
| Shadow | `--shadow-surface` (resting), `--shadow-raised` (hover, menus)                                              | `shadows` (`SHADOW_VALUES`)                                                                                                                               |
| Button | `--button-bg`, `--button-fg`, `--button-border`                                                             | `buttonStyle`                                                                                                                                             |
| Motion | `--motion-duration`, `--motion-distance`, `--motion-easing`                                                 | `motion` (`MOTION_VALUES`)                                                                                                                                |

- **Type scale.** Steps are `sm`, `base`, then six up, each the one before times `ratio`, in px rounded to two decimals (`4xl` is the page heading; with 16px and 1.25 the steps are 14*, 16, 20, 25, 31.25, 39.06, 48.83). *`sm` is floored at 14px. **The body (`base`) is exactly `baseSize` at every viewport, so it is never under 16px.** With `fluid: true`, each step above the body is `clamp(min, intercept rem + slope vw, max)`: a straight line from half of its distance above the body at 320px to its full size at 1280px, held outside that range (`--text-lg` for 16px and 1.25: `clamp(1.125rem, 1.0833rem + 0.2083vw, 1.25rem)`). With `fluid: false`, one `rem` length per step at the full size (large steps may be wide on a 320px screen; the screenshot tests, P2.10, show it). Sizes are in `rem` (1rem = 16px, the browser default) so a visitor's font size setting still scales them (WCAG 1.4.4), and the `vw` part always comes with a `rem` part so browser zoom works.
- **Breakpoints** are in `@/spec` (`BREAKPOINTS`: 640, 768, 1024, 1280, 1536; `OPTIONAL_BREAKPOINTS`: 480; `breakpointQuery(name)` gives `(min-width: Npx)`). They are not CSS custom properties because CSS cannot use a custom property inside `@media`; a section stylesheet writes one of these numbers, mobile-first (`min-width` only). They live in `spec`, not here, because `sections` may not import `renderer`.
- **Buttons.** `solid`: primary fill, the background colour as label. `outline`: no fill, primary label and border. `soft`: an 8% tint of the primary over the background with the text colour as label (a deliberately light tint; P2.9 checks button states for contrast).
- **Reduced motion (WCAG 2.3.3).** The block is written for every `motion` value. It sets the motion properties to zero and cuts any animation, transition or smooth scroll short (`0.01ms !important`; the one use of `!important`, a safety net for anything that ignores the token).
- **Fonts.** The builder only names the fonts. How a visitor's browser gets them is `googleFontsCssUrl(tokens.fonts)` in `@/spec` (P2.5); the page puts that address in a `<link>` (P2.8). It is built from the curated list only and throws for an unlisted `google` family, so the page should check `uncuratedGoogleFonts` first.
- **Not here:** how the stylesheet gets into a page (P2.8), focus rings and touch targets (P2.9).
