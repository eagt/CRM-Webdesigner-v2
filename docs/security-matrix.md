# Security matrix: tables and server actions (X.3h)

Who may do what, and which test proves it. People: **A** administrator, **T** team member on the company, **T-** team member not on it, **C** client on it, **C-** client of another company (same organisation), **O** administrator of another organisation, **∅** signed out. "Clients never delete" holds everywhere.

## Tables (schema `public`, all with row-level security on)

`tests/integration/auth-rls-sweep.test.ts` fails if a table is added without a line in its grid, or without RLS. It also proves, for every table: ∅ is refused on select, insert, update and delete; nobody but A deletes anything (A only on assignments and grants); T-, C- and O see nothing of the company; no client or team member reads the usage log, AI settings, email queue or organisation settings.

| Table | Read | Write | Delete | Detailed tests |
| --- | --- | --- | --- | --- |
| organisations | own organisation's people | none (server only) | nobody | rls-policies |
| memberships | own row; A the organisation's | none (server only) | nobody | rls-policies, access-model |
| organisation_settings | A | none (server only) | nobody | rls-policies, organisation-settings |
| companies | A all; T and C their companies | A inserts; name only (`client_text_edits` is server only) | nobody (archive is server only) | rls-policies, company-lifecycle |
| company_assignments | own rows; A all | A | A | rls-policies, access-model |
| capability_grants | own rows; A all | A (never delete to a client) | A | rls-policies, client-no-delete |
| section_grants | own rows; A all | A | A | rls-policies, access-model |
| sites | by company | none (server only) | nobody | rls-policies, site-repository |
| site_domains | by company (same rule as the site) | none (server only) | nobody (the server removes one, after rights) | domains, auth-rls-sweep |
| site_versions | by company | none (server only, trigger on clients) | nobody | rls-policies, client-no-delete, permissions-table |
| text_edits | by company | none (server only; a client of an opted-in company, trigger checks the opt-in) | nobody (append only; a decision once) | text-edits, auth-rls-sweep |
| company_notes | by company | by company, as oneself | nobody (append only) | company-notes |
| review_comments | by company | by company, as oneself; resolve columns only | nobody | review-comments |
| review_events | by company | by company, as oneself, trigger checks the walk | nobody | review-states |
| export_events | A all; C steps and own exports | by company, as oneself, trigger checks the rules | nobody | export-events |
| ai_usage | A | server only | nobody | ai-usage, rls-policies |
| ai_provider_settings | nobody (server only) | server only | server only | ai-provider-settings |
| email_outbox | nobody (server only) | server only | server only | email-outbox |

## Server actions

A server action is found by its id, so hiding a page protects nothing. `tests/crm/server-actions-signed-out.test.ts` calls every exported action with nobody signed in and requires a refusal with no database use. It fails if an action is added without being listed. The rest of the table is the role check behind the action.

| Actions | Role rule | Where it is checked | Role tests |
| --- | --- | --- | --- |
| changeRole, savePersonAccess, saveProvider, clearProvider, sendTestEmail | A of the organisation | `resolveAdminContext` | admin, admin-actions |
| invite | A | `createInvite` | auth |
| submitClientAnswers | A, T, C on the company | `submitClientAnswers` | client-questionnaire, permissions-table |
| readAnswers, saveAnswers | A, T on the company, C by diff check | `edit-answers.ts` | edit-answers-permissions |
| submitTextEdit | C on the company, only when it has opted in; never A or T (they edit directly) | `text-edits.ts`, trigger `text_edits_check_insert` | text-edits |
| setClientTextEdits | A of the organisation | `text-edits.ts` | text-edits |
| decideTextEdit | A, and T on the company; never C (C: not allowed; others: not found); a team member's section limit still applies | `decide.ts`, `save-version.ts`, trigger `text_edits_decide_only` | text-edit-decisions |
| saveVersion, restoreVersion | by capability; C never removes | `save-permission.ts` | save-permissions, permissions-table |
| listHistory, compareVersion | A, T and C on the company | `version-history.ts` | version-history, permissions-table |
| latestVersion | A, T and C on the company (T-, C-, O: not found) | `latest-version.ts`; **fixed in X.3h** | auth-rls-sweep |
| publishSite, unpublishSite | A, or T with the right | `publish-site.ts` | publish-site, permissions-table |
| listDomains, addDomain, checkDomain, removeDomain | A, or T with the `publish` right; never C | `domains/domains.ts` (`publishDenialsFor`) | domains |
| publishReview | A, T on the company | `publish-review.ts` | publish-review |
| generateSite, generateCompanySite | A, T on the company; never C | `mayStartWriting` | generation, permissions-table |
| readSite, importSite, readCompanySite, importCompanySite, readSiteAgain, importSiteAgain | A, T on the company; never C | `mayStartWriting` | site-import, site-import-again |
| prepareMediaUpload | A, T on the company | `media/uploads.ts` | media-upload-permissions |
| verifyMediaUploads | A, T on the company (same gate as prepare); only paths of that company | `media/verify.ts` | media-verify |
| company (create, rename, delete, restore) | A; T on the company (create makes T assigned); never C | `manageCompany` | company-lifecycle |
| addComment, replyToComment, setCommentResolved | any role on the company | `review/` | review-comments |
| addNote | any role on the company | `review/` | company-notes |
| requestReview, decideReview | T asks, C answers | `review/` and trigger | review-states |
| openExportAccess, closeExportAccess, declineExport, fulfilExport | A (requestExport: C) | `export-access.ts` and trigger | export-events |
| signIn, signOut, setPassword | the person's own session | Supabase Auth | auth |

