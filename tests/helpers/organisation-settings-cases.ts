/**
 * Values used by both the unit tests (the Zod schema) and the integration tests
 * (the database checks), so the two are checked against the same list.
 * `ok: false` means the schema must reject it. The database must reject
 * everything the schema rejects only where `db: "reject"`; where `db: "accept"`
 * the schema is deliberately stricter (see src/crm/organisation-settings.ts).
 */

export const AGENCY_ID = "00000000-0000-4000-8000-000000000001";
export const OTHER_ORG_ID = "00000000-0000-4000-8000-0000000000aa";

export interface Case<T> {
  name: string;
  value: T;
  ok: boolean;
  /** What the database does. Omitted: same as `ok`. */
  db?: "accept" | "reject";
}

export const emailCases: Case<string>[] = [
  { name: "simple", value: "hello@agency.example", ok: true },
  {
    name: "dots and plus in the local part",
    value: "a.b+c@mail.agency.example",
    ok: true,
  },
  {
    name: "apostrophe and hyphen",
    value: "o'neil-smith@agency.example",
    ok: true,
  },
  {
    name: "hyphen inside a domain label",
    value: "x@my-agency.example",
    ok: true,
  },
  { name: "no @", value: "agency.example", ok: false },
  { name: "no domain dot", value: "x@localhost", ok: false },
  { name: "display name", value: "Agency <x@agency.example>", ok: false },
  { name: "angle brackets", value: "<x@agency.example>", ok: false },
  { name: "space", value: "x y@agency.example", ok: false },
  { name: "comma list", value: "x@agency.example,y@agency.example", ok: false },
  { name: "leading dot", value: ".x@agency.example", ok: false },
  { name: "double dot", value: "x..y@agency.example", ok: false },
  {
    name: "domain label ending in a hyphen",
    value: "x@agency-.example",
    ok: false,
  },
  { name: "numeric ending", value: "x@agency.123", ok: false },
  { name: "trailing newline", value: "x@agency.example\n", ok: false },
  {
    name: "header injection",
    value: "x@agency.example\r\nBcc: y@z.example",
    ok: false,
  },
  { name: "empty", value: "", ok: false },
  {
    name: "255 characters",
    value: `${"a".repeat(240)}@agency.example`,
    ok: false,
  },
];

export const agencyNameCases: Case<string>[] = [
  { name: "plain", value: "Northside Web Studio", ok: true },
  { name: "quotes and an ampersand", value: `Smith & "Co"`, ok: true },
  { name: "100 characters", value: "a".repeat(100), ok: true },
  { name: "101 characters", value: "a".repeat(101), ok: false },
  { name: "empty", value: "", ok: false },
  { name: "spaces only", value: "   ", ok: false },
  { name: "newline", value: "Agency\nBcc: x", ok: false },
  { name: "tab", value: "Agency\tX", ok: false },
  // The schema trims with JS rules, which also cover a non-breaking space;
  // the database's btrim only strips ordinary spaces.
  { name: "non-breaking space only", value: " ", ok: false, db: "accept" },
];

export const senderNameCases: Case<string>[] = [
  { name: "plain", value: "Northside Studio", ok: true },
  { name: "accented letters", value: "Zoë Müller", ok: true },
  { name: "double quote", value: 'North"side', ok: false },
  { name: "angle brackets", value: "North <x@y.example>", ok: false },
  { name: "carriage return", value: "North\rside", ok: false },
  { name: "empty", value: "", ok: false },
  { name: "spaces only", value: "  ", ok: false },
  { name: "101 characters", value: "a".repeat(101), ok: false },
];

/** Logo paths for organisation AGENCY_ID. */
export const logoPathCases: Case<string>[] = [
  {
    name: "a file under the prefix",
    value: `org/${AGENCY_ID}/logo.svg`,
    ok: true,
  },
  {
    name: "a nested path",
    value: `org/${AGENCY_ID}/brand/2026/logo.png`,
    ok: true,
  },
  {
    name: "another organisation's prefix",
    value: `org/${OTHER_ORG_ID}/logo.svg`,
    ok: false,
  },
  { name: "no prefix", value: "logo.svg", ok: false },
  { name: "a URL", value: "https://example.com/logo.svg", ok: false },
  { name: "a leading slash", value: `/org/${AGENCY_ID}/logo.svg`, ok: false },
  { name: "the prefix only", value: `org/${AGENCY_ID}/`, ok: false },
  {
    name: "the prefix without its slash",
    value: `org/${AGENCY_ID}`,
    ok: false,
  },
  {
    name: "a .. segment",
    value: `org/${AGENCY_ID}/../${OTHER_ORG_ID}/logo.svg`,
    ok: false,
  },
  { name: "a . segment", value: `org/${AGENCY_ID}/./logo.svg`, ok: false },
  { name: "a trailing ..", value: `org/${AGENCY_ID}/brand/..`, ok: false },
  { name: "a backslash", value: `org/${AGENCY_ID}/a\\b.svg`, ok: false },
  { name: "a newline", value: `org/${AGENCY_ID}/a\nb.svg`, ok: false },
  {
    name: "501 characters",
    value: `org/${AGENCY_ID}/${"a".repeat(501 - 41)}`,
    ok: false,
  },
  {
    name: "500 characters",
    value: `org/${AGENCY_ID}/${"a".repeat(500 - 41)}`,
    ok: true,
  },
  // A file named with dots inside the name is fine.
  {
    name: "dots inside a name",
    value: `org/${AGENCY_ID}/logo..v2.svg`,
    ok: true,
  },
];

