# Security matrix: tables and server actions (X.3h)

Who may do what, and which test proves it. People: **A** administrator, **T** team member on the company, **T-** team member not on it, **C** client on it, **C-** client of another company (same organisation), **O** administrator of another organisation, **∅** signed out. "Clients never delete" holds everywhere.

## Tables (schema `public`, all with row-level security on)

`tests/integration/auth-rls-sweep.test.ts` fails if a table is added without a line in its grid, or without RLS. It also proves, for every table: ∅ is refused on select, insert, update and delete; nobody but A deletes anything (A only on assignments and grants); T-, C- and O see nothing of the company; no client or team member reads the usage log, AI settings, email queue or organisation settings.

| Table | Read | Write | Delete | Detailed tests |
| --- | --- | --- | --- | --- |
| organisations | own organisation's people | none (server only) | nobody | rls-policies |
| memberships | own row; A the organisation's | none (server only) | nobody | rls-policies, access-model |
| organisation_settings | A | none (server only) | nobody | rls-policies, organisation-settings |
| companies | A all; T and C their companies | A inserts; name only | nobody (archive is server only) | rls-policies, company-lifecycle |
| company_assignments | own rows; A all | A | A | rls-policies, access-model |
| capability_grants | own rows; A all | A (never delete to a client) | A | rls-policies, client-no-delete |
| section_grants | own rows; A all | A | A | rls-policies, access-model |
| sites | by company | none (server only) | nobody | rls-policies, site-repository |
| site_versions | by company | none (server only, trigger on clients) | nobody | rls-policies, client-no-delete, permissions-table |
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
| saveVersion, restoreVersion | by capability; C never removes | `save-permission.ts` | save-permissions, permissions-table |
| listHistory, compareVersion | A, T and C on the company | `version-history.ts` | version-history, permissions-table |
| latestVersion | A, T and C on the company (T-, C-, O: not found) | `latest-version.ts`; **fixed in X.3h** | auth-rls-sweep |
| publishSite, unpublishSite | A, or T with the right | `publish-site.ts` | publish-site, permissions-table |
| publishReview | A, T on the company | `publish-review.ts` | publish-review |
| generateSite, generateCompanySite | A, T on the company; never C | `mayStartWriting` | generation, permissions-table |
| readSite, importSite, readCompanySite, importCompanySite, readSiteAgain, importSiteAgain | A, T on the company; never C | `mayStartWriting` | site-import, site-import-again |
| prepareMediaUpload | A, T on the company | `media/uploads.ts` | media-upload-permissions |
| company (create, rename, delete, restore) | A; T on the company (create makes T assigned); never C | `manageCompany` | company-lifecycle |
| addComment, replyToComment, setCommentResolved | any role on the company | `review/` | review-comments |
| addNote | any role on the company | `review/` | company-notes |
| requestReview, decideReview | T asks, C answers | `review/` and trigger | review-states |
| openExportAccess, closeExportAccess, declineExport, fulfilExport | A (requestExport: C) | `export-access.ts` and trigger | export-events |
| signIn, signOut, setPassword | the person's own session | Supabase Auth | auth |

Route handlers: `/api/font-upload` (same origin, signed in, `uploadFontFor`: font-upload), `/api/export/check` and `/download` (same origin, signed in, A or C with access: export-download), `/api/email/drain` (bearer secret from the database job, refused when unset: email-outbox-cron), `/live/...` (public by design, off until X.3 is done).
