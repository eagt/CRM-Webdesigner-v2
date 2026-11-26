# src/sections

Section components (Hero, About, Services, ...) and their variants. Each takes validated section content from the spec and renders it.

**Principle:** design is constrained by tokens. Use design tokens only, never hard-coded colours, fonts or spacing.

**Belongs here:** one folder per section type with its variants, tests (including axe) and screenshot specs.

**Must not:** import from `crm`, `ai`, `editor`, `renderer` or `export` (enforced by lint), fetch data, or depend on our servers. Components are mobile-first, meet WCAG 2.2 AA, and receive everything as props. Forms post to a third-party endpoint from the spec, never to ours.

## Styling rules (P2.6, enforced by `pnpm lint` and `pnpm test`)

**Where styles live.** A plain `.css` file next to the component (for example `hero/hero.css`), with class names prefixed by the section (BEM: `hero__title`, `hero--split`). Plain CSS is the default because the renderer and the export (P2.8, P9) must produce a site with no bundler and no server, and a class-name prefix keeps one section's rules from touching another's. A `.module.css` file is also accepted and checked the same way. Inline `style` is for the rare dynamic case and takes only tokens. Tailwind is not used (it is not a dependency); Sass, Less and the like are refused because the check cannot read them. A `<style>` element in a component is refused: one home for styles keeps the check complete.

**What is checked.** Every declaration in a section's CSS and every inline style, `CSSProperties` object, `el.style.x = ...` and `style.setProperty` in `src/sections/**/*.{ts,tsx}` (test files are left out, they never ship):

- **Colour, font and spacing come from the custom properties** in `src/renderer/README.md` ("Tokens to CSS"): `--color-*`, `--font-heading|body`, `--text-*`, `--leading-*`, `--space-4…96`, `--radius-*`, `--shadow-*`, `--button-*`, `--motion-*`. Hex, `rgb()`/`hsl()`/`oklch()`/`color()`, named and system colours, font names and stacks, and `px`/`rem`/`em` (and other length and time units) in any property are reported. `font-family`, `font-size`, `line-height`, colour properties, `border-radius` and `box-shadow` take their own token group only (`font-size: var(--space-16)` is reported).
- **Any other `--name` is reported**, whether used (`var(--gap)`) or declared (`--gap: ...`): a local property could shadow a token. `var()` takes no fallback (a fallback is a literal in disguise). Use a class or a modifier (`hero--wide`) instead of a local variable.
- **`@media` takes `(min-width: Npx)` with N one of 480, 640, 768, 1024, 1280, 1536** (`BREAKPOINTS`, `OPTIONAL_BREAKPOINTS` in `@/spec`), mobile-first. `max-width`, `em`/`rem`, range syntax and other numbers are reported; `prefers-reduced-motion`, `hover`, `pointer`, `forced-colors` and similar are not about size and pass. `@container` follows the same rule. `@import`, `@font-face` and `@property` are reported.
- **`!important`, CSS escapes (`\72 ed`) and values the rule cannot read** (a variable, a call, a concatenation or a template with expressions in a `style` object; a `style` prop that is not an object written in place) are reported, because each would hide a value from the check. Comments and strings are not read as values. The one dynamic form accepted is `` `var(--space-${step})` ``: the expression must be a closed type such as the spacing scale, which TypeScript checks and the rule cannot.
- **Stylesheet imports** must be relative `.css` or `.module.css` files inside `src/sections`.

**What is allowed besides tokens** (each entry is here because the tokens have nothing for it; do not widen it, ask for a token instead):

| Allowed                                                                                                  | Where                                                          | Why                                                                                          |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `0` (any unit), `auto`, `inherit`, `initial`, `unset`, `none`, `normal`, `transparent`, `currentColor`   | everywhere                                                     | not design values                                                                            |
| `%`                                                                                                      | width, height, inset, position, `transform`, `grid-template-*` | a share of the parent, not a spacing value; **not** in margin, padding, gap or font-size     |
| `50%`                                                                                                    | `border-radius`                                                | a circle (avatars)                                                                           |
| `1px`, `2px` (and `-1px`, `-2px` for `outline-offset`)                                                   | `border*`, `outline*`, `column-rule*` only                     | a hairline and a focus ring (P2.9); no token for a stroke width                              |
| `ch`                                                                                                     | `width`, `min-width`, `max-width`, `flex-basis`, grid columns  | a reading measure (`max-width: 65ch`, `minmax(24ch, 1fr)`)                                   |
| `vh`, `svh`, `dvh`, `vw` and the other viewport units                                                    | `width`, `height`, `min-*`, `max-*` only                       | a section that fills the screen; **not** in padding or margin                                |
| `fr`, `deg`, `turn`, unitless numbers (`flex`, `z-index`, `opacity`, `aspect-ratio`, `font-weight`, ...) | everywhere                                                     | not lengths                                                                                  |
| `color-mix()` of `var(--color-*)` tokens                                                                 | any colour                                                     | a tint of tokens is still tokens (the `soft` button does this); its `%` shares are not sizes |
| `calc()`, `min()`, `max()`, `clamp()` of tokens                                                          | any                                                            | arithmetic on tokens; a literal inside is still reported                                     |

**Instead of what is refused:** a grid of cards of at least 18rem is `repeat(auto-fit, minmax(calc(var(--space-96) * 3), 1fr))` (or `minmax(24ch, 1fr)`); a shadow ring is an `outline`, not `box-shadow: 0 0 0 2px`; letter-spacing, named font sizes, fixed line heights and `cubic-bezier()` have no token and are not used. If a design needs something the tokens cannot express, add a token (a schema change, decided in its own task) instead of a literal.

**Where the check lives:** `tools/design-lint/` (`design-values.mjs` is the policy, `eslint-plugin.mjs` the TypeScript rule, `check-css.mjs` the command `pnpm lint` runs after ESLint). Tests: `tests/lint/design-values.test.ts`. The rule applies to `src/sections` only; `src/renderer/tokens-css.ts` and the rest of `src/` may write raw values.
