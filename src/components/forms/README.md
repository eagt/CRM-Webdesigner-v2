# src/components/forms

The form pattern for server-action forms (UI2.5): shadcn `Field` components, a server action that validates with Zod, and `useActionState`.

**Belongs here:** helpers that turn a Zod error into per-field messages, the field wrapper that wires `aria-invalid` and `aria-describedby`, and the hook that focuses the first invalid control.

**Must not:** hold a screen's own schema, labels or messages (those live beside the screen, in its `strings.ts`), call Supabase, or import from `src/crm`, `src/editor` or the site folders. The decision and the reasons are in `docs/plans/shadcn-ui-migration.md` under UI2.5. A working example is `/dev/ui-form-pattern`.
