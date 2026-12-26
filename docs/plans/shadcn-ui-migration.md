# Plan: move the CRM UI to shadcn/ui

Status: **conditional go for UI1, approved by the owner on 2026-12-25.** No migration ships until the contrast and seven-width screenshot gates pass (section 8, UI0.5). Written 2026-12-24.

## 1. Goal and scope

Replace the look of the CRM, the editor and the client portal with shadcn/ui, taken as it comes: its components, colours, typography, radius and spacing. We do not keep our own `--crm-*` colours, fonts or spacing.

**In scope:** `src/app` (CRM routes), `src/crm`, `src/editor`.

**Out of scope, and stays as it is:**

- `src/sections`, `src/renderer`, `src/export` and every generated or exported site. A site's look comes from its own spec tokens. The editor shows sites inside an iframe (`PreviewPane`, `srcDoc`), so shadcn's CSS cannot leak into them.
- The spec and its design tokens (`src/spec`).
- The `design-lint` check on `src/sections` and its test.

## 2. Where we are today

- Next.js 16 App Router, React 19. No Tailwind, no component library, no icon library, no form library.
- Styling is plain CSS and 10 CSS-module files (about 3,300 lines in `src/crm`, `src/editor` and the global file), all built on `--crm-*` tokens in `src/app/(app)/globals.css`.
- 18 files use `--crm-*`, including two layout tests: `tests/crm/review-layout.test.ts` and `tests/editor/editor-layout.test.tsx`.
- Every screen has axe checks, Playwright screenshots at seven widths (macOS baselines only) and, for flows, e2e tests. Button labels live in `strings.ts` files and follow Title Case (`tests/lint/button-labels.test.ts`).
- The CRM has no dark mode today.

## 3. What shadcn/ui gives us

Facts below come from the official docs (read 2026-12-24).

- Components are **copied into our repo** and owned by us. It is not a runtime library. The CLI installs the packages they need (Radix UI or Base UI, and so on).
- It needs **Tailwind v4**. Theme values are CSS variables (`--primary`, `--background`, `--radius`, `--sidebar-*`, `--chart-*`).
- A preset from the `/create` page sets style, base colour, theme, icon library, fonts and radius. `shadcn init --preset <code>` applies it. Later, `shadcn apply <code> --only theme` or `--only font` swaps the theme without touching components.
- Fixed at `init`: component `style`, `baseColor`, and whether CSS variables are used. Changing these means reinstalling components.
- Useful parts for us: Sidebar, Dialog, Table (with TanStack Table), Field components for forms with React Hook Form and Zod, Sonner toasts, Tabs, Select.

**Not yet verified (must be settled in step 0):**

- What `base=ui-sdk` in the `/create` link means. The docs list only `base`, `radix` and `aria`.
- That every package the CLI adds is free and open source, from each vendor's official page (cost rule).

## 4. Decisions (answered, see section 8)

| #   | Decision                                | My suggestion                                                                                                                                                             |
| --- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | The preset code                         | You pick it on `/create`. I decode it with `shadcn preset decode` and check contrast before we start.                                                                     |
| 2   | Base library | UI SDK (beta), chosen by the owner. Fallback if the spike fails: Base UI. |
| 3   | Touch target size                       | Today we use 44px (`--crm-target`). shadcn buttons are shorter. WCAG 2.2 AA needs only 24px. Keep 44px on touch screens, or accept shadcn's sizes? Your call.            |
| 4   | Dark mode                               | Not now. The preset ships dark tokens, so it can be switched on later as its own task.                                                                                    |
| 5   | Icons                                   | The preset's icon library (usually Lucide).                                                                                                                               |
| 6   | Rules that must change                  | `CLAUDE.md` ("tokens only", "no hard-coded colours"), `src/crm/README.md`, the two layout tests. They are updated in the last step, not before.                           |

## 5. Steps and tasks

### How we work through it

- **Branches and pull requests:** one branch and one pull request per step, except step 4 (one per screen group) and step 0 (the spike branch is thrown away).
- **Commits:** one commit per task, with the task ID (for example `feat(UI1.2): cascade layers for Tailwind`). The task's checkbox below is ticked in that same commit. Never tick a task whose tests are missing or failing; if it is only partly done, leave it unticked and add a short note under it.
- **Order:** tasks go in the order listed. Each is started fresh: re-read `CLAUDE.md`, this plan and the READMEs of the folders it touches.
- **After each task**, I give you a ready-to-paste prompt for the next one. At the end of a step I push, open the pull request, run the checks and, after your look at the result locally, squash-merge.
- **Deploy:** only when you say so. Merging deploys nothing.
- **Tests:** written first, scoped checks before each commit (see `CLAUDE.md`). Step 0 writes no merged code.

### Step 0. Spike (throwaway branch `ui0-spike`, never merged)

Done when: the go or no-go and the findings are written under "Decisions" (section 8).

- [x] **UI0.1** Check the preset `bbVL8a0` and the packages. Decode the preset (`shadcn preset decode`). Confirm from each vendor's official page that Tailwind, shadcn/ui, `@ui-sdk/core`, `@ui-sdk/react` and every package the CLI adds are free, with no account or key. Note what `npx skills add` writes and where.
  - Done 2026-12-24: all packages free, no account or key. Findings in section 8. UI0.2 diffs `package.json` against that table.
- [x] **UI0.2** On `ui0-spike`: run `pnpm dlx shadcn@latest apply --preset bbVL8a0` (and `init` first if it asks). Note exactly what changed, and whether `components.json` says `ui-sdk`.
- [x] **UI0.3** Test the three risks: (a) Tailwind's reset against our existing CSS, with cascade layers; (b) one UI SDK component under Vitest and jsdom, with axe; (c) the new components with `cacheComponents` on a real page.
- [x] **UI0.4** Run the existing contrast and axe tests against the preset's colours, and measure bundle size before and after.
  - Input for UI0.5: four preset contrast pairs fail; see UI0.4 findings.
- [x] **UI0.5** Write the findings and the go or no-go under "Decisions". If UI SDK (beta) fails a risk, say so and give the fallback (Base UI). This is a docs-only commit on branch `ui0-findings`, from `main`.

### Step 1. Foundation (branch `ui1-foundation`)

Done when: Tailwind and the preset are installed, every existing screen looks the same as before (no baseline changes), and the boundary test passes.

