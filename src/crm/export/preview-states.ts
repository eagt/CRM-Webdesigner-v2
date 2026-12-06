/** The states `/dev/export/<state>` can show (P9.8b): fixed data for the screenshot and e2e tests. */
export const EXPORT_PREVIEW_STATES = [
  "admin",
  "admin-request",
  "admin-open",
  "admin-large",
  "admin-forms",
  "client-closed",
  "client-waiting",
  "client-open",
  "team",
] as const;
export type ExportPreviewState = (typeof EXPORT_PREVIEW_STATES)[number];
