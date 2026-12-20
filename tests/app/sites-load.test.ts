import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadMediaLimits,
  loadStoredAnswers,
  loadStoredSite,
} from "@/app/(app)/(signed-in)/sites/load";
import { siteSpecSchema } from "@/spec";
import studio from "../fixtures/spec/valid-studio.json";

// P5.1: the signed-in site screens read only the signed-in person's own
// organisation. With nobody signed in they read nothing and are a 404.

const mocks = vi.hoisted(() => ({
  resolveGenerationActor: vi.fn(),
  getSite: vi.fn(),
  getQuestionnaireAnswers: vi.fn(),
  getOrganisationSettings: vi.fn(),
  orgStorageUsage: vi.fn(),
  resolveViewer: vi.fn(),
  mayViewCompany: vi.fn(),
}));

vi.mock("@/crm/generation/actor", () => ({
  resolveGenerationActor: mocks.resolveGenerationActor,
}));
vi.mock("@/crm/portal/viewer", () => ({ resolveViewer: mocks.resolveViewer }));
vi.mock("@/crm/portal/companies", () => ({
  mayViewCompany: mocks.mayViewCompany,
}));
vi.mock("@/crm/site-repository", () => ({ getSite: mocks.getSite }));
vi.mock("@/crm/questionnaire-repository", () => ({
  getQuestionnaireAnswers: mocks.getQuestionnaireAnswers,
}));
vi.mock("@/crm/organisation-settings-repository", () => ({
  getOrganisationSettings: mocks.getOrganisationSettings,
}));
vi.mock("@/crm/media/uploads", () => ({
  orgStorageUsage: mocks.orgStorageUsage,
}));

const NOT_FOUND = /NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/;
const SITE = "11111111-1111-4111-8111-111111111111";
const ORG = "22222222-2222-4222-8222-222222222222";
const spec = siteSpecSchema.parse(studio);
const query = {
  select: () => query,
  eq: () => query,
  is: () => query,
  maybeSingle: async () => ({ data: { id: SITE } }),
};
const db = { name: "db", from: () => query };

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.resolveGenerationActor.mockResolvedValue({
    db,
    organisationId: ORG,
    companyId: "p",
    authorId: "u",
  });
  mocks.resolveViewer.mockResolvedValue({ organisationId: ORG });
  mocks.mayViewCompany.mockResolvedValue(true);
  mocks.getSite.mockResolvedValue({
    companyId: "p",
    current: { spec, version: 4 },
  });
  mocks.getQuestionnaireAnswers.mockResolvedValue({
    answers: null,
    version: 4,
  });
  mocks.getOrganisationSettings.mockResolvedValue({ limits: {} });
  mocks.orgStorageUsage.mockResolvedValue(10);
});

describe("the signed-in site screens' loaders", () => {
  it("read the spec and version of a site of the person's own organisation", async () => {
    expect(await loadStoredSite(SITE)).toEqual({
      spec,
      version: 4,
      companyId: "p",
    });
    expect(mocks.getSite).toHaveBeenCalledExactlyOnceWith(db, {
      organisationId: ORG,
      siteId: SITE,
    });
  });

  it("read the answers of a site of the person's own organisation", async () => {
    expect(await loadStoredAnswers(SITE)).toEqual({
      answers: null,
      version: 4,
    });
    expect(mocks.getQuestionnaireAnswers).toHaveBeenCalledExactlyOnceWith(db, {
      organisationId: ORG,
      siteId: SITE,
    });
  });

  it("read the media limits for the person's own organisation", async () => {
    expect(await loadMediaLimits()).toMatchObject({ usedBytes: 10 });
    expect(mocks.getOrganisationSettings).toHaveBeenCalledWith(db, ORG);
    expect(mocks.orgStorageUsage).toHaveBeenCalledWith(db, ORG);
  });

  it("are a 404 and read nothing when nobody is signed in", async () => {
    mocks.resolveGenerationActor.mockResolvedValue(null);
    await expect(loadStoredSite(SITE)).rejects.toThrow(NOT_FOUND);
    await expect(loadStoredAnswers(SITE)).rejects.toThrow(NOT_FOUND);
    await expect(loadMediaLimits()).rejects.toThrow(NOT_FOUND);
    expect(mocks.getSite).not.toHaveBeenCalled();
    expect(mocks.getQuestionnaireAnswers).not.toHaveBeenCalled();
    expect(mocks.getOrganisationSettings).not.toHaveBeenCalled();
  });

  it("are a 404 for an id that is not a UUID, without asking the database", async () => {
    for (const id of ["off", "not-a-uuid", "../x", SITE + "0"]) {
      await expect(loadStoredSite(id), id).rejects.toThrow(NOT_FOUND);
      await expect(loadStoredAnswers(id), id).rejects.toThrow(NOT_FOUND);
    }
    expect(mocks.getSite).not.toHaveBeenCalled();
  });

  it("are a 404 for a site of another organisation or one that is not there", async () => {
    mocks.getSite.mockRejectedValue(new Error("not_found"));
    mocks.getQuestionnaireAnswers.mockRejectedValue(new Error("not_found"));
    await expect(loadStoredSite(SITE)).rejects.toThrow(NOT_FOUND);
    await expect(loadStoredAnswers(SITE)).rejects.toThrow(NOT_FOUND);
  });
});
