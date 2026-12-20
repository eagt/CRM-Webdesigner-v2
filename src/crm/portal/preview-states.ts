/** The states `/dev/portal/<state>` can show (P6.1): fixed data for the screenshot tests. */
export const PORTAL_PREVIEW_STATES = [
  "list",
  "list-empty",
  "company",
  "company-team",
  "company-client",
  "company-old-version",
  "company-no-site",
  "company-refused",
  "review",
  "review-failed",
  "notes",
  "notes-failed",
  "state-none",
  "state-none-client",
  "state-requested",
  "state-requested-failed",
  "state-approved",
  "state-changes",
] as const;
export type PortalPreviewState = (typeof PORTAL_PREVIEW_STATES)[number];