- [x] **UI1.1** Boundary first: add `src/components/ui` with a `README.md`. Add it to the `CLAUDE.md` folder table. Update `importBoundaries` and `tests/lint/import-boundaries.test.ts` so `spec`, `sections`, `renderer`, `export`, `ai` and `scrape` cannot import it. Write the failing test first. Add `.claude/skills/` and `skills-lock.json` to `.prettierignore`, retain both in git, and verify ESLint ignores them.
- [x] **UI1.2** Install Tailwind v4 with PostCSS, `components.json`, the `cn()` helper and the preset's CSS variables. The Tailwind import goes only in `src/app/(app)/globals.css`, never in the site routes. Correct the four failing token pairs and verify their thresholds; check painted contrast, including opacity and focus states, in a browser before using the theme.
- [x] **UI1.3** Cascade layers so Tailwind's reset sits below our unlayered CSS. Restore heading weight, form-control typography and icon-button padding explicitly from our tokens; existing screenshots at all seven widths are the gate.
  - Done 2026-12-25, UI1.2 and UI1.3 in one pull request (decided by the owner): UI1.2 alone changed existing screens (the DESIGN.md import panel overflowed at 320px, the sign-in heading lost its weight), so its own full check could not pass.
  - **How the reset is handled:** `globals.css` declares `@layer theme, base, crm-restore, components, utilities;` after the UI SDK layer import. The `crm-restore` layer sits above Tailwind's reset and below its components and utilities. It sets `revert` on every property the reset touches (heading size, weight and margins; list bullets and padding; link colour; form-control font, colour, border, padding and background; the file-selector button; images and svgs; code fonts), so the browser default returns wherever no CRM rule sets the property (our unlayered CSS always wins). Elements inside a shadcn component (`data-slot`) are excluded and keep the reset they are written for.
  - **Test:** `e2e/css-reset.spec.ts` builds 29 bare elements in the app and in a blank frame (same box-sizing and body font size) and compares the properties the reset changes. Failed first with 247 differences; passes now.
  - **Gate:** `e2e/design-md.spec.ts` (the 320px overflow was the file input: the reset made it inherit the page font, so its minimum width grew) and the full screenshot suite at seven widths: no baseline changed. Two shots (`portal` at 360, `editor` services-selected at 768) failed once in the full run and passed alone; this is the known intermittent pattern in X.21.
  - **Left for later:** painted contrast of component states (opacity, hover, focus ring) can only be measured once components exist. UI1.4 (Button) and UI2 must do it; the tokens themselves are covered by `tests/ui1/contrast.test.ts`.
