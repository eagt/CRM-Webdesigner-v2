import { z } from "zod";
import type { Database } from "@/types/database.types";

/**
 * Organisation settings (P1.5a): what must not be hard-coded in the app. The
 * agency's public name and logo, the email sender, a support contact, feature
 * flags and limits. This is the agency's own configuration, not a site's
 * content, so it lives here and not in `src/spec`.
 *
 * Rules (the database checks the same things at a lower level, see
 * `supabase/migrations/20261126140400_organisation_settings.sql`):
 * - Strict objects: an unknown key is an error, never dropped. A new flag or
 *   limit is added here and in the defaults; rows that lack it take the default.
 * - Wherever the two differ, this schema is the stricter one. Whatever it
 *   accepts the database accepts, so a valid object never fails on write.
 */

/** Row of `organisation_settings` as the database returns it. */
export type OrganisationSettingsRow =
  Database["public"]["Tables"]["organisation_settings"]["Row"];

/**
 * A plain address: no display name, no angle brackets. The same pattern is in
 * the `email_address` domain in the migration; a test checks the two agree.
 */
export const EMAIL_PATTERN =
  /^[A-Za-z0-9_+'-]+(\.[A-Za-z0-9_+'-]+)*@([A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;

// C0 and C1 control characters (the database rejects at least the first set).
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/;

const emailSchema = z
  .string()
  .max(254)
  .regex(EMAIL_PATTERN, "Enter a plain email address, like name@example.com");

const nonBlank = (value: string) => value.trim() !== "";
const noControlCharacters = (value: string) => !CONTROL_CHARACTERS.test(value);

/** Feature flags. Every flag is a boolean; add new ones here with a default. */
export const featuresSchema = z.strictObject({
  /**
   * Whether clients may edit text fields at all. This is the organisation-wide
   * switch; the brief makes the edit itself opt-in per project (P5), and an
   * edit still goes to a pending state for a team member to approve.
   */
  clientTextEdits: z.boolean(),
});

/** Limits. Whole numbers. The database caps every limit at 1,000,000. */
export const limitsSchema = z.strictObject({
  /** Most sites the organisation can have. Nothing enforces it yet (P5). */
  maxSites: z.number().int().min(0).max(1_000_000),
  /**
   * Largest single upload, in MB. 50 is the per-file cap of the Supabase Free
   * plan, so a higher value could not work; raise the cap here only when the
   * storage plan changes. P4.4 enforces it (and the platform cap) on upload.
   */
  maxUploadMb: z.number().int().min(1).max(50),
  /**
   * AI use (P3.7; the rules are in `ai-limits.ts`). Requests by the whole
   * organisation in a UTC day. 0 turns the AI off.
   */
  aiRequestsPerDay: z.number().int().min(0).max(1_000_000),
  /**
   * Tokens by the whole organisation in a UTC month: the cost limit, because
   * the API is billed per token. The database caps every limit at 1,000,000.
   */
  aiTokensPerMonth: z.number().int().min(0).max(1_000_000),
  /** Requests for one site in a rolling hour. */
  aiSiteRequestsPerHour: z.number().int().min(0).max(1_000_000),
});

export const organisationSettingsSchema = z
  .strictObject({
    organisationId: z.uuid(),
    /** The name clients see. `organisations.name` is the internal label. */
    agencyName: z
      .string()
      .max(100)
      .refine(nonBlank, "Enter a name")
      .refine(noControlCharacters, "Remove the control characters"),
    /**
     * Where the logo is in the media library, as a storage path under this
     * organisation's own prefix (`org/<organisationId>/...`). Never a URL.
     * `null`: no logo.
     */
    logoPath: z.string().max(500).nullable(),
    /** Shown as the sender of email. `null`: use `agencyName`. */
    emailSenderName: z
      .string()
      .max(100)
      .refine(nonBlank, "Enter a name")
      .refine(
        (value) => !/["<>]/.test(value) && noControlCharacters(value),
        "Remove quotes, angle brackets and control characters",
      )
      .nullable(),
    /** `null`: email is not configured, and nothing may be sent (P6.5). */
    emailSenderAddress: emailSchema.nullable(),
    supportEmail: emailSchema.nullable(),
    features: featuresSchema,
    limits: limitsSchema,
  })
  .superRefine((settings, ctx) => {
    const path = settings.logoPath;
    if (path === null) return;
    const prefix = `org/${settings.organisationId}/`;
    const reason = !path.startsWith(prefix)
      ? `A logo path must start with ${prefix}`
      : path.length === prefix.length
        ? "A logo path must name a file"
        : /(^|\/)\.\.?(\/|$)/.test(path) ||
            /[\\]/.test(path) ||
            CONTROL_CHARACTERS.test(path)
          ? "A logo path must not contain . or .. segments, backslashes or control characters"
          : null;
    if (reason)
      ctx.addIssue({ code: "custom", path: ["logoPath"], message: reason });
  });

export type OrganisationFeatures = z.infer<typeof featuresSchema>;
export type OrganisationLimits = z.infer<typeof limitsSchema>;
export type OrganisationSettings = z.infer<typeof organisationSettingsSchema>;

/**
 * What the app uses where a setting is missing: for a whole missing row, and
 * for a key a row does not have yet. Also the column defaults in the
 * migration; `tests/integration/organisation-settings.test.ts` checks they
 * match.
 */
export const DEFAULT_FEATURES: OrganisationFeatures = {
  clientTextEdits: false,
};
export const DEFAULT_LIMITS: OrganisationLimits = {
  maxSites: 100,
  maxUploadMb: 50,
  aiRequestsPerDay: 100,
  aiTokensPerMonth: 500_000,
  aiSiteRequestsPerHour: 10,
};

export type OrganisationSettingsErrorCode =
  "not_found" | "query_failed" | "invalid";

/** Thrown when settings cannot be read. `invalid` carries the Zod error as `cause`. */
export class OrganisationSettingsError extends Error {
  constructor(
    readonly code: OrganisationSettingsErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "OrganisationSettingsError";
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Defaults first, then what the row has. Anything that is not an object is
 *  passed on as it is, so the schema rejects it instead of it being spread. */
function withDefaults(defaults: object, stored: unknown): unknown {
  return isPlainObject(stored) ? { ...defaults, ...stored } : stored;
}

/**
 * Turn what the database holds into validated settings. `row` is `null` when
 * the organisation has no settings row yet: the app then runs on its defaults,
 * with the organisation's own name as the agency name, so a missing row never
 * breaks it. Throws `OrganisationSettingsError("invalid")` if the stored data
 * does not pass the schema.
 */
export function resolveOrganisationSettings(
  organisation: { id: string; name: string },
  row: OrganisationSettingsRow | null,
): OrganisationSettings {
  const candidate = {
    organisationId: organisation.id,
    agencyName: row?.agency_name ?? organisation.name,
    logoPath: row?.logo_path ?? null,
    emailSenderName: row?.email_sender_name ?? null,
    emailSenderAddress: row?.email_sender_address ?? null,
    supportEmail: row?.support_email ?? null,
    features: withDefaults(DEFAULT_FEATURES, row?.features ?? {}),
    limits: withDefaults(DEFAULT_LIMITS, row?.limits ?? {}),
  };
  const result = organisationSettingsSchema.safeParse(candidate);
  if (!result.success) {
    throw new OrganisationSettingsError(
      "invalid",
      `The settings of organisation ${organisation.id} are not valid: ${result.error.issues
        .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
        .join("; ")}`,
      { cause: result.error },
    );
  }
  return result.data;
}
