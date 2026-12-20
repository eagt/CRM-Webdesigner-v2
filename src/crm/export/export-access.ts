import { z } from "zod";
import type { Role } from "../auth/membership";
import { mayViewCompany } from "../portal/companies";
import type { Viewer } from "../portal/viewer";

/**
 * Who may export, and the audit log (P9.8). Every step is a row of
 * `export_events` (append-only); the database holds the rules in a trigger
 * (only an administrator opens or closes access and answers a request, only a
 * client asks, a client exports only while access is open, a team member
 * never), so these functions map its refusals to words and decide nothing the
 * trigger would not. Row-level security is the second wall (the policies are
 * proven with real sign-ins in `tests/integration/export-events.test.ts`).
 *
 * "Plan exit": the brief lets a client export on plan exit, by themselves or
 * through an administrator. There is no plan model yet, so an administrator
 * records it: `openExportAccess` (self-serve) or, with access closed, the
 * client sends `requestExport` and an administrator exports for them and
 * marks it `fulfilExport`, or `declineExport` with a note.
 * Outcomes never throw.
 */

export type ExportFailure =
  "invalid" | "not_found" | "not_allowed" | "wrong_state" | "failed";
export type ExportOutcome =
  { ok: true; id: string } | { ok: false; code: ExportFailure };

export const MAX_EXPORT_NOTE = 2000;
/** Rows of the log shown on the screen. */
export const EXPORT_LOG_LIMIT = 100;

export type ExportKind =
  | "access_opened"
  | "access_closed"
  | "requested"
  | "declined"
  | "fulfilled"
  | "exported";

const note = z
  .string()
  .transform((text) => text.trim())
  .pipe(z.string().min(1).max(MAX_EXPORT_NOTE));

const companyOnly = z.strictObject({
  companyId: z.uuid(),
  note: note.nullable().optional(),
});
const declineSchema = z.strictObject({
  companyId: z.uuid(),
  note,
});
const exportedSchema = z.strictObject({
  companyId: z.uuid(),
  siteId: z.uuid(),
  version: z.number().int().min(1).max(1_000_000),
  totalBytes: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  fileCount: z.number().int().min(0).max(10_000_000),
  large: z.boolean(),
});

interface Row {
  organisationId: string;
  companyId: string;
  kind: ExportKind;
  note?: string | null;
  siteId?: string;
  version?: number;
  totalBytes?: number;
  fileCount?: number;
  large?: boolean;
}

async function write(viewer: Viewer, row: Row): Promise<ExportOutcome> {
  const { data, error } = await viewer.db
    .from("export_events")
    .insert({
      organisation_id: row.organisationId,
      company_id: row.companyId,
      kind: row.kind,
      actor_id: viewer.userId,
      note: row.note ?? null,
      site_id: row.siteId ?? null,
      version: row.version ?? null,
      total_bytes: row.totalBytes ?? null,
      file_count: row.fileCount ?? null,
      large: row.large ?? null,
    })
    .select("id")
    .single();
  if (error) {
    if (error.message.includes("export:role")) {
      return { ok: false, code: "not_allowed" };
    }
    if (error.message.includes("export:state")) {
      return { ok: false, code: "wrong_state" };
    }
    // The version does not exist.
    if (error.code === "23503") return { ok: false, code: "not_found" };
    return { ok: false, code: "failed" };
  }
  return { ok: true, id: data.id };
}

async function step(
  viewer: Viewer,
  kind: ExportKind,
  input: unknown,
  allowed: readonly Role[],
  schema: z.ZodType<{ companyId: string; note?: string | null }> = companyOnly,
): Promise<ExportOutcome> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid" };
  try {
    if (!(await mayViewCompany(viewer, parsed.data.companyId))) {
      return { ok: false, code: "not_found" };
    }
    if (!allowed.includes(viewer.role)) {
      return { ok: false, code: "not_allowed" };
    }
    return await write(viewer, {
      organisationId: viewer.organisationId,
      companyId: parsed.data.companyId,
      kind,
      note: parsed.data.note ?? null,
    });
  } catch {
    return { ok: false, code: "failed" };
  }
}

/** An administrator lets the client of the company export by themselves. */
export const openExportAccess = (viewer: Viewer, input: unknown) =>
  step(viewer, "access_opened", input, ["admin"]);

/** An administrator takes that away again. */
export const closeExportAccess = (viewer: Viewer, input: unknown) =>
  step(viewer, "access_closed", input, ["admin"]);

/** The client asks an administrator for an export. */
export const requestExport = (viewer: Viewer, input: unknown) =>
  step(viewer, "requested", input, ["client"]);

/** An administrator turns a request down; the note says why. */
export const declineExport = (viewer: Viewer, input: unknown) =>
  step(viewer, "declined", input, ["admin"], declineSchema);

/** An administrator marks a request as done. */
export const fulfilExport = (viewer: Viewer, input: unknown) =>
  step(viewer, "fulfilled", input, ["admin"]);