Route handlers: `/api/font-upload` (same origin, signed in, `uploadFontFor`: font-upload), `/api/export/check` and `/download` (same origin, signed in, A or C with access: export-download), `/api/email/drain` (bearer secret from the database job, refused when unset: email-outbox-cron), `/live/...` and, for a verified custom domain, the root of that host (`/api/live-host`, reached by a rewrite on the `Host` header; public by design, off until X.3 is done; an unverified host is the same plain 404).

## Uploads: every way a file enters (X.3i)

Limits come from the `media` bucket (50 MiB, the declared types: jpeg, png, webp, avif, gif, mp4, webm, vtt, and woff2 for the server's font writes; no SVG) and from the app. "Content" means the first bytes read by `media/sniff.ts`.

| Way in | Who | Size | Type and content | Name and place | Count and quota |
| --- | --- | --- | --- | --- | --- |
| Media upload: signed address (`prepareMediaUpload`), then a PUT from the browser, then `verifyMediaUploads` | A, T on the company; never C | request: the organisation's limit (at most 50 MB; captions 1 MB). Stored file: the bucket's 50 MiB, and the organisation's limit **read back by verify** | request: the declared type is in the list. Stored file: **verify** reads the first bytes and the stored type, and removes the whole request when they disagree | built by the server under `org/<org>/company/<company>/`, extension from the checked type, never from the file name | at most 4 files a request; 1 GB per organisation checked when signing |
| Direct write to the bucket with a person's session (the editor does not do this) | A, T on the company (policy `can_write_media`); never C | the bucket's 50 MiB only | the bucket's declared-type list only | policy: the name must be inside the company and **end in a media extension** (X.3i); `.woff2` refused | none (see below) |
| Font upload `/api/font-upload` | A, or T on the company with the design right | 4 MiB read from the body (bounded), the organisation's limit, 1 GB | WOFF2 header, table directory and a Brotli stream that decompresses to the size it says (`isUsableWoff2`) | `org/<org>/company/<company>/<uuid>/font.woff2`, written by the server | quota only; licence note required |
| Site import: the scraper's pictures | A, T on the company (`mayStartWriting`) | scraper limit (5 MB), then the organisation's limit and the 1 GB | the scraper reads the real image header (`imageSize`) and refuses SVG; the stored type is the sniffed one | `buildMediaPath` under the company | tries per slot, quota |
| Questionnaire logo | as media upload | as media upload | the browser decodes the image first; the server step is the media upload's, without verify (the logo form has no verify call) | as media upload | as media upload |

**Fixed in X.3i:** (1) a stored file's content and size were never read by the server (only the browser's declared type): `verifyMediaUploads` now does, and removes the request's files when they fail; (2) the bucket's policies did not tie a name to a type: a team member writing straight to the bucket could store a page as `page.html` under image/png; new and renamed names must now end in a media extension (migration `20261230120000_media_name_extension.sql`).

**Left, and why it is accepted:** (a) a team member with their own session can still write straight to the bucket without calling verify, and so skip the organisation's size limit and the 1 GB check (each file is still under 50 MiB, a media name and a listed type; the files are served with their declared image, video or caption type, never as a page). Closing it needs a storage trigger or a per-request size that Supabase Free does not offer. (b) A font reference in a spec is checked for the organisation and the exact address, not for the company; the path is an unguessable id, and the file is public by address anyway. (c) The questionnaire's logo form does not call verify yet.

**Owner decision (2026-12-30):** (a), (b) and (c) are accepted. (a) is to be raised again when a site is live. Clients cannot upload a logo today (they paste a link); **X.32** adds client uploads with the read-back, so (c) is closed there.
