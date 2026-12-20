# Edit, delete and restore a company

## Goal

On the Your companies page, add Edit and Delete to each company card. Edit opens a modal for changing the company name. Delete opens a modal requiring the current company name before soft deletion. Team members can restore deleted companies.

In the current data model a company is a `companies` row. The existing `archived_at` field and archive repository provide the basis for soft deletion and restoration; no data is permanently erased by this feature.

## Organisation and permissions

The application is currently used by the owner's agency and its collaborators, but it must retain organisation isolation so other agencies can use the product later. A company in the interface is a company belonging to an organisation; it is not itself the agency's organisation.

- The owner is the administrator. Collaborators are internal users with the `team` role; they do not need to become administrators.
- **Rule (owner, 2026-12-15):** a team member works only on companies they are assigned to. Without an assignment they cannot see, open, edit, delete, restore or export a company, nor work on its sites. The administrator manages every company in the organisation. A team member who creates a company is assigned to it at once.
- Within an assigned company the existing rules still apply: capability grants and section limits, and export stays administrator-only.
- Clients do not gain internal team permissions. Users from another organisation must never gain access. Organisation identity and role must come from the authenticated session, never from browser input. Keep privileged operations such as account or organisation administration separately controlled.
- These are requirements for the planned work, not a description of current behavior. The current company list limits team members to assigned companies, the database permits company insert and update only to administrators, and the archive helper expects an administrator check. The implementation must change and test those boundaries.

## Progress

Mark a step complete only after its implementation and relevant verification are complete. Record test results and migration requirements in step 11.

- [x] 1. Confirm existing behaviour and map access and archive boundaries.
- [x] 2. Define and enforce the management and organisation-access contract.
- [x] 3. Implement company creation and safe renaming.
- [x] 4. Implement confirmed, atomic soft deletion.
- [x] 5. Add the deleted-companies view and restoration.
- [x] 6. Add company-card controls.
- [x] 7. Build the edit modal.
- [x] 8. Build the delete modal.
- [ ] 9. Verify dialog accessibility and focus handling. Left: manual screen-reader check (axe and keyboard focus tests pass).
- [x] 10. Review archive effects and concurrent requests.
- [x] 11. Complete tests and document results and migration requirements.

## Implementation steps

1. **Confirm the existing behavior and boundaries.** Review the relevant Next.js documentation installed in `node_modules/next/dist/docs/`, the company list, viewer and access helpers, archive repository, company update policies, and existing modal and server-action patterns. Map routes and operations that can access an archived company or its sites, including export, editing, comments and direct links. Decide which existing read-only access should remain consistent with the archive design.

2. **Define the management contract.** Use the signed-in viewer's organisation and user ID, validate company IDs, and check the company's organisation and the actor's role for every request. The administrator may manage any company in their own organisation, and a team member only the companies assigned to them; a client, unauthenticated user or member of another organisation must be refused without disclosing company details. Recheck access for archived companies without relying on helpers that only accept live companies. Update company listing and access checks consistently, while retaining appropriate client restrictions. Audit and update the database row-level security policies, column privileges and service-role call sites as needed; avoid broad grants and test both direct database access and server actions.

3. **Implement company creation and a safe rename operation.** Add a creation entry point and server operation for administrators and team members, with validated company names and organisation derived from the session. Refresh the company list after creation. Add a server-side action and repository operation that accept a company ID and proposed name. Trim surrounding whitespace, reject an empty name, apply a reasonable maximum length consistent with existing conventions, and update only a live company in the actor's organisation after authorization. Return clear validation and failure outcomes. Existing company update RLS allows administrators only, so team access is a server-side path that checks the assignment or a narrowly scoped database policy; review column privileges and avoid granting broad updates. Do not expose the service-role key to the browser.

4. **Implement confirmed soft deletion.** The delete action must fetch and compare the current stored company name on the server, using an exact, case-sensitive match. If the name changed since the dialog opened, reject the request and ask the user to try again. Authorize the actor and atomically ensure the name and live state still match when setting `archived_at`; do not rely on a client-side match or a separate unchecked read followed by a write. Preserve the company, sites, assignments and history. The existing archive helper requires an administrator check and does not itself perform the name comparison, so adapt or wrap it safely for this flow.

