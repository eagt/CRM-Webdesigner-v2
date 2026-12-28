# src/editor

The editing UI for a site: section list, content forms, token editor, version history and the live preview.

**Principle:** every change to a spec is versioned. The editor changes a spec only by saving a new version through the repository layer, and it validates input with the `spec` schemas.

**Belongs here:** editor components and state, with component and axe tests.

**Must not:** put design values in components (tokens only), let clients delete content, or rely on the UI alone for access control (row-level security decides). The editor is not part of an export, so nothing in `renderer`, `sections` or `export` may import it (enforced by lint).

## Current contents (P4.1: the shell, P4.2: section edits)

The page list, the section list and a live preview. P4.2 added reorder, add from the library and change variant on an **in-memory draft** (nothing is saved: autosave, versions and undo are P4.7); copy forms are P4.3, and so on (`docs/tasks.md`, Phase 4). The shell is a pure component: the spec comes in as a prop and nothing is read or saved from inside it, so where a spec is loaded from and who may see it are the **host's** decision (the dev addresses below today, the signed-in editor route from P5).

| Path                                                        | What                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SiteLinks.tsx`                                             | The links row (answers, account, Sign out) after the skip link; keeps the draft before any move, stops the move if it cannot. Knows no routes or auth: the host passes them                                                                                                                                           |
| `EditorShell.tsx`                                           | The screen (`<main>`): skip link, `h1`, the pages as a `nav`, the sections and the preview as labelled regions, a polite live region for what a click did. `spec` and `sectionCss` are its main props; the optional `siteLinks` (P5.1a) adds links to the answers and the account and Sign out, passed in by the host |
| `PageList.tsx`, `SectionList.tsx`                           | A list of buttons each (`aria-current` marks the selected one; the section list is an `ol`). A hidden section and a type with no design yet say so in words                                                                                                                                                           |
| `PreviewPane.tsx`                                           | The frame. `srcDoc` is the whole document from the real renderer (`PageDocument`), `sandbox="allow-same-origin"`: no script runs, no form is sent, no link leaves. A link to another page of the site selects that page, any other link does nothing                                                                  |
| `preview-document.tsx`                                      | `renderPreviewDocument(spec, slug, sectionCss)`: `planPage` with `includeHidden` and `basePath: "/preview"`, `siteCss`, `renderToStaticMarkup`. Pure, so a change to the spec can be shown in the browser. Section CSS is read on the server (`readSectionCss` needs `fs`) and passed down as text                    |
| `preview-dom.ts`                                            | What the editor does to the document inside the frame: `pageSlugOfHref`, `findSectionElement` (by the order the plan drew the sections, since sections carry no marker), `showSelection` (outline in the editor's own colour, scroll when asked)                                                                      |
| `outline.ts`, `state.ts`, `strings.ts`, `editor.module.css` | The two lists made from a spec; the selection (`reconcile` repairs a stale one); every word; the layout (the grid, skip link and the comment anchors; `--crm-*` tokens only, never the site's. The look of the panels is Tailwind and shadcn, see `editor-ui.tsx`)                                                    |
| `editor-ui.tsx`, `EditorControls.tsx`                       | The shared Tailwind class constants of the panels (`GROUP`, `FIELD`, `LIST`, `ENTRY`, `ROW_BUTTON`, `WARNING` and so on) and the shadcn form controls they share: `EditorSelect` (a controlled Select; `""` is a normal value; `onChange` only for a real change), `SelectField` and `CheckField` (UI4.7)             |

**How a host uses it.** Pass a validated `SiteSpec` and `readSectionCss()` (server only). Dev hosts today, both under `src/app/(app)/dev/editor/`: `fixture/<name>` (fixed data, `ENABLE_DEV_PREVIEWS=true` only; the screenshot tests) and `stored/<site id>` (reads a stored site; needs the previews flag AND the test actor, and is a real 404 everywhere the actor is off, `src/proxy.ts`; the e2e test). P5.1 replaces the second with the real, signed-in route and deletes the actor.

**Rules the shell keeps** (so P4.2 onwards keep them): focus is never moved by a selection (the person stays on the button they used); a followed link inside the preview moves focus to the frame, because the frame reloads; every change of selection is announced; the selection is repaired against the spec on every render (`reconcile`), so a spec that changes under it (P4.7 undo, P4.10 a newer version) never shows a page or section that is gone. The preview shows hidden sections (the live site and the export do not); a section type with no component yet (`isImplemented`) is listed and cannot be outlined.

**Where later tasks plug in.** The draft spec and its history (P4.7) replace the `spec` prop with state in `EditorShell`; device previews (P4.6) set the frame's width; the token editor (P4.5) changes `spec.design.tokens`, which `renderPreviewDocument` already turns into the stylesheet each time.

## Section edits (P4.2)

| Path                                      | What                                                                                                                                                                                                                                                                              |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `transforms.ts`                           | Pure edits: `moveSection`, `addSection`, `changeVariant`, `canMoveBy`, `canAdd`, `newSectionId`. Spec in, new spec out (parsed with `siteSpecSchema`, input untouched); a refusal comes back as `{ ok: false, reason }`. There is no delete, and clients can never delete content |
| `section-starter.ts`                      | The library (`LIBRARY_TYPES` = `implementedSectionTypes`) and the placeholder content a new section starts with                                                                                                                                                                   |
| `SectionList.tsx`                         | Move up / Move down per row (`aria-disabled` at the ends, focus put back on the button used) and native drag and drop onto another row                                                                                                                                            |
| `SectionLibrary.tsx`, `VariantPicker.tsx` | "Add a section" buttons; the layout select for the selected section                                                                                                                                                                                                               |

**Rules.** The draft is state in `EditorShell`, replaced when the host passes a different `spec`; its status is the save line (P4.7). The renderer draws footers after `<main>`, so every edit leaves a page with its footers last, and a page has one footer. A moved, added or re-laid-out section is announced in the live region, and focus stays on the control used. Drag and drop is an addition (pointer only), never the only way. To add a type to the library, give it a component first (`implementedSectionTypes`) and a starter in `section-starter.ts`.

## Copy forms (P4.3)

| Path               | What                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `content-form.ts`  | `fieldsFor(type)`: the form of a section type, read from its Zod content schema (text, long text, email/phone/URL, toggle, reference, page, group, list with its `min` and `max`, choice, and blocks: a list whose entries are each of a kind, a custom section's `blocks`, P8.3b). Path helpers, `blankValue`, `blockBlank`, `pruneContent`, `issueText`. Two small tables for what a schema cannot say (`REFERENCE_KEYS`, `MULTILINE_KEYS`) |
| `ContentForm.tsx`  | Draws `Field`s: labels, required words, problems tied to fields, add/remove of entries and optional groups with focus handling. Knows no section type                                                                                                                                                                                                                                                                                         |
| `SectionPanel.tsx` | The **Edit <section>** region: local form state, visibility checkbox; offers each change to the draft                                                                                                                                                                                                                                                                                                                                         |
| `transforms.ts`    | `updateSectionContent` (whole spec parsed; issues relative to `content`) and `setSectionVisible`                                                                                                                                                                                                                                                                                                                                              |

**Blocks (P8.3b).** `ContentForm` draws a custom section's blocks as one group per block, named by position and kind ("Block 2: Text"), with that kind's fields (a block's kind never changes: a new kind is a new block), Move Up, Move Down and Remove; a choice of kind and Add Block at the end. A columns block is a list of columns (two or three: Add Another Column disappears at three), each with its own blocks. Removing a block or a column is a delete: with `canRemoveBlocks` false (no `delete` right) there is no Remove and the form says so; the server counts a custom section's blocks (`keptItems` in `src/crm/save-permission.ts`).

**Rules.** The form copies no rule: the spec schema decides, the draft only ever holds valid content. Media, form and gallery ids are shown, never typed (P4.4). To change a section's content shape, change `src/spec`; the form follows. A new key that is an id or a paragraph goes in the tables in `content-form.ts`.

## Media library (P4.4)

`MediaField` replaces the read-only id of a media slot: what is there now, **Choose/Replace**, **Edit details** (alt text or title, credit) and **Remove from this section** (the file stays in the library). The picker is a region in place, not a modal: focus goes to its heading on open and back to the button on Escape or Close. It offers the library (filtered by what the slot takes: `visual` image or video, `video` a video, others an image), an upload form and, where a video fits, a video-link form.

- `media-upload.ts` has the steps without any interface (check, read size, make copies, ask the server, send, build the item); `media-browser.ts` has the canvas and `fetch` half; `media-types.ts` has `MediaHost` (how files are sent) and `MediaEnv`. `EditorShell` takes an optional `mediaHost`; with none, uploads say they are unavailable and the library and video links still work. `EditorWithUploads` is the host with the server action (the dev stored editor uses it; P5.1 may replace the action with a direct signed-in upload).
- A pick, an upload or a link is one edit: `updateSectionContent(spec, id, content, { addMedia })` adds the item to the library and sets the field in one parse, and every content edit sets `section.media` to the ids its content uses. `updateMediaItem` changes alt text, title, credit or captions everywhere.
- Must not: pick paths or organisations in the browser (the server builds paths from the actor), or import `@/crm/media/uploads` in client code (it is server-only; use `send.ts`).

## Design tokens (P4.5)

| Path                  | What                                                                                                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `token-transforms.ts` | `setColor`, `applyPalette`, `applyContrastFixes`, `setFont`, `setFontPairing`, `setTypeRatio`, `setBaseSize`, `setFluid`, `setRadius`, `setShadows`, `setButtonStyle`, `setMotion` |
| `token-warnings.ts`   | Which contrast warning belongs beside which colour, and the large-heading-with-`fluid: false` rule                                                                                 |
| `TokenPanel.tsx`      | The **Design** region: selects of scale steps, curated fonts, hex fields with inline warnings                                                                                      |

**Rules.** Nothing takes a free-form value: steps come from the scales in `src/spec/tokens.ts`, fonts from the curated list, colours are hex and go through the contrast checker. Any change sets `design.template` to `custom`. Warnings are shown, never a gate. Add a token control by adding a transform, a test and its words in `UI.tokens`.

**Dark theme (P3.20a).** `setColor`, `applyContrastFixes` and `colourWarnings` take a `theme` (`light`, the default, is `colors`; `dark` is `darkColors`). `addDarkTheme` makes `darkColors` from the main primary (the questionnaire's "Light and Dark" palette) and `removeDarkTheme` takes it away. The panel draws one `ColourSet` per palette; the dark one's fields are named "… (dark theme)". The preview's "Show the Dark Theme" toggle passes `theme` to `renderPreviewDocument`, which writes `data-theme` on the page (the frame runs no script).

## Template picker (P10.2)

| Path                     | What                                                                                                                                                                                                                                                            |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `template-transforms.ts` | `switchTemplate(spec, id, { keepColours?, keepFonts? })`, `planTemplateSwitch`, `replacedByHand`: spec in, new spec out, parsed, nothing mutated or saved                                                                                                       |
| `TemplatePanel.tsx`      | The **Template** region above Design: the templates with their descriptions, the keep boxes (only when colours or fonts are the person's) and **Apply Template**; asks first (**Replace My Settings** / **Cancel**) when settings set by hand would be replaced |

**Rules.** A switch changes `design.template`, `design.tokens` and the variants of the types a template has a variant for. It never touches content, styled text, media, forms, navigation, SEO or the order of pages and sections. Colours and fonts that differ from the current template's are the person's and stay by default; a `custom` site's always count as theirs. Saving the draft is what makes the version (it is one undoable edit). The template data lives in `src/spec/templates.ts`; this panel reads it and never copies a value.

## Device previews (P4.6)

| Path               | What                                                                                           |
| ------------------ | ---------------------------------------------------------------------------------------------- |
| `devices.ts`       | `DEVICE_IDS`, `deviceWidth`: phone 390px, tablet 768px (`md`), desktop `null` (fills the pane) |
| `DevicePicker.tsx` | The "Preview size" group of toggle buttons                                                     |

**Rules.** The device is view state in `EditorShell`, never in the spec. It sets the frame's real width (content-box, no CSS scale) so media queries answer it; a wider device scrolls sideways in `.previewViewport`.

## Saving, drafts and undo (P4.7)

| Path                              | What                                                                                                                                   |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `history.ts`                      | Undo history of whole valid specs: `commit` (same-key runs merge), `undo`, `redo`, `breakRun`, limit 100. No selection, no device      |
| `drafts.ts`                       | Drafts kept on the device (`localStorage`, one per site, parsed with `siteSpecSchema` on the way back), `sameContent` (ignores `meta`) |
| `SavePanel.tsx`, `save-status.ts` | Summary (Undo and Redo sit beside the preview size buttons), Save version, the one status line; the prompt for a found draft           |
| `save-types.ts`                   | `SaveHost`: how a version is written and where drafts are kept; the host passes it, a host with none (the fixture) cannot save         |

A draft is not a version. A version is written only by Save version, through `src/crm/save-version.ts` (`saveSite`, `baseVersion` check). The editor never reaches a database.

## Version history (P4.8)

`VersionHistoryPanel.tsx` (list, "Show changes", Restore with a confirmation, paging), `diff-words.ts` (a `diffSpecs` result as plain sentences), `SaveHost.history` (`HistoryHost`: `list`, `compare`, `restore`, passed by the host; absent on the fixture, where the panel says it is unavailable). Server half: `src/crm/version-history.ts` and `version-history-actions.ts`.

History is append-only: a restore writes a **new** version on top of the one the editor is on (refused with `conflict` if the site moved on). The editor then adopts it as its baseline. With unsaved changes, the undo history is kept and the restored version is one more step, so Undo brings the work back (said in the confirmation); with none, history starts again. The panel adds no `role="status"`: words go through the shell's live region.

## Navigation and search (P4.9)

`NavigationPanel.tsx` (header and footer links), `SeoPanel.tsx` (site defaults and the selected page's overrides), `CommitField.tsx` (a text field that edits the draft as you type and keeps a refused text), `seo-transforms.ts` (the pure edits). Targets are picked from the site's pages (or a typed http(s) address); the sharing image is picked from the media library with the same `MediaField`. Lengths are advice (`SEO_ADVICE`), the schema has no limit. Words go through the shell's live region.

## Concurrency guard (P4.10)

`use-newer-version.ts` asks the host (`SaveHost.latest`, read-only) for the site's newest version on window focus, when the tab becomes visible and on a slow timer; `NewerVersionNotice.tsx` says what changed (`diffSpecs` + `describeDiff`) and offers Keep editing, Load, or Combine; `merge.ts` (`mergeSpecs(base, theirs, mine)`) is the pure three-way merge: it returns a spec parsed with `siteSpecSchema`, or the list of clashes in words, and never throws or mutates. A merge result is one more history step committed with `setDraft`-style history, never a second save path: only Save version writes, and the repository's `baseVersion` check still refuses a stale save. No Realtime or websocket: detection is a server action reading one row.

## Logo panel (P3.19)

`LogoPanel.tsx` is the first panel on the left, before Pages. It picks the header logo with the media library's picker (`MediaField`), sets a background colour and a size (`meta.logoStyle`) and removes the logo. The tab icon follows it (`logo-icon.ts` makes a 192px square copy in the browser) and a tick box shows it small in the footers. Edits are pure functions in `logo-transforms.ts` (`setLogo`, `setLogoIcon`, `clearLogo`, `setLogoStyle`, `setFooterLogo`); the header is drawn by `src/renderer`. Closed without the site-wide right.

**Dark-theme logo (P3.21).** On a site with a dark theme the panel ends with the box "Logo Dark site" (`DarkLogo` in `LogoPanel.tsx`). Unticked it is all there is; ticked it offers "Upload Dark Logo", the same one-step upload as the logo (`uploadLogoFile`: the file name is the alt text), and `setDarkLogo` makes it `meta.darkLogo`. Unticking runs `clearDarkLogo`: the dark logo is no longer used and the file stays in the library (undo brings it back). A site with a dark logo opens ticked. Removing the dark theme leaves `meta.darkLogo` in the spec, unused, so adding the theme again brings it back. Check it in the preview with "Show the Dark Theme" (the frame runs no script; the preview writes `data-theme`).

## Typing on the page and word contrast (P3.20b)

- `inline-edit.ts`: `textMode(path)` (`paragraphs` for the text-area keys of `MULTILINE_KEYS`, `lines` for `address`, `single` otherwise); `readEditedText(element, mode)` reads typed text by blocks, `<br>` and new lines, and maps a DOM position to an offset in the stored string (`offsetOf`); `paragraphSpans(value)`. `findEditableText` falls back to one paragraph of a long text (`paragraph: { start, end }`), because sections draw paragraphs with no element of their own.
- `PreviewPane.tsx`: Enter finishes a one-line text; in a long text or an address it starts a new paragraph or line, and Ctrl/Cmd+Enter finishes. A paragraph edit replaces only its stretch of the stored text.
- `text-style.ts` `runContrast(look, sectionStyle, siteColors)`: the words' colour against their highlight, else the section's background, else the site's (4.5:1), with the nearest readable shade. Shown in `TextStylePanel`.
- `text-box.ts` (X.17): `snapWidth`, `snapSpace`, `applyBoxPatch` and `dragPatch` (a drag on one edge of the chosen text as a change of its box: sides change the width as a share of the container, top and bottom the space above and below; pulling the top edge up adds space, pushing it down past none pulls the text up into the block above, with negative steps down to -48; the bottom edge likewise for the next text). `TextBoxPanel` has the same values as controls (range and selects), for people who cannot drag (WCAG 2.2, 2.5.7). `PreviewPane` draws four handles over the frame around the chosen text (`onBoxText`); `setTextBoxes` in `transforms.ts` writes the section's `textBoxes`.

**Galleries (P8.2b).** `GalleryPanel.tsx` edits the items of the selected gallery section's gallery (caption, Move Up/Down, Remove, add from the media picker); `gallery-transforms.ts` holds the edits, each checked by `siteSpecSchema`. Site-wide rights open it; Remove needs `delete`.

**Blog posts (P8.5a).** `BlogPanel.tsx` ("Blog Posts") shows when the selected section is the blog's post list: every post, newest first, drafts too, each with its status and date; New Post (a draft dated today, "New post" at the first free address `new-post`, `new-post-2`…, by the newest post's author or the site's name), with focus on its Title; the open post's fields (title, address with where its page is, date, author, category from the blog's list, tags separated by commas, excerpt, cover from the media picker, the Markdown body as text, status); Remove Post with `delete` only. "Blog Settings" holds posts per page and the categories (add; remove only while no post uses one). Edits are in `blog-transforms.ts` (`addPost`, `updatePost`, `removePost`, `addCategory`, `removeCategory`, `setPostsPerPage`, `parseTags`, `postsNewestFirst`), each checked by `siteSpecSchema`; `updatePost` returns the schema's problems by field, in words, and the panel shows them at the field (`CommitField` keeps the refused text). Site-wide rights open it; the server counts fewer posts as a delete (`keptItems`).

**Post preview (P8.5b).** The open post is view state in `EditorShell` (`openPostId`, never in the spec). While the blog's list is selected, `PreviewPane` gets `postId` and `renderPreviewDocument(..., { postId })` draws that post's own page with `planPostPreview` (drafts too; editor only), titled "Preview of the post …"; an edit keeps the frame's scroll place. Close Post, another section, or a page link in the frame shows the page again. "Picture in the text" picks a library image (or uploads one) and adds `![](media:<id>)` at the end of the body.

## DESIGN.md upload (P10.4)

`DesignMdPanel.tsx` reads a bounded local file, presents the parser's report as text, and applies the result to the draft only when requested. Applying replaces the design tokens (including defaults for unspecified values) and previous guidelines, marks the design custom, and uses the normal undo and Save Version path. The panel is under the design permission gate. An unreadable or oversized file clears the previous report; a later selection supersedes an earlier read.

## Custom font upload (P10.5)

The design-gated `FontUploadPanel` asks for a family, heading or body slot, WOFF2 file, licence note and explicit confirmation. The browser first checks that it can decode the selected font. A successful upload is one undoable draft edit; Save Version persists it. The preview writes a font-face rule for uploaded token fonts. The browser sends the file to the authenticated, site-authorized upload endpoint; storage paths are chosen by the server.

## Publishing (P11.1)

`PublishPanel` (top of the left column) says which version is live and which is being edited ("Live: version 2, editing version 5", or "Not published. Editing version 5."), lists the gate's findings in two lists (fix before publishing, check before publishing) and offers **Publish This Version** and, while a version is live, **Unpublish Site**. Publishing is a pointer, not a version (`sites.published_version`): neither button writes a spec version, so editing and saving a newer version never changes what is live. Publish acts on the saved version being edited (with unsaved changes it asks for a save first, and it is off while that version is already live or has a blocker). Unpublish needs no saved draft and is never held up by findings. The server holds the same rights (`EditorRights.publish`) and runs the same gate on the spec of the version; the panel only says so early. `saveHost.publishedVersion`, `saveHost.publish` and `saveHost.unpublish` carry the pointer; `saveHost.review` (optional) adds the review warning for the version being published. "Request Review" and "Request Changes" do not save `in_review` or `draft`: a new version voids an open review request.

## Custom domains (P11.3)

`DomainsPanel` (left column) adds a domain, shows the TXT record to create, checks it ("Check Now") and shows the state (`pending`, `verified`, `live`). The rules and the calls are in `src/crm/domains` (see `src/crm/README.md`); the panel only shows them.
