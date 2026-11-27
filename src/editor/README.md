# src/editor

The editing UI for a site: section list, content forms, token editor, version history and the live preview.

**Principle:** every change to a spec is versioned. The editor changes a spec only by saving a new version through the repository layer, and it validates input with the `spec` schemas.

**Belongs here:** editor components and state, with component and axe tests.

**Must not:** put design values in components (tokens only), let clients delete content, or rely on the UI alone for access control (row-level security decides). The editor is not part of an export, so nothing in `renderer`, `sections` or `export` may import it (enforced by lint).

## Current contents (P4.1: the shell)

The page list, the section list and a live preview. Nothing here edits yet: reorder, add and change variant are P4.2, copy forms P4.3, and so on (`docs/tasks.md`, Phase 4). The shell is a pure component: the spec comes in as a prop and nothing is read or saved from inside it, so where a spec is loaded from and who may see it are the **host's** decision (the dev addresses below today, the signed-in editor route from P5).

| Path                                                        | What                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EditorShell.tsx`                                           | The screen (`<main>`): skip link, `h1`, the pages as a `nav`, the sections and the preview as labelled regions, a polite live region for what a click did. `spec` and `sectionCss` are its only props                                                                                              |
| `PageList.tsx`, `SectionList.tsx`                           | A list of buttons each (`aria-current` marks the selected one; the section list is an `ol`). A hidden section and a type with no design yet say so in words                                                                                                                                        |
| `PreviewPane.tsx`                                           | The frame. `srcDoc` is the whole document from the real renderer (`PageDocument`), `sandbox="allow-same-origin"`: no script runs, no form is sent, no link leaves. A link to another page of the site selects that page, any other link does nothing                                               |
| `preview-document.tsx`                                      | `renderPreviewDocument(spec, slug, sectionCss)`: `planPage` with `includeHidden` and `basePath: "/preview"`, `siteCss`, `renderToStaticMarkup`. Pure, so a change to the spec can be shown in the browser. Section CSS is read on the server (`readSectionCss` needs `fs`) and passed down as text |
| `preview-dom.ts`                                            | What the editor does to the document inside the frame: `pageSlugOfHref`, `findSectionElement` (by the order the plan drew the sections, since sections carry no marker), `showSelection` (outline in the editor's own colour, scroll when asked)                                                   |
| `outline.ts`, `state.ts`, `strings.ts`, `editor.module.css` | The two lists made from a spec; the selection (`reconcile` repairs a stale one); every word; the styles (CRM tokens only, never the site's)                                                                                                                                                        |

**How a host uses it.** Pass a validated `SiteSpec` and `readSectionCss()` (server only). Dev hosts today, both under `src/app/(app)/dev/editor/`: `fixture/<name>` (fixed data, `ENABLE_DEV_PREVIEWS=true` only; the screenshot tests) and `stored/<site id>` (reads a stored site; needs the previews flag AND the test actor, and is a real 404 everywhere the actor is off, `src/proxy.ts`; the e2e test). P5.1 replaces the second with the real, signed-in route and deletes the actor.

**Rules the shell keeps** (so P4.2 onwards keep them): focus is never moved by a selection (the person stays on the button they used); a followed link inside the preview moves focus to the frame, because the frame reloads; every change of selection is announced; the selection is repaired against the spec on every render (`reconcile`), so a spec that changes under it (P4.7 undo, P4.10 a newer version) never shows a page or section that is gone. The preview shows hidden sections (the live site and the export do not); a section type with no component yet (`isImplemented`) is listed and cannot be outlined.

**Where later tasks plug in.** The draft spec and its history (P4.7) replace the `spec` prop with state in `EditorShell`; device previews (P4.6) set the frame's width; the token editor (P4.5) changes `spec.design.tokens`, which `renderPreviewDocument` already turns into the stylesheet each time.