- [x] **UI1.4** One component (Button) with a smoke test and axe, to prove the setup, including `cacheComponents`.
  - Done 2026-12-25. `pnpm dlx shadcn@latest add button` (style `ui-sdk-maia`) wrote `src/components/ui/button.tsx`, identical to the spike's. No dependency was added (`package.json` and the lockfile are unchanged). The file imports `cn` from the `cn` package, as the CLI wrote it; `src/lib/utils.ts` re-exports the same function. The primitive sets `data-slot="button"` itself, so the `crm-restore` exclusion works; `tests/ui1/button.test.tsx` checks it.
  - **Tests:** `tests/ui1/button.test.tsx` (name, native `type="button"`, `data-slot`, click, tab order, disabled, axe on every variant and size). Failed first (no module). `e2e/ui-button.spec.ts` on the production build: Enter and Space press once each after hydration, a disabled button ignores a click, axe with colour contrast, and the painted contrast below. The jsdom keyboard test can only check focus and tab order (jsdom has no tab key and does not turn Enter or Space into a click), so the real keys are in the e2e.
  - **`cacheComponents`:** `/dev/ui-button` (`src/app/(app)/dev/ui-button/`, a dev preview behind `ENABLE_DEV_PREVIEWS`, like the others; not a production route). `pnpm build` lists it as `○` (static, prerendered) and writes `.next/server/app/dev/ui-button.html`. The production server answers it with `x-nextjs-cache: HIT` and `x-nextjs-prerender: 1`. It also holds a stateful client handler (`ClickCounter`), which UI0.3 had not tested: it hydrates and counts. Screenshots at seven widths: `screenshots/ui-button.spec.ts` (darwin baselines only).
  - **Painted contrast (the item UI1.2 left open).** Measured in Chromium with agent-browser (one session, closed afterwards) on `/dev/ui-button`: colours resolved on a canvas (so `oklch`, `color-mix` and alpha become pixels), opacity blended in, page white. The e2e repeats it for every variant, at rest, on hover and with the keyboard focus. Result before the fix: every variant passed except `destructive`, whose text sits on a tint of itself (`bg-destructive/10`, `hover:bg-destructive/20`): **3.97:1 at rest, 3.31:1 on hover** (needs 4.5:1), and its focus indicator (`border-destructive/40`, `ring-destructive/20`) was **2.12:1 / 1.44:1** against the page (needs 3:1). axe's `color-contrast` found the same node.
  - **Fix (the only edits outside the Button's own files):** the light `--destructive` token went from `oklch(0.577 0.245 27.325)` to `oklch(0.48 0.2 27.325)` in `globals.css` (chroma lowered so the colour is inside sRGB; the browser and `tests/ui1/contrast.test.ts` then agree), and the Button's destructive variant now uses a solid `focus-visible:border-destructive` with `ring-destructive/40`. The unit test `destructive text on its own tint` (light and dark, 10% and 20%) failed first. No `crm-restore` change was needed. The dark token already passed.
  - **After the fix (painted):** text, at rest / on hover / focused. default 17.2 / 9.2 / 17.2, outline 15.5 / 17.7 / 15.5, secondary 16.4 / 14.5 / 16.4, ghost 16.6 / 18.2 / 16.6, destructive 5.9 / 4.9 / 5.9, link 17.9 / 17.9 / 17.9. Focus indicator against the page: border 18.1:1 (destructive 7.2:1) and a 3px ring of 3.45:1 (destructive 2.3:1; its border carries the 3:1). The outline variant's edge is 4.5:1. **Disabled** (`disabled:opacity-50`, default variant): text 3.35:1 on its background. WCAG exempts disabled controls, so no test asserts it; it is recorded so nobody is surprised by how pale it is.
  - **Left for later:** hover is measured with the real pointer only for the six variants in the preview; selected and expanded states (`aria-expanded`) belong to the components that use them (UI2).
- [x] **UI1.5** Full check: `pnpm run deploy -- --check` (this step touches `package.json`, config and global CSS).
  - Done 2026-12-25 on `main` at `3278e2c8` (clean, equal to `origin/main`). **Result: all checks passed, first run, 13 minutes, nothing deployed.** Typecheck, lint and format clean; 6034 unit and component tests (295 files); 924 integration tests (3 todo, existing); 313 end-to-end tests; 938 screenshot tests at seven widths.
  - **Step 1 "Done when", from evidence:** (1) Tailwind and the preset are installed (UI1.2). (2) No existing baseline changed: `git diff --name-status e63bc7b1^ 3278e2c8` lists only seven added files, `screenshots/ui-button.spec.ts-snapshots/ui-button-screenshot-{320,360,390,430,768,1024,1280}-darwin.png` (the new Button preview); no existing PNG is modified or deleted. (3) `tests/lint/import-boundaries.test.ts` passes (50 tests).
  - Step 1 is closed. Step 2 has not been started and nothing was deployed (the Button preview is a dev route behind `ENABLE_DEV_PREVIEWS`; the next `pnpm run deploy` ships the Tailwind foundation).

### Step 2. Primitives (branch `ui2-primitives`)

Done when: every component the screens need is in `src/components/ui`, each with axe and keyboard tests.

- [x] **UI2.1** Form controls: Input, Label, Textarea, Select, Checkbox, Radio Group, Field.
  - Done 2026-12-25: added the ui-sdk-maia primitives and a gated `/dev/ui-forms` preview. The CLI also added Separator because Field imports it; no package dependency changed. UI2.3 retains its broader Separator work.
  - The generated controls used `border-input` (1.26:1 against the page); changed their edges to the existing `border-border` token. No UI1 token or file changed.
  - Tests: component name, slot, state, focus and axe checks; real keyboard, axe and painted placeholder, border, error and focus checks; seven new Darwin preview screenshots. The first component test failed before installation on the missing Input module; further state and browser tests were added during implementation.
  - Follow-up 2026-12-25: the earlier focus check only measured the border, which was already visible at rest. A new keyboard-focus regression failed first: the invalid focus ring painted at 1.48:1. Input, Textarea, Checkbox, Radio Group and Select now use the contrast-tested ring on invalid keyboard focus while retaining the existing invalid-state styles. The browser checks the invalid focus ring on each control, including checked checkbox and radio states; exact slot assertions and the existing state, axe and keyboard tests cover the rest. The seven preview baselines remain unchanged. The original tests added after implementation cannot be made historically test-first; that limitation remains recorded above.
- [x] **UI2.2** Feedback and overlays: Alert, Badge, Dialog, Tooltip, Skeleton, Toast (`ui-sdk` has no Sonner; see UI0.1 findings).
  - Done 2026-12-25: `pnpm dlx shadcn@latest add` installed the six ui-sdk-maia components. The CLI preserved the existing Button and added no dependency; preset, pinned UI SDK packages, Remix icons and theme remain unchanged. `/dev/ui-feedback` is behind `ENABLE_DEV_PREVIEWS`. Skeleton is used inside a named status, the toast preview uses `Infinity` for a persistent example, and its close label is Title Case from the UI strings file.
  - Component tests cover alert and badge variants, slots, named dialog and tooltip, and five toast types with axe. Browser checks cover modal focus and restoration, tooltip keyboard focus and Escape, toast F6 and Escape, slots, axe with colour contrast on the preview and open overlays, and painted alert, badge, dialog, tooltip and toast text (4.5:1); the actionable destructive badge focus border and the focused toast ring each meet 3:1. Darwin screenshots cover the preview, dialog, tooltip and toast at all seven widths. No existing baseline changed.
  - Test order: the initial component suites were written before installation and failed on absent imports; those failures did not individually reach every primitive. Browser and screenshot specs were written first, but their initial production build stopped on the missing component imports before they could exercise the missing preview. Additional toast-type, state, slot and contrast assertions were added after installation. The new badge preview test failed first on the absent link. A toast close-label test failed on the generated sentence case before the strings fix. A later focus measurement failed while the transition was in progress; disabling transitions for measurement exposed the settled, passing border. Tooltip and toast tests wait for hydration before interaction. These limitations are recorded rather than claiming every assertion failed before implementation.
  - No full deploy check was required by CLAUDE.md: the diff changes no shared schema, tokens, global CSS, package or lockfile, configuration, migration or deploy tooling. Nothing was deployed.
- [x] **UI2.3** Navigation and data: Tabs, Table, Dropdown Menu, Card, Separator, Sidebar.
  - Done 2026-12-26: `pnpm dlx shadcn@latest add` installed Tabs, Table, Dropdown Menu, Card, Sidebar and, because Sidebar imports them, Sheet and the `useIsMobile` hook (`src/hooks`, with a README and a row in the `CLAUDE.md` folder table). No package dependency was added (`package.json` and the lockfile are unchanged). The CLI also tried to overwrite five existing files (Button, Input, Separator, Skeleton, Tooltip); they were restored, so no UI1 or earlier UI2 file changed. Separator needed nothing beyond UI2.1's version: orientation, `decorative` and the slot are tested. `/dev/ui-navigation` is behind `ENABLE_DEV_PREVIEWS`, listed in `e2e/dev-previews.spec.ts`; no screen was migrated.
  - **Fixes found by the tests (each failed first):** (1) the Table's scrolling container was not focusable on a small screen (axe `scrollable-region-focusable` at 320px, and no keyboard way to scroll): it is now a tab stop, named by the table's caption, only while it overflows (`ResizeObserver`). (2) A collapsed desktop Sidebar was moved off-screen but its links stayed in the tab order: the container is now `invisible` when collapsed, and the visibility change is part of the slide transition so the animation still shows. (3) The light `--sidebar-ring` (`oklch(0.708 0 0)`) painted 2.48:1 against the sidebar (needs 3:1); it is now `oklch(0.2 0 0)`, the same as `--ring` (17.3:1 painted). `tests/ui2/sidebar-tokens.test.ts` covers the sidebar tokens, which UI1.2's test did not. (4) The generated `useIsMobile` set state inside an effect (our `react-hooks/set-state-in-effect` lint rule rejects it); it now reads the media query with `useSyncExternalStore`, same behaviour, no extra render. (5) Sidebar's "Toggle Sidebar" and the Sheet's "Close" are in `src/components/ui/strings.ts`.
  - **Tests:** `tests/ui2/navigation.test.tsx` (15: names, roles, state, slots, axe for every Tabs variant and orientation, the table region, the open menu, the Sidebar on a wide and a phone width), `tests/ui2/sidebar-tokens.test.ts` (2). `e2e/ui-navigation.spec.ts` (18, production build): real keys for Tabs (arrows, Home, End, a disabled tab never selected), Dropdown Menu (Enter, Space, arrows, Home, End, Escape and focus restored; checkbox and radio items), Sidebar (button, Control+B, a collapsed sidebar cannot be tabbed into; on a phone a keyboard opens the dialog, focus stays inside, Escape returns focus; with touch, a tap opens it, follows a link and a tap outside closes it); axe with colour contrast at 320, 390, 768 and 1280px, on the open menu and on the open phone sidebar; painted contrast; the page is prerendered. Screenshots: `screenshots/ui-navigation.spec.ts`, the preview and the open menu at seven widths (14 new darwin baselines; the 56 ui screenshots, new and earlier, pass and no existing baseline changed). Earlier `ui-button`, `ui-forms`, `ui-feedback`, `dev-previews` and `css-reset` e2e still pass.
  - **Painted contrast** (Chromium, text unless noted): tabs selected 19.8, rest 5.1 (line 5.3), hover 18.2, focused tab edge 16.6 and ring 3.4; menu item Profile 19.8 at rest, 16.4 on hover and focus; destructive Sign Out 7.2 / 5.9 / 5.9; table head 19.8, cell 16.6, selected row 15.2, footer 15.9; sidebar link 19.0, active 16.4, group label 7.5, hover 16.4, focus ring 17.3. All pass 4.5:1 (text) and 3:1 (focus indicator).
  - **Decisions:** the primitives write their own `data-slot` values (`tabs-tab`, `menu-item`, `menu-trigger`, and `button` on the Sidebar's trigger, `dialog-content` on its phone sheet), so tests assert those and use `data-sidebar` for the trigger and the sheet; the `crm-restore` exclusion works on any `data-slot`. A disabled tab can take focus (the ARIA pattern allows it) but is never selected. `SidebarProvider` writes a `sidebar_state` cookie (UI preference only, no tracking; remember it if cookie wording is ever needed) and binds Control or Command + B; UI3 decides whether the editor keeps that shortcut. The Sidebar is a dialog under 768px and a fixed column from 768px, both reachable by keyboard and touch (touch tap targets measured at 24px or more in the e2e). jsdom does not implement `:popover-open`, so component tests query popover roles with `hidden: true`; real visibility is in the e2e.
  - **Test order:** the component tests were written first and failed on the missing modules, then on the real gaps (strings, collapsed tab order, Table region); the slot expectations that failed were my guesses at the primitives' names and were corrected to what they write. The e2e and screenshot specs were written after the components were installed (installing was needed to build the preview), and failed first on the Table region (axe at 320px), the sidebar ring and the tab behaviour; the preview's menu items were first fixed instead of stateful (my preview bug), found by the checkbox test.
  - **Fix to a UI2.2 spec (the only earlier file touched):** the first `pnpm run deploy -- --check` failed twice on `e2e/ui-feedback.spec.ts` "axe includes colour contrast in the preview and open overlays": axe ran right after the dialog opened, while its fade-in (a CSS animation, which the spec's `transition: none` does not stop) left the text part transparent. It was a latent flake in UI2.2 (4 of 20 runs failed under parallel load, with no code of this task involved). The spec now waits for every finite animation to end before each axe run (the skeleton's endless pulse is skipped); 40 of 40 pass under the same load. Axe still checks the same rules, on the settled state.
  - **Full check:** `globals.css` changed (one token), so `pnpm run deploy -- --check` was run on the branch. The first run failed on the UI2.2 flake above (343 of 344 e2e). **Second run, on `1e297c35`: all checks passed, 14 minutes, nothing deployed.** Typecheck, lint and format clean; 6060 unit and component tests (300 files); 924 integration tests (3 todo, existing); 344 end-to-end tests; 987 screenshot tests at seven widths. Nothing was deployed.
- [x] **UI2.4** Button labels: check that `tests/lint/button-labels.test.ts` also sees the shadcn Button, and extend it if not. Labels stay in the `strings.ts` files in Title Case.
  - **Done 2026-12-26.** The scan did not see the shadcn components. It now reads the children of `Button`, `DialogTrigger`, `DialogClose`, `SheetTrigger`, `SheetClose`, `DropdownMenuTrigger`, `DropdownMenuItem`, `DropdownMenuCheckboxItem`, `DropdownMenuRadioItem`, `SidebarTrigger`, `SidebarMenuButton`, `TabsTrigger`, `ToastAction` and `ToastClose`. It also reads any element whose `render` prop is a `Button` or a link with "button" in its attributes (`render={<a className="button" />}`). Icon-only buttons use their `aria-label`, as before. No exceptions were added.
  - **Test order:** the fixture tests (a sentence-case label in each component must fail the scan, a Title Case `Button` must pass, a `Badge` is ignored) were written first, with the scan's new rules switched off: 10 of 13 failed because the old scan found no label in those components. Then the rules went in and all 13 pass. For that, the helper gained `scanSource(file, source)`, so a fixture can be scanned without a file; `findButtonLabels` uses it.
  - **Labels found:** 27 labels in `src/components/ui` and the `/dev/ui-*` previews (for example "Open Dialog", "Account Menu", "Sign Out", "Open Company", "Close", "Toggle Sidebar"). All are already in Title Case, so no label needed fixing and no component or preview was touched. "Sidebar" and "Displays the mobile sidebar." are the sr-only dialog title and description, not buttons. Unresolved: none.
  - **Checks:** typecheck, lint, format and the `tests/lint` folder pass; the vitest `--changed` run passes. No e2e or screenshots (no UI changed).
- [x] **UI2.5** Decide the form pattern: shadcn Field components with our server actions and Zod. Add React Hook Form only if a screen needs it (new dependency, free check first). Write the decision here.
  - **Done 2026-12-26. Decision: forms are native `<form action>` + `useActionState` + a server action that validates with Zod + shadcn `Field` components. No React Hook Form, no new dependency.**
  - **The pattern** (`src/components/forms`, example at `/dev/ui-form-pattern`): (1) the schema lives beside the screen; its messages come from the screen's `strings.ts`. (2) The server action parses the `FormData` with Zod and returns `{ status, errors, values }`; `fieldErrors(zodError)` gives one message per field (the first issue, in schema order). (3) `FormTextField` wraps `Field` + `FieldLabel` + `Input` or `Textarea` + `FieldError`: it sets `data-invalid` on the Field, `aria-invalid` on the control and `aria-describedby` to the hint and the error (`FieldError` is `role="alert"`). (4) `useFocusFirstError` focuses the first `aria-invalid` control after each failed submit. (5) Controls are uncontrolled and take `defaultValue` from `state.values`, because React resets the form after an action. (6) The form has `noValidate`, so the server's Zod message is the only message (as the sign-in form already does). (7) The state type goes in its own file, not in `actions.ts` (a server-action file may export only functions). (8) Button labels stay Title Case in `strings.ts`.
  - **Why:** every form here already works this way (`SignInForm`, `AccessForm`, the admin forms), the server must validate anyway (access is enforced on the server, never only in the UI), and the same Zod schema can later run in the browser for live checks. It keeps one source of messages and no extra code in the client bundle.
  - **Rejected:** (a) React Hook Form with `@hookform/resolvers`: it duplicates what the server action and `useActionState` already do, holds the state in the browser (we need the server's answer anyway), and adds two dependencies for no screen that needs them. (b) The shadcn `Form` component (it is built on React Hook Form). (c) Client-only validation with a server check behind it: two places for the same rule. (d) A single form-level error string, as today's auth forms use: a screen reader cannot tell which field failed.
  - **When to revisit:** add React Hook Form only for a screen that needs live validation across fields, field arrays or very large forms (the editor's panels are the likely case, UI4.7). Then check from the vendor's current official documentation that it is free for this project first (Cost rule), name the source here, and add it in that task's pull request. Nothing was added now, so no cost check was needed.
  - **Tests:** `tests/ui2/form-pattern.test.ts` (`fieldErrors` keeps the first message per field; the action returns Zod messages and the typed values; valid input is accepted) and `tests/ui2/form-pattern.test.tsx` (aria-invalid, aria-describedby, role alert, data-invalid, focus on the first invalid control, typed values kept, axe with errors showing). Written first: they failed on the missing modules. Removing the `useFocusFirstError` call makes the focus test fail. `e2e/ui-form-pattern.spec.ts` (3, production build, real server action): errors and focus, values kept then a valid submit, axe with contrast. The page is also in `e2e/dev-previews.spec.ts`. No screenshots (no existing screen changed). `package.json`, the lockfile, tokens and global CSS are unchanged, so no full deploy check was run. Nothing was deployed.
  - **Not done on purpose:** no screen was migrated; the Select, Checkbox and Radio Group wrappers are added in the first screen that needs them (UI4.1 and later), following the same wiring.

### Step 3. App shell (branch `ui3-shell`)

Done when: every signed-in screen sits in the new shell, and the skip link, focus order and keyboard tests pass.

- [x] **UI3.1** `SignedInShell`, header and navigation on the Sidebar. The editor keeps its own frame (`SignedInGate`, no account header).
  - **Sidebar defaults to settle first (owner agreed 2026-12-26, from the UI2.3 note):** (1) Control or Command + B is off unless a screen turns it on with a prop, and it ignores key events from inputs, textareas and editable text (the editor's text-style panel uses Control+B for bold, and the browser's own Control+B must not be hijacked). (2) `SidebarProvider` writes no `sidebar_state` cookie: nothing reads it (we do not use the server-side initial state), so it would only be sent with every request. Default open on desktop, toggled per visit; add persistence later only if asked, with its own test. Tests first: Control+B does nothing unless enabled and not inside an input; no cookie is written on toggle.
  - **Done (UI3.1):** `SidebarProvider` takes `keyboardShortcut` (off by default; ignores inputs, textareas, selects and contenteditable) and writes no cookie. `SignedInShell` builds the role's links and hands them to the client `ShellFrame` (Sidebar, skip link first, `aria-current` on the longest matching path, email and Sign Out in the footer, a top bar with the trigger; under 768px the Sidebar is a dialog). `SidebarInset` has `as="div"` because screens draw their own `<main id="main">`. `HeaderHeight` is deleted. The editor route moved out of `(framed)`, so it has no account header, and so **no Sign Out or Companies link until UI4.7** (decision for the owner). Editor e2e tests about the account header were rewritten; the "leaving through the account header keeps the draft" test was removed because its subject is gone (the Edit Answers test still covers the draft). `editor.module.css` comments still mention the sticky account header (the variable falls back to 0); clean up in UI4.7 or UI5.1. UI3.2 puts Sign Out into the account menu.
  - **Fix (UI3.1-fix, after #137):** the editor keeps its account header. Taking it away removed Sign Out, Companies and Account from the editor; the owner rejected that. Decision: a small `EditorAccountBar` (src/crm/auth: shadcn Button and link styles, labels in `strings.ts`, `signOutAction`) plus `HeaderHeight` restored, and the editor route lives in `(signed-in)/(editor)` under a layout that draws the bar. Why not the Sidebar: the editor's three columns and preview frame keep their current behaviour, and `--crm-header-height` already positions its sticky columns. Every other screen keeps `SignedInShell` (Sidebar, Control+B opt-in, no cookie). The editor e2e tests and their original assertions were restored from 4de63658. The old auth test "account header stays at the top while the page scrolls" targeted `/companies`, which now has the Sidebar, so it moved to the editor (phone width) in `e2e/editor-shell.spec.ts`; the phone-Sidebar test stays in `e2e/auth.spec.ts`. UI3.2 note: Sign Out is in the Sidebar footer of `ShellFrame`, and the editor has its own account bar.
- [x] **UI3.2** Account menu on the Dropdown Menu, with Sign Out. Keep the skip link and focus rules.
  - **Done (UI3.2):** `AccountMenu` (src/crm/auth, client) sits in the Sidebar footer of `ShellFrame`: a full-width outline Button "Account Menu" opens a Dropdown Menu with the email as its label, an Account link and a destructive Sign Out. The menu is portalled, so Sign Out runs the server action from `onClick` inside `startTransition` (a `<form>` could not wrap it). Labels come from `strings.ts`. The skip link stays the first stop; Escape closes the menu and focus returns to the trigger (ui-sdk does this; tested in jsdom and in `e2e/auth.spec.ts`, with axe on the open menu). Control+B stays opt-in and no cookie is written. `e2e/support/sign-in.ts` has `signOutFromMenu`; the auth e2e tests use it.
  - **Decisions:** the menu replaces only the Sidebar footer's Sign Out. The editor keeps its own account bar with a plain Sign Out button: the owner restored it in UI3.1-fix, its "account header" tests assert a visible Sign Out button, and the bar has no Sidebar to host a footer menu. Both go through `signOutAction`, so behaviour is the same. The Account link is in the menu and also in the navigation: the menu is the person's own place, the navigation is the page list. No baseline changed: no screenshot shows the Sidebar footer.
- [x] **UI3.3** Screenshots and e2e for the shell at all seven widths. Update only the baselines of the files this step changed.
  - **Done:** the real signed-in account shell is captured at all seven widths, with the phone Sidebar open and the account menu open. Browser checks cover the first Tab stop, current page, horizontal overflow and 24px shell and menu targets. New macOS baselines only; the editor account bar is unchanged.

### Step 4. Screens, simplest first (one branch and pull request per task)

For each task: rewrite the component tests first, keep axe clean, update only the baselines of files that changed, run the affected e2e specs. Old and new styles live side by side until each group is done.

- [x] **UI4.1** Auth: sign-in, invite, set password. Branch `ui4-1-auth`.
  - **Done 2026-12-26:** `AuthPage`, `SignInForm`, `SetPasswordForm`, `InviteForm`, `PasswordInput` and the Turnstile error use the shadcn Field, Input, Select, Button and Alert, with tokens only. Every word is in `authStrings` (`src/crm/auth/strings.ts`); button labels unchanged and Title Case. Refusals are a destructive Alert (`role="alert"`); the sign-in notice and the ready invitation link are an Alert with `role="status"`. The `/invite` page's "Only an administrator" message is a destructive Alert too. The server actions, their form fields (`email`, `password`, `confirm`, `next`, `role`, `companyId`, `captchaToken`) and every message are unchanged.
  - **Decisions:** (1) The role and company pickers are the shadcn Select. It posts its value through its own hidden input, so the actions read the same `FormData`; "No company yet" is the item with value `""`, which the schema already reads as none. (2) Errors stay one message for the form, not per field (UI2.5 prefers per field): sign-in must not say which of email and password was wrong, and per-field set-password errors would change the action's contract, which is outside this task. Revisit with the owner if wanted. (3) `INVITE_PROBLEM` moved to `strings.ts` (re-exported from `InviteForm`): the server `/invite` page cannot read a value a client module exports; the e2e test caught the empty alert. (4) The set-password hint now sits under its field (the Field pattern); it is still linked with `aria-describedby`. (5) `auth.module.css` stays (other screens use it until their group); `passwordWrap`, `passwordControl` and `eyeButton` are now unused: delete in UI5.1.
  - **Tests:** `tests/crm/auth/screens.test.tsx` and `tests/crm/password-input.test.tsx` were rewritten first and failed on the missing `authStrings`, the CSS-module classes and the missing shadcn slots; the Turnstile slot assertion was added after its change, then shown to fail against the old file. They cover slots, labels, autocomplete, hidden `next`, both Selects posting `role` and `companyId`, the company hint, Alerts and axe. e2e: `auth.spec.ts`, `admin.spec.ts`, `dev-previews.spec.ts` (100 passed); the native `selectOption` calls on the invite form became `chooseOption` (`e2e/support/select.ts`), and the alert locator is `main [role='alert']` (the Alert is a `div`). Screenshots: the 42 `auth-*` baselines at seven widths were updated; no other baseline changed. No shared code, so no `pnpm run deploy -- --check`. Not deployed.
- [x] **UI4.2** Portal: companies list, company screen, site tabs. Branch `ui4-2-portal`.
  - **Done 2026-12-26:** `CompanyList` and `CompanyManager` draw each company as a Card (`CompanyCard`) with the shadcn link style and Buttons (Edit outline, Delete destructive, Restore outline). The create, rename and delete dialog is the shadcn Dialog with a Field, Input and FieldError (the refusal is tied to the input with `aria-invalid` and `aria-describedby`). `CompanyHeader`, `SiteTabs` and the site's actions are `Button render={<Link />}`, so they stay real links (Open the Editor solid, the others dashed outline). Refusals, failures and the old-version and missing-version notices are the Alert (`role="alert"` or `role="status"`); each version in the history is a Card. The companies page and the company page use the Alert for their own refusals. Every word, route, role rule and server action is unchanged; Export Site is still the administrator's only.
  - **Decisions:** (1) The site tabs stay a `<nav>` of links with `aria-current`, not the Tabs component: each tab is its own address, and Tabs is for panels on one page (role `tablist` would promise arrow-key panel switching that links do not give). They use the ghost Button with a primary underline for the current one. (2) The dialog is controlled (`open` and `onOpenChange`), ignores close while a save runs (as the old `onCancel` did), has no corner Close button (Cancel is the close) and returns focus to the button that opened it (e2e). (3) The portal pages keep `authStyles.page` and `portalStyles.companyPage` (a lint test reads that width rule); the preview frame and the page links of `SitePreview` stay on the old CSS: they belong to the review work (UI4.6). (4) List `ul`s use `grid-cols-[minmax(0,1fr)]` and the link `whitespace-normal [overflow-wrap:anywhere]`: a long name overflowed at 320px otherwise (the existing e2e caught it).
  - **Now unused in `portal.module.css` (delete in UI5.1):** `actionRow`, `companyButtons`, `companyHeader`, `companyItem`, `companyList`, `companyName`, `dashedButton`, `history`, `historyItem`, `newSiteItem`, `oldNotice`, `outlineButton`, `siteHeading`, `solidButton`, `tab`, `tabs`, `tools`.
  - **Tests (written first, 15 failed for the right reasons):** `tests/crm/portal-screens.test.tsx` and `tests/crm/company-manager.test.tsx` now assert the slots (button, card, alert, dialog-content, input, field-error), that no old CSS-module class remains, the field error wiring, and axe (with the dialog open). jsdom has no `:popover-open`, so the dialog's buttons are queried with `hidden: true`. e2e: `company-lifecycle`, `review`, `auth` and `admin` pass (the 320px overflow test failed first, then passed after the grid fix); two selectors changed with the markup (`main [role='alert']` in `review.spec.ts`, and the dialog check in `company-lifecycle.spec.ts` looks for `[role='dialog']`, not the `<dialog>` element). Screenshots: only `screenshots/portal.spec.ts` was updated (all seven widths, 49 baselines); no other baseline changed. No shared code, so no `pnpm run deploy -- --check`. Not deployed. `/graphify . --update` was skipped: this worktree has no graph.
- [ ] **UI4.3** Account and admin: roles, access, AI provider settings, test email. Branch `ui4-3-admin`.
- [ ] **UI4.4** Questionnaire, edit answers, site import, generation flow. Branch `ui4-4-questionnaire`.
- [ ] **UI4.5** Export panel. Branch `ui4-5-export`.
- [ ] **UI4.6** Review: comments, notes, status panels. Branch `ui4-6-review`.
- [ ] **UI4.7** Editor, last because it is the biggest: shell, panels, forms, version history. The three-column layout and the preview frame keep their current behaviour. This may be split into several tasks once we get there. Branch `ui4-7-editor`.

### Step 5. Clean-up and rules (branch `ui5-cleanup`)

Done when: no `--crm-*` is left in the repo, every CRM screen uses the shadcn components and tokens, axe and all screenshot and e2e tests pass, and the exported site is unchanged in the export tests.

- [ ] **UI5.1** Delete the `--crm-*` tokens, the 10 module CSS files and any unused CSS. Remove the layer workaround if it is no longer needed.
- [ ] **UI5.2** Update `CLAUDE.md` (coding rules and folder table), `src/crm/README.md`, `src/editor/README.md`, `docs/testing.md` and the two layout tests (`tests/crm/review-layout.test.ts`, `tests/editor/editor-layout.test.tsx`). Run `/graphify . --update` before committing.
- [ ] **UI5.3** Full checks with `pnpm run deploy -- --check` and the full e2e set. Tag `ui-migration-done` and push the tag. Deploy only when you say so.

## 6. Risks

- **Contrast.** A preset can fail WCAG AA (the tweakcn theme we looked at did). Checked in step 0 and again whenever the theme changes.
- **Screenshot churn.** Every migrated screen needs new baselines at seven widths. Doing them per group keeps each pull request reviewable.
- **Bundle size and speed.** Tailwind and the component packages add weight. Measure it in the spike.
- **Two styling systems for a while.** Accepted, and limited by the layer approach and the group order.
- **Theme changes later.** Cheap for colours and fonts (`apply --only theme`). Expensive for `style` and `baseColor`, so choose those carefully in step 0.

## 7. Cost

Everything named here is open source and has no account or plan: Tailwind, shadcn/ui and its CLI, and the component packages. Each licence is confirmed from the official page in step 0 before anything is installed. tweakcn is not used.

## 8. Decisions

Owner's answers, 2026-12-24:

1. **Preset:** `bbVL8a0`, with `--base ui-sdk --template next`. The owner's prompt also installs the shadcn/ui and UI SDK skills (`npx skills add shadcn/ui`, `npx skills add vercel-labs/ui --skill ui-sdk`).
2. **Base:** `ui-sdk` (replaces the Radix or Base UI question). It is a beta library of unstyled behaviours (`@ui-sdk/core`, `@ui-sdk/react`), Apache-2.0, React 19 or newer. The shadcn CLI docs we read list only `base`, `radix` and `aria`, so step 0 must confirm that this CLI version accepts `ui-sdk`.
3. **Touch targets:** follow shadcn's settings, not our 44px.
4. **Dark mode:** not now.
5. **Icons:** follow shadcn's settings.
6. **Rules:** change `CLAUDE.md` and the READMEs to match (done in step 5).

Still to settle in step 0: that the preset decodes and passes contrast, that `ui-sdk` has no account, key or cost, and where `npx skills add` writes its files.


### UI0.1 findings (2026-12-24)

Research only. Nothing was installed or changed in the repo. Checked with shadcn CLI 4.24.1 (`pnpm dlx`, read-only commands), the public registry and each vendor's repository and npm page.

**Decoded preset** (`pnpm dlx shadcn@latest preset decode bbVL8a0`, preset version `b`):

| Setting | Value |
| --- | --- |
| Style | maia |
| Base colour / theme / chart colour | neutral / neutral / neutral |
| Icon library | remixicon |
| Font / heading font | manrope / inherit |
| Radius | small |
| Menu accent / menu colour | subtle / default |

The code does not carry the base. The base comes from `--base ui-sdk`.

**`ui-sdk` is a real base.** `shadcn init --help` lists `--base <base>` with `base, radix, aria, ui-sdk`. The [registry source](https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/bases.ts) defines it with dependencies `@ui-sdk/react` and `@ui-sdk/core` and an empty `@layer ui-sdk` in the CSS. The published [CLI docs](https://ui.shadcn.com/docs/cli) lag behind and still list only three bases. A `shadcn add button --dry-run` in a scratch folder outside the repo, with `style: "ui-sdk-maia"`, resolved and imported `@ui-sdk/react/button`, `class-variance-authority` and `cn`. The registry answers with no key or login. `init` and `apply` themselves are not run yet (UI0.2).

**Package check.** Every package below is open source or a free licence, and none needs an account, key or paid plan. Licences are read from the vendor's repository and npm page. Versions are the latest on 2026-12-24.

| Package | Version | Licence | Free? | Official source |
| --- | --- | --- | --- | --- |
| `tailwindcss` | 4.3.5 | MIT | Yes | [Next.js guide](https://tailwindcss.com/docs/installation/framework-guides/nextjs), [LICENSE](https://github.com/tailwindlabs/tailwindcss/blob/main/LICENSE) |
| `@tailwindcss/postcss`, `postcss` | 4.3.5, 8.5.35 | MIT | Yes | same guide; [npm](https://www.npmjs.com/package/@tailwindcss/postcss), [npm](https://www.npmjs.com/package/postcss) |
| `shadcn` (CLI and `shadcn/tailwind.css`) | 4.24.1 | MIT | Yes | [LICENSE](https://github.com/shadcn-ui/ui/blob/main/LICENSE.md), [manual install](https://ui.shadcn.com/docs/installation/manual) |
| `cn` | 0.5.2 | MIT | Yes | [repo](https://github.com/shadcn-ui/cn), [npm](https://www.npmjs.com/package/cn) |
| `class-variance-authority` (+ `clsx`, MIT) | 0.7.1 | Apache-2.0 | Yes | [npm](https://www.npmjs.com/package/class-variance-authority) |
| `tw-animate-css` | 1.5.0 | MIT | Yes | [npm](https://www.npmjs.com/package/tw-animate-css) |
| `@ui-sdk/react`, `@ui-sdk/core` | 0.1.0-beta.26 | Apache-2.0 | Yes | [README](https://github.com/vercel-labs/ui/blob/main/README.md), [LICENSE](https://github.com/vercel-labs/ui/blob/main/LICENSE) |
| `@remixicon/react` | 4.9.0 | Remix Icon License v1.0 | Yes, with limits (below) | [licence text](https://github.com/Remix-Design/RemixIcon/blob/master/License), [npm](https://www.npmjs.com/package/@remixicon/react) |
| `@fontsource-variable/manrope` (Manrope) | 5.3.2 | OFL-1.1 | Yes | [npm](https://www.npmjs.com/package/@fontsource-variable/manrope), [OFL](https://github.com/google/fonts/blob/main/ofl/manrope/OFL.txt) |
| `skills` CLI (`npx skills`), run once | 1.12.2 | MIT | Yes | [repo](https://github.com/vercel-labs/skills) |

- **Where the list comes from:** `shadcn`, `class-variance-authority`, `cn` and `tw-animate-css` are the packages in the official [manual install](https://ui.shadcn.com/docs/installation/manual) (it names `lucide-react` too, which this preset replaces with `@remixicon/react`). The ui-sdk packages come from the base. Remix Icon comes from the icon registry (`@remixicon/react`). Manrope's `@fontsource-variable/manrope` comes from the font registry. The Tailwind packages come from the Tailwind Next.js guide.
- **Not added by this preset:** `lucide-react`, Radix UI, Base UI, `sonner`.
- **Second-level packages:** the direct dependencies of `shadcn` and `@tailwindcss/postcss` (about 38) are all MIT, ISC, BSD or Apache-2.0 (one is `MIT OR CC0-1.0`).
- **Remix Icon limits:** free for commercial and client work. It forbids selling the icons as an icon pack, building a competing icon set and using an icon as a logo or brand mark. The CRM does none of these. The licence file is a custom licence, not an OSI one; the `remixicon` npm package says Apache-2.0, which is looser.
- **UI0.2 must compare:** diff `package.json` after the preset runs against this table. Any package not in it needs the same check before it stays.

**Things the owner should know**

1. **UI SDK is beta** (`0.1.0-beta.26`). Its [README](https://github.com/vercel-labs/ui/blob/main/README.md) says APIs and behaviour may change before general availability. Pin the exact version, with no `^`.
2. **No Sonner for `ui-sdk`.** `https://ui.shadcn.com/r/styles/ui-sdk-maia/sonner.json` returns 404. A `toast` component exists for this base. UI2.2 uses `toast` instead of Sonner.
3. **Every other planned component exists for `ui-sdk-maia`:** button, input, label, textarea, select, checkbox, radio-group, field, alert, badge, dialog, tooltip, skeleton, tabs, table, dropdown-menu, card, separator, sidebar, sheet (all HTTP 200).
4. **Button heights follow the preset:** default 36px, small 32px, large 40px, extra-small 24px (24px is the WCAG 2.2 AA minimum). This is what decision 3 accepts.
5. **Peer dependencies:** `@ui-sdk/react` needs React and React DOM 19 or newer (we have 19.3.0) and `@types/react` 19.2.10 or newer. Our `package.json` has `^19`; check the resolved version in UI0.2.
6. **pnpm 11 blocks install scripts by default.** If a Tailwind package needs one, UI0.2 will see it.

**What the two skills installs write.** From the [skills CLI docs](https://github.com/vercel-labs/skills/blob/main/docs/commands.md) (not run):

- A project install puts each skill in `.agents/skills/<name>/`, links or copies it into the selected agents' folders (for Claude Code, `.claude/skills/`) and records it in `skills-lock.json` at the repo root. `-g` installs to the user's home instead. `--copy` copies instead of linking.
- `npx skills add shadcn/ui`: the [shadcn docs](https://ui.shadcn.com/docs/skills) give this command. The repo holds two skills, `shadcn` and `migrate-radix-to-base`, so expect a prompt.
- `npx skills@latest add vercel-labs/ui --skill ui-sdk`: the command is from the UI SDK README. The `ui-sdk` skill lives at `packages/core/skills/ui-sdk/SKILL.md`, which is outside the standard discovery folders. The repo's own `.agents/skills` hold four skills marked internal. Whether `--skill ui-sdk` finds it is **not confirmed**. UI0.2 should run `--list` first.
- The skills CLI sends anonymous usage data. `DISABLE_TELEMETRY=1` turns it off ([docs](https://github.com/vercel-labs/skills/blob/main/docs/troubleshooting.md)).
- Installed skills are instructions for AI agents, not app code. Read each `SKILL.md` before keeping it. The project would also grow new folders (`.agents/`, `skills-lock.json`), so whether to keep them in git is a UI0.5 decision.

**Result:** nothing costs money, needs an account or needs a key. UI0.1 is done.


### UI0.2 findings (2026-12-24)

On local `ui0-spike`, branched from freshly fetched `origin/main`; nothing committed or pushed. Initial status: only untracked `docs/plans/`.

- `init --help` confirms `--base ui-sdk`. First init found Next.js and the alias but failed because Tailwind was missing. Installed `tailwindcss`, `@tailwindcss/postcss`, `postcss`, created `postcss.config.mjs` and added the Tailwind import, then repeated init successfully. No questions were asked. No new project or folder was proposed.
- `components.json` has `style: ui-sdk-maia`, no separate `base` field, and preserves `@/` aliases and `src/app/(app)/globals.css`. The style and button import establish the ui-sdk base. `apply` was unnecessary. Init created `src/components/ui/button.tsx` and `src/lib/utils.ts`; `add button` skipped the existing file. Button imports `@ui-sdk/react/button`.
- Tracked edits: `package.json`, `pnpm-lock.yaml`, `src/app/(app)/globals.css`. New: `components.json`, `postcss.config.mjs`, button and utils. `git diff --stat` (excluding untracked files): 3 files, 1836 insertions, 72 deletions; lockfile accounts for 1761 changed lines. CSS adds Tailwind, animation and shadcn imports, `@layer ui-sdk`, neutral light/dark tokens, theme mappings and base rules, retaining CRM CSS. No layout edits or Manrope package were produced; CSS maps font variables but the existing CRM font remains.
- Added runtime dependencies: `@remixicon/react`, `@ui-sdk/core`, `@ui-sdk/react`, `class-variance-authority`, `cn`, `shadcn`, `tw-animate-css`; dev dependencies: `tailwindcss`, `@tailwindcss/postcss`, `postcss`. All appear in the UI0.1 table; UI SDK is pinned to `0.1.0-beta.26`. Resolved `@types/react` is 19.3.0.
- Skills listing found `ui-sdk`. Both `shadcn` and `ui-sdk` installed with `--copy -a claude-code`, telemetry disabled; read both SKILL.md files. Files were copied under `.claude/skills/shadcn/` (including rules, assets, scripts and documentation) and `.claude/skills/ui-sdk/` (including references), plus `skills-lock.json`; no `.agents/` directory was written. The ui-sdk skill calls for importing `@ui-sdk/core/layer.css`, whereas init emitted only `@layer ui-sdk;`; investigate in UI0.3.
- `pnpm typecheck`: passed. `pnpm build`: passed with cache components enabled. No screenshots, e2e, or new tests run. The build does not establish that an actual UI SDK component works on a page.


### UI0.3 findings (2026-12-25)

Local spike only. The risks were tested; this is not a finding that the existing UI is visually unchanged.

- **Reset and cascade: risk confirmed.** Chromium at 390px on `/dev/auth/sign-in`, with the compiled Tailwind base layer removed via CSSOM for comparison, showed the heading weight change from 400 with the reset to 700 without it; inputs changed from 16px/24px inherited typography to 13.3333px/normal and black, and an icon button's padding and typography changed. This comparison removes the entire compiled base layer, including the preset's base rules, not just preflight. The existing unlayered body still computed to CRM text `rgb(27, 31, 36)` and system font. A separate layered red versus unlayered blue rule computed blue. Layers protect explicitly declared normal styles, not unspecified user-agent defaults; UI1.3 needs explicit remedies and screenshots at all widths. No baselines were updated.
- **Layer import:** init's `@layer ui-sdk;` reserves first priority only. The installed `@ui-sdk/core/layer.css` also declares that layer and supplies pre-hydration rules for hidden slots, mirrored elements, slider and OTP internals. Replaced the declaration with the skill's import before Tailwind. Chromium confirmed the imported rules appear in the compiled stylesheet. The shadcn skill describes runtime styles, but its declaration does not include these additional stylesheet rules. Other components and their pre-hydration behaviour were not tested.
- **Vitest/jsdom:** `pnpm exec vitest run --project component tests/ui0/button.test.tsx --reporter=dot` passed (1 test): accessible name, native button type, click callback and WCAG-tagged axe check. The shared axe helper excludes colour contrast because jsdom cannot paint; contrast remains UI0.4.
- **Next page:** added temporary spike route `/ui0-spike` using the generated button. With `cacheComponents: true` and `partialPrefetching: true`, `pnpm build` passed and reported it as statically prerendered. Chromium on a local Next dev server returned 200, rendered a 36px button, accepted a click and focus, and reported no page errors. This does not test a stateful client handler or navigation caching; other components remain unverified.
- `pnpm typecheck` passed. Browser probes used Playwright Chromium, not agent-browser. The helpers and local server were stopped. Full screenshot regression and preset contrast are not verified here.
- `pnpm lint` initially failed on the two temporary CommonJS browser probes (`no-require-imports`); after removing them it passed with 16 warnings. `pnpm format:check` failed on 26 files, including copied skills, existing spike files and those temporary probes; it was not rerun after their removal. The dev server also logged an existing `/dev/auth/[state]` diagnostic about params outside Suspense during the comparison, although the page returned 200.
### Decisions from the UI0.3 review (2026-12-25)

1. **Prettier:** Add `.claude/skills/` and `skills-lock.json` to `.prettierignore`, keep both in git, and check ESLint ignores them. Apply in UI0.5 (or UI1.1 if UI0.5 stays docs-only). Reason: vendor-written instructions should not be reformatted, and committing them keeps every clone's agent in step.
2. **Route params diagnostic:** Check `/dev/auth/[state]` on clean `main` first. If it predates the spike, log separate task X.31; UI0.5 adds it to `docs/tasks.md`. If the spike causes it, fix it in UI1. Reason: mixing an old bug into the migration would hide what the migration changed.
3. **Tailwind reset:** Restore heading weight, form-control typography and icon-button padding explicitly from tokens in UI1.3, gated by existing screenshots at all seven widths. Reason: a visual change no test catches would reach production unseen.


### UI0.4 findings (2026-12-25)

- Spike tests pass: the existing button smoke test and the new variant/size matrix, disabled and focus checks pass WCAG-tagged axe. The jsdom helper excludes colour contrast; token measurements cover the requested pairs. Typecheck and lint pass (16 warnings). Format check, screenshots and e2e were not run as instructed.
- The contrast test reads the light and dark CSS tokens, converts OKLCH to 8-bit sRGB using the project's gamut mapping, composites the dark translucent border over the background in sRGB, and calls `contrastRatio`. It records the current failures rather than pretending the preset passes: light muted foreground on muted **4.35:1** (needs 4.5), light border on background **1.26:1** (needs 3), light ring on background **2.58:1** (needs 3), dark border on background **1.26:1** (needs 3). Other requested token pairs passed. Destructive was measured as text at 4.5:1. Threshold comparisons use unrounded computed ratios; displayed numbers are rounded.
- Both production builds succeeded once. Next 16/Turbopack does not report First Load JS. The following are uncompressed artifact sizes, not transfer sizes or Next's First Load JS. Shared means the sum of `rootMainFiles` in the build manifest; CSS means all compiled static CSS files. The baseline had no `.env.local` and generated only the `off` auth fixture, while the spike build loaded `.env.local` and generated sign-in. Thus route comparison is unavailable and the builds are not fully equivalent.

| Metric (raw bytes) | Before | After | Change |
| --- | ---: | ---: | ---: |
| Shared `rootMainFiles` JS | 445,912 | 445,920 | +8 |
| `/dev/auth/sign-in` First Load JS | unavailable | unavailable | unavailable |
| All compiled CSS | 53,943 | 97,718 | +43,775 |

- Unverified: actual painted component contrast, including opacity, backgrounds, hover and focus-ring mixtures (the button uses `ring/50`); browser gamut mapping may differ from the 8-bit approximation. The shared JS proxy is not First Load JS, and the route's before/after JS remains unmeasured. No browser or visual regression was run. The route-params diagnostic is tracked separately as X.31 after reproducing it on clean main.


### UI0.5 go/no-go (2026-12-25)

**Conditional go for the foundation spike follow-up; no-go for shipping the preset unchanged.** The button smoke and axe checks and a statically prerendered page passed, but four token pairs fail their thresholds and the reset changes existing styles. UI1.2 must correct and retest the token pairs and verify painted contrast, including opacity and focus states; UI1.3 must restore reset-affected styles and pass the existing screenshots at 320, 360, 390, 430, 768, 1024 and 1280px. No migration should ship until these gates pass.

UI SDK is beta and only the button and a limited page interaction were exercised. Its other components, pre-hydration behaviour, stateful client handlers and navigation caching remain unverified. If UI SDK fails a risk that cannot be resolved, stop and reassess the base; Base UI is the fallback and needs its own compatibility, accessibility and cost checks before adoption. Pin the tested beta version. Import `@ui-sdk/core/layer.css` before Tailwind as found in UI0.3.

The raw shared JS and CSS figures above are proxies, not route First Load JS or transfer sizes; the builds were not equivalent, and route JS, painted contrast and visual regression remain unverified. Re-measure comparable builds with the same fixture configuration if a bundle decision is needed.

UI0.5 is docs-only. UI1.1 owns the Prettier and ESLint ignore checks and retains the copied skills and lock file in git. On clean main at `f7e8784a`, with `ENABLE_DEV_PREVIEWS=true`, `/dev/auth/sign-in` returned 200 and Next logged the same params-outside-Suspense diagnostic at `AuthPreviewPage`; this predates the spike and is tracked as X.31.
