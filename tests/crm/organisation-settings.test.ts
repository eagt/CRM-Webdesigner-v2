import { describe, expect, it } from "vitest";
import {
  DEFAULT_FEATURES,
  DEFAULT_LIMITS,
  OrganisationSettingsError,
  featuresSchema,
  limitsSchema,
  organisationSettingsSchema,
  resolveOrganisationSettings,
  type OrganisationSettings,
  type OrganisationSettingsRow,
} from "@/crm/organisation-settings";
import {
  AGENCY_ID,
  agencyNameCases,
  emailCases,
  featuresCases,
  limitsCases,
  logoPathCases,
  senderNameCases,
} from "../helpers/organisation-settings-cases";

const organisation = { id: AGENCY_ID, name: "Internal Label" };

const row = (
  changes: Partial<OrganisationSettingsRow> = {},
): OrganisationSettingsRow => ({
  organisation_id: AGENCY_ID,
  agency_name: "Northside Studio",
  logo_path: null,
  email_sender_name: null,
  email_sender_address: null,
  support_email: null,
  features: { clientTextEdits: false },
  limits: { ...DEFAULT_LIMITS },
  ...changes,
});

const valid: OrganisationSettings = {
  organisationId: AGENCY_ID,
  agencyName: "Northside Studio",
  logoPath: `org/${AGENCY_ID}/logo.svg`,
  emailSenderName: "Northside",
  emailSenderAddress: "hello@northside.example",
  supportEmail: "support@northside.example",
  features: { clientTextEdits: true },
  limits: {
    maxSites: 10,
    maxUploadMb: 20,
    aiRequestsPerDay: 20,
    aiTokensPerMonth: 100_000,
    aiSiteRequestsPerHour: 3,
  },
};

const accepts = (changes: Partial<OrganisationSettings>) =>
  organisationSettingsSchema.safeParse({ ...valid, ...changes }).success;

describe("defaults", () => {
  it("are valid for their own schemas", () => {
    expect(featuresSchema.parse(DEFAULT_FEATURES)).toEqual(DEFAULT_FEATURES);
    expect(limitsSchema.parse(DEFAULT_LIMITS)).toEqual(DEFAULT_LIMITS);
  });

  it("are safe: client text edits are off", () => {
    expect(DEFAULT_FEATURES.clientTextEdits).toBe(false);
  });
});

describe("organisationSettingsSchema", () => {
  it("accepts a complete, valid object", () => {
    expect(organisationSettingsSchema.parse(valid)).toEqual(valid);
  });

  it("accepts every optional field as null", () => {
    expect(
      accepts({
        logoPath: null,
        emailSenderName: null,
        emailSenderAddress: null,
        supportEmail: null,
      }),
    ).toBe(true);
  });

  it("rejects an unknown key", () => {
    expect(
      organisationSettingsSchema.safeParse({ ...valid, theme: "dark" }).success,
    ).toBe(false);
  });

  it.each([
    "organisationId",
    "agencyName",
    "logoPath",
    "emailSenderName",
    "emailSenderAddress",
    "supportEmail",
    "features",
    "limits",
  ] as const)("rejects a missing %s (no defaults inside the schema)", (key) => {
    const copy: Record<string, unknown> = { ...valid };
    delete copy[key];
    expect(organisationSettingsSchema.safeParse(copy).success).toBe(false);
  });

  it("rejects an organisation id that is not a uuid", () => {
    expect(accepts({ organisationId: "agency" })).toBe(false);
  });

  it.each(agencyNameCases)("agencyName: $name", ({ value, ok }) => {
    expect(accepts({ agencyName: value })).toBe(ok);
  });

  it.each(senderNameCases)("emailSenderName: $name", ({ value, ok }) => {
    expect(accepts({ emailSenderName: value })).toBe(ok);
  });

  it.each(emailCases)("emailSenderAddress: $name", ({ value, ok }) => {
    expect(accepts({ emailSenderAddress: value })).toBe(ok);
  });

  it.each(emailCases)("supportEmail: $name", ({ value, ok }) => {
    expect(accepts({ supportEmail: value })).toBe(ok);
  });

  it.each(logoPathCases)("logoPath: $name", ({ value, ok }) => {
    expect(accepts({ logoPath: value })).toBe(ok);
  });

  it("a logo path is checked against this object's own organisation", () => {
    const other = "00000000-0000-4000-8000-0000000000bb";
    expect(
      accepts({ organisationId: other, logoPath: `org/${AGENCY_ID}/logo.svg` }),
    ).toBe(false);
    expect(
      accepts({ organisationId: other, logoPath: `org/${other}/logo.svg` }),
    ).toBe(true);
  });

  it("rejects a feature flag that is not a boolean, and an unknown flag", () => {
    expect(accepts({ features: { clientTextEdits: "yes" } as never })).toBe(
      false,
    );
    expect(
      accepts({ features: { clientTextEdits: true, nope: true } as never }),
    ).toBe(false);
  });

  it("rejects a limit out of range", () => {
    const limits = (changes: Partial<typeof DEFAULT_LIMITS>) => ({
      limits: { ...DEFAULT_LIMITS, ...changes },
    });
    expect(accepts(limits({ maxSites: -1 }))).toBe(false);
    expect(accepts(limits({ maxSites: 1, maxUploadMb: 51 }))).toBe(false);
    expect(accepts(limits({ maxSites: 1.5 }))).toBe(false);
    // The AI limits (P3.7): whole numbers from 0 (AI off) to the database cap.
    expect(accepts(limits({ aiRequestsPerDay: 0 }))).toBe(true);
    expect(accepts(limits({ aiTokensPerMonth: 1_000_000 }))).toBe(true);
    expect(accepts(limits({ aiRequestsPerDay: -1 }))).toBe(false);
    expect(accepts(limits({ aiTokensPerMonth: 1_000_001 }))).toBe(false);
    expect(accepts(limits({ aiSiteRequestsPerHour: 2.5 }))).toBe(false);
  });
});