/**
 * The audit row: a package was built and handed to this person. Call it
 * BEFORE handing the package over, so an export that is refused is never
 * delivered and one that is delivered is always logged.
 */
export async function recordExport(
  viewer: Viewer,
  input: unknown,
): Promise<ExportOutcome> {
  const parsed = exportedSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid" };
  const i = parsed.data;
  try {
    if (!(await mayViewCompany(viewer, i.companyId))) {
      return { ok: false, code: "not_found" };
    }
    if (viewer.role === "team") return { ok: false, code: "not_allowed" };
    const site = await viewer.db
      .from("sites")
      .select("id")
      .eq("id", i.siteId)
      .eq("company_id", i.companyId)
      .eq("organisation_id", viewer.organisationId)
      .is("archived_at", null)
      .maybeSingle();
    if (site.error) return { ok: false, code: "failed" };
    if (!site.data) return { ok: false, code: "not_found" };
    return await write(viewer, {
      organisationId: viewer.organisationId,
      companyId: i.companyId,
      kind: "exported",
      siteId: i.siteId,
      version: i.version,
      totalBytes: i.totalBytes,
      fileCount: i.fileCount,
      large: i.large,
    });
  } catch {
    return { ok: false, code: "failed" };
  }
}

export interface ExportLogRow {
  id: string;
  kind: ExportKind;
  actorId: string;
  actorRole: Role | null;
  note: string | null;
  siteId: string | null;
  version: number | null;
  totalBytes: number | null;
  fileCount: number | null;
  large: boolean | null;
  createdAt: string;
}

export interface ExportStatus {
  /** Whether the client may export by themselves. */
  access: "open" | "closed";
  /** Whether a request from the client is waiting for an administrator. */
  request: "open" | "none";
  /** This person may build and download an export now. */
  mayExport: boolean;
  /** This person may ask an administrator for one. */
  mayRequest: boolean;
  /**
   * Steps, newest first. An administrator sees all; a client the steps and
   * their own exports; a team member none (as the policies say).
   */
  log: ExportLogRow[];
}

export type ExportStatusOutcome =
  | { ok: true; status: ExportStatus }
  | { ok: false; code: "invalid" | "not_found" | "failed" };

const roleOf = (v: unknown): Role | null =>
  v === "admin" || v === "team" || v === "client" ? v : null;

/** The state of exporting for a company, as this person sees it. */
export async function exportStatus(
  viewer: Viewer,
  input: { companyId: string },
): Promise<ExportStatusOutcome> {
  if (!z.uuid().safeParse(input.companyId).success) {
    return { ok: false, code: "invalid" };
  }
  try {
    if (!(await mayViewCompany(viewer, input.companyId))) {
      return { ok: false, code: "not_found" };
    }
    const rows = await viewer.db
      .from("export_events")
      .select(
        "id, kind, actor_id, note, site_id, version, total_bytes, file_count, large, created_at, seq",
      )
      .eq("company_id", input.companyId)
      .eq("organisation_id", viewer.organisationId)
      .order("seq", { ascending: false });
    if (rows.error) return { ok: false, code: "failed" };
    const all = rows.data;
    const lastOf = (kinds: string[]) => all.find((r) => kinds.includes(r.kind));
    const access =
      lastOf(["access_opened", "access_closed"])?.kind === "access_opened"
        ? "open"
        : "closed";
    const request =
      lastOf(["requested", "declined", "fulfilled"])?.kind === "requested"
        ? "open"
        : "none";
    const visible =
      viewer.role === "admin"
        ? all
        : viewer.role === "client"
          ? all.filter(
              (r) => r.kind !== "exported" || r.actor_id === viewer.userId,
            )
          : [];
    const shown = visible.slice(0, EXPORT_LOG_LIMIT);
    const people = [...new Set(shown.map((r) => r.actor_id))];
    const roles = new Map<string, Role>();
    if (people.length > 0) {
      const m = await viewer.db
        .from("memberships")
        .select("user_id, role")
        .eq("organisation_id", viewer.organisationId)
        .in("user_id", people);
      if (m.error) return { ok: false, code: "failed" };
      for (const r of m.data) {
        const role = roleOf(r.role);
        if (role) roles.set(r.user_id, role);
      }
    }
    return {
      ok: true,
      status: {
        access,
        request,
        mayExport:
          viewer.role === "admin" ||
          (viewer.role === "client" && access === "open"),
        mayRequest:
          viewer.role === "client" && access === "closed" && request === "none",
        log: shown.map((r) => ({
          id: r.id,
          kind: r.kind as ExportKind,
          actorId: r.actor_id,
          actorRole: roles.get(r.actor_id) ?? null,
          note: r.note,
          siteId: r.site_id,
          version: r.version,
          totalBytes: r.total_bytes === null ? null : Number(r.total_bytes),
          fileCount: r.file_count,
          large: r.large,
          createdAt: r.created_at,
        })),
      },
    };
  } catch {
    return { ok: false, code: "failed" };
  }
}