/** `features` as stored. `{}` is valid: a missing key takes its default. */
export const featuresCases: Case<unknown>[] = [
  { name: "the default", value: { clientTextEdits: false }, ok: true },
  { name: "the flag on", value: { clientTextEdits: true }, ok: true },
  { name: "empty (missing key)", value: {}, ok: true, db: "accept" },
  // The database checks types, not names: only the schema knows the keys.
  {
    name: "an unknown flag",
    value: { clientTextEdits: true, nope: true },
    ok: false,
    db: "accept",
  },
  {
    name: "a string flag",
    value: { clientTextEdits: "yes" },
    ok: false,
    db: "reject",
  },
  {
    name: "a number flag",
    value: { clientTextEdits: 1 },
    ok: false,
    db: "reject",
  },
  {
    name: "a null flag",
    value: { clientTextEdits: null },
    ok: false,
    db: "reject",
  },
  {
    name: "a nested object",
    value: { clientTextEdits: { on: true } },
    ok: false,
    db: "reject",
  },
  { name: "an array", value: [true], ok: false, db: "reject" },
  { name: "a JSON null", value: null, ok: false, db: "reject" },
  { name: "a string", value: "on", ok: false, db: "reject" },
  { name: "a number", value: 1, ok: false, db: "reject" },
  {
    name: "over 2 KiB",
    value: Object.fromEntries(
      Array.from({ length: 200 }, (_, i) => [`flag${i}`, true]),
    ),
    ok: false,
    db: "reject",
  },
];

/** `limits` as stored. */
export const limitsCases: Case<unknown>[] = [
  { name: "the default", value: { maxSites: 100, maxUploadMb: 50 }, ok: true },
  { name: "empty (missing keys)", value: {}, ok: true, db: "accept" },
  { name: "one key only", value: { maxSites: 3 }, ok: true, db: "accept" },
  { name: "zero sites", value: { maxSites: 0 }, ok: true },
  {
    name: "a negative number",
    value: { maxSites: -1 },
    ok: false,
    db: "reject",
  },
  { name: "a fraction", value: { maxSites: 1.5 }, ok: false, db: "reject" },
  { name: "a string", value: { maxSites: "10" }, ok: false, db: "reject" },
  { name: "a null", value: { maxSites: null }, ok: false, db: "reject" },
  { name: "a boolean", value: { maxSites: true }, ok: false, db: "reject" },
  {
    name: "a nested object",
    value: { maxSites: { n: 1 } },
    ok: false,
    db: "reject",
  },
  {
    name: "1,000,001 sites",
    value: { maxSites: 1_000_001 },
    ok: false,
    db: "reject",
  },
  // The AI limits (P3.7): 0 turns the AI off, and every limit is capped at 1,000,000.
  {
    name: "AI requests per day of 0 (AI off)",
    value: { aiRequestsPerDay: 0 },
    ok: true,
  },
  {
    name: "AI tokens per month at the cap",
    value: { aiTokensPerMonth: 1_000_000 },
    ok: true,
  },
  {
    name: "a negative AI limit",
    value: { aiSiteRequestsPerHour: -1 },
    ok: false,
    db: "reject",
  },
  {
    name: "a fractional AI limit",
    value: { aiRequestsPerDay: 2.5 },
    ok: false,
    db: "reject",
  },
  {
    name: "AI tokens per month above the cap",
    value: { aiTokensPerMonth: 1_000_001 },
    ok: false,
    db: "reject",
  },
  // Stricter in the schema only: 50 MB is the platform cap, and 0 is no upload.
  {
    name: "an upload limit above the platform cap",
    value: { maxUploadMb: 51 },
    ok: false,
    db: "accept",
  },
  {
    name: "an upload limit of 0",
    value: { maxUploadMb: 0 },
    ok: false,
    db: "accept",
  },
  {
    name: "an unknown limit",
    value: { maxEverything: 1 },
    ok: false,
    db: "accept",
  },
  { name: "an array", value: [1], ok: false, db: "reject" },
  { name: "a JSON null", value: null, ok: false, db: "reject" },
  { name: "a number", value: 5, ok: false, db: "reject" },
];