describe("the stored JSON lists agree with the schema", () => {
  it.each(featuresCases)(
    "features, merged with the defaults: $name",
    ({ value, ok }) => {
      const merged =
        typeof value === "object" && value !== null && !Array.isArray(value)
          ? { ...DEFAULT_FEATURES, ...value }
          : value;
      expect(featuresSchema.safeParse(merged).success).toBe(ok);
    },
  );

  it.each(limitsCases)(
    "limits, merged with the defaults: $name",
    ({ value, ok }) => {
      const merged =
        typeof value === "object" && value !== null && !Array.isArray(value)
          ? { ...DEFAULT_LIMITS, ...value }
          : value;
      expect(limitsSchema.safeParse(merged).success).toBe(ok);
    },
  );
});

describe("resolveOrganisationSettings", () => {
  it("with no row, runs on the defaults and the organisation's own name", () => {
    expect(resolveOrganisationSettings(organisation, null)).toEqual({
      organisationId: AGENCY_ID,
      agencyName: "Internal Label",
      logoPath: null,
      emailSenderName: null,
      emailSenderAddress: null,
      supportEmail: null,
      features: DEFAULT_FEATURES,
      limits: DEFAULT_LIMITS,
    });
  });

  it("with no row and a name the schema rejects, says so instead of guessing", () => {
    expect(() =>
      resolveOrganisationSettings({ id: AGENCY_ID, name: "  " }, null),
    ).toThrow(OrganisationSettingsError);
  });

  it("maps a complete row to the camelCase object", () => {
    expect(
      resolveOrganisationSettings(
        organisation,
        row({
          logo_path: valid.logoPath,
          email_sender_name: valid.emailSenderName,
          email_sender_address: valid.emailSenderAddress,
          support_email: valid.supportEmail,
          features: valid.features,
          limits: valid.limits,
        }),
      ),
    ).toEqual(valid);
  });

  it("uses the row's agency name, not the organisation's", () => {
    expect(resolveOrganisationSettings(organisation, row()).agencyName).toBe(
      "Northside Studio",
    );
  });

  it("fills a missing feature key and a missing limit key from the defaults", () => {
    const settings = resolveOrganisationSettings(
      organisation,
      row({ features: {}, limits: { maxSites: 3 } }),
    );
    expect(settings.features).toEqual(DEFAULT_FEATURES);
    expect(settings.limits).toEqual({ ...DEFAULT_LIMITS, maxSites: 3 });
  });

  it("keeps what the row has over the default", () => {
    const settings = resolveOrganisationSettings(
      organisation,
      row({ features: { clientTextEdits: true } }),
    );
    expect(settings.features.clientTextEdits).toBe(true);
  });

  it.each([
    ["an unknown flag", { features: { clientTextEdits: true, nope: true } }],
    ["a non-boolean flag", { features: { clientTextEdits: "yes" } }],
    [
      "a string instead of an object (not spread into characters)",
      { features: "abc" },
    ],
    ["an array instead of an object", { limits: [1, 2] }],
    ["a negative limit", { limits: { maxSites: -1 } }],
    [
      "a logo path of another organisation",
      { logo_path: "org/00000000-0000-4000-8000-0000000000aa/x.svg" },
    ],
    ["a bad support email", { support_email: "not an email" }],
  ] as [string, Partial<OrganisationSettingsRow>][])(
    "throws an `invalid` error for %s",
    (_name, changes) => {
      try {
        resolveOrganisationSettings(organisation, row(changes));
        expect.unreachable("should have thrown");
      } catch (error) {
        expect(error).toBeInstanceOf(OrganisationSettingsError);
        expect((error as OrganisationSettingsError).code).toBe("invalid");
        expect((error as OrganisationSettingsError).message).toContain(
          AGENCY_ID,
        );
      }
    },
  );
});