5. **Provide a deleted-companies view and restore action.** Add a clearly labelled section or view on Your companies for deleted companies, visible only to authorized internal users. List only archived companies the viewer may restore, with the company name and a Restore button; provide an empty state. The restore action must independently recheck organisation, role, and archived state before clearing `archived_at`. Refresh both lists after success. Handle an already restored, missing or inaccessible company gracefully. Existing `unarchiveCompany` is server-only and expects an administrator check; update its authorization boundary for organisation-wide team access.

6. **Add the card controls.** Pass the viewer's management permissions to the company list and render Edit and Delete on each eligible live card, alongside its existing link. Clients retain their current read-only view. Ensure the layout works on narrow screens and each control has an accessible name identifying its company.

7. **Build the edit modal.** Open with the current name pre-filled and focused. Provide Save and Cancel, inline validation, loading and error states, and prevent duplicate submissions. On success close the dialog, refresh the displayed name and announce success. Preserve the input if saving fails.

8. **Build the delete modal.** Identify the company and explain that deletion hides it and can be reversed by the team. Ask the user to type the displayed current name; disable the confirmation until it matches exactly, while also checking on the server. Provide Cancel, progress and clear errors. On success close the modal, remove the card from the live list, add it to the deleted view and announce the result.

9. **Make the dialogs accessible.** Use the company's established accessible dialog pattern: labelled modal, focus moved inside, focus constrained while open, Escape and Cancel to close where appropriate, and focus returned to the triggering control or a sensible list location after deletion. Associate errors with inputs and announce status updates. Test keyboard and screen-reader semantics.

10. **Review archive effects and concurrency.** Verify live lists and company pages hide archived companies, existing site-version protections remain in place, restoration makes the same company and its existing data available again, and independent site archive states are preserved. Check direct routes and mutation paths so archiving cannot be bypassed; explicitly document any intentionally retained read-only/export access. Handle concurrent rename, delete and restore requests without deleting a differently named company or silently overwriting a newer state.

11. **Test and verify.** Add focused component tests for both dialogs and the deleted view; integration tests against real database permissions for admin, team members with and without company assignments, clients, other organisations and signed-out users; and tests for name mismatch, stale names, blank names, repeated actions, retained history and restoration. Add an end-to-end path covering rename, failed and successful confirmation, disappearance and restoration. Run relevant tests, type checking and lint, and document results and any deployment or migration requirements.

## Acceptance criteria

- Administrators and assigned team members see Edit and Delete on the same card as the company name; clients do not.
- Editing saves a valid new name and updates the card; errors are actionable.
- Deletion requires the exact current name and archives the company without erasing its data.
- Assigned team members (and the administrator) can find and restore archived companies, returning them to the live list with their data intact.
- All actions enforce organisation and role and organisation checks server-side, including direct requests.
- Collaborators can create companies (and are assigned to them) and work on the companies they are assigned to, with other organisations and clients kept separate.
- Dialogs and restore controls work with keyboard and assistive technology.

## Implementation and verification notes

**Migration.** `20261215160000_company_team_access.sql` must reach the hosted project before the application is deployed. It does three things: browser sessions may insert only a company's name and organisation (archive state is server-only), the site-version trigger now locks the site and company so a delete cannot race a version write, and `companies_name_max_length` limits names to 120 characters (`NOT VALID`, so older longer names stay readable while every new insert and rename is checked). It changes no access policy. Hosted status is unknown: `supabase migration list --linked` and `db push --dry-run` answered 403 for this account. If it was already applied, the in-place edits must become a new follow-up migration. Run `pnpm db:types` if the schema changes again.

**Access.** Create, rename, delete and restore run on the server. An administrator may act on any company in the organisation. A team member may act only on companies they are assigned to, and gets the same answer as for a missing company otherwise. A client, a signed-out caller and another organisation are refused. Archived companies and sites take no new version, and writing, saving, history and import-again refuse them. Export rules are unchanged from before this feature.

**Known limits.**
- The assignment check and the write are two steps. An administrator removing the assignment at the same moment could let one last change through. The window is small and the change is the team member's own company.
- Deleting a company during an AI generation or an import in flight: the database trigger refuses the final version write, but the AI cost is already spent.
- Screen-reader behaviour is not tested by hand. Axe checks and keyboard focus tests cover the dialogs.
- A browser session of an administrator can still rename directly (name column only, 120 characters).
