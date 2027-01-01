import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readAnswersFor, saveAnswersFor } from "@/crm/edit-answers";
import type { GenerationActor } from "@/crm/generation/actor";
import { answersToDraft, draftToAnswers } from "@/crm/questionnaire/draft";
import { createSiteFromAnswers } from "@/crm/questionnaire-repository";
import {
  createSite,
  getSite,
  getVersion,
  listVersions,
} from "@/crm/site-repository";
import { bakery, edited, minimal } from "../ai/helpers";
import { AGENCY_ID, SiteFixtures } from "../helpers/site-fixtures";
import { serviceDb } from "../helpers/supabase";
import { validSpec } from "../spec/helpers";

// P4.11: reading and saving the answers of a stored site through the actions'
// plain functions, against the real local database. No AI is involved.

const fixtures = new SiteFixtures();
const db = serviceDb();
let company: string;
let author: string;
let otherOrg: string;

beforeAll(async () => {
  company = await fixtures.company();
  author = await fixtures.author();
  // Reading and saving need a role (X.3a): the actor is an administrator.
  await fixtures.member(AGENCY_ID, author, "admin");
  otherOrg = await fixtures.organisation();
});
afterAll(() => fixtures.cleanup());

const actor = (organisationId = AGENCY_ID): GenerationActor => ({
  db,
  organisationId,
  companyId: company,
  authorId: author,
});

const newSite = () =>
  createSiteFromAnswers(db, {
    organisationId: AGENCY_ID,
    companyId: company,
    authorId: author,
    answers: bakery(),
  });

const renamedAnswers = () =>
  edited(bakery(), (a) => {
    a.business.name = "Fennel & Flour, Reborn";
  });

describe("readAnswersFor / saveAnswersFor", () => {
  it("reads the stored answers and their version", async () => {
    const site = await newSite();
    expect(await readAnswersFor(actor(), { siteId: site.id })).toEqual({
      ok: true,
      version: 1,
      answers: bakery(),
    });
  });

  it("saves with baseVersion as the next version; only the source changes", async () => {
    const site = await newSite();
    const outcome = await saveAnswersFor(actor(), {
      siteId: site.id,
      baseVersion: 1,
      answers: renamedAnswers(),
    });
    expect(outcome).toMatchObject({ ok: true, site: { version: 2 } });
    const after = await getSite(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(after.current.version).toBe(2);
    expect(after.current.spec.pages).toEqual(site.current.spec.pages);
    expect(after.current.spec.source).toEqual({
      origin: "questionnaire",
      questionnaireAnswers: renamedAnswers(),
      // The record of what the previous answers wrote (P3.27), taken when
      // the answers are saved over a site that has none.
      written: expect.objectContaining({ contact: expect.any(Object) }),
    });
  });

  it("answers with an old logo link: the form's save drops it, the earlier version keeps it (P3.22)", async () => {
    const link = bakery().brand.logoUrl;
    expect(link).toBeTruthy();
    const site = await newSite();
    const stored = await readAnswersFor(actor(), { siteId: site.id });
    if (!stored.ok || !stored.answers) throw new Error("no stored answers");
    expect(stored.answers.brand.logoUrl).toBe(link);

    const form = draftToAnswers(answersToDraft(stored.answers));
    if (!form.ok) throw new Error(`refused: ${form.failing.join(", ")}`);
    const outcome = await saveAnswersFor(actor(), {
      siteId: site.id,
      baseVersion: 1,
      answers: form.answers,
    });
    expect(outcome).toMatchObject({ ok: true, site: { version: 2 } });

    const where = { organisationId: AGENCY_ID, siteId: site.id };
    const linkIn = async (version: number) => {
      const { spec } = await getVersion(db, { ...where, version });
      return JSON.stringify(spec.source).includes(link ?? "");
    };
    expect(await linkIn(1)).toBe(true);
    expect(await linkIn(2)).toBe(false);
  });

  it("answers saved with no email or phone: read as they are, saved again only with one (P3.23)", async () => {
    const site = await createSiteFromAnswers(db, {
      organisationId: AGENCY_ID,
      companyId: company,
      authorId: author,
      answers: minimal(),
    });
    const where = { organisationId: AGENCY_ID, siteId: site.id };
    expect(await readAnswersFor(actor(), { siteId: site.id })).toEqual({
      ok: true,
      version: 1,
      answers: minimal(),
    });

    const save = (answers: unknown) =>
      saveAnswersFor(actor(), { siteId: site.id, baseVersion: 1, answers });
    const located = edited(minimal(), (a) => {
      a.business.location = "Bristol";
    });
    for (const refused of [minimal(), located]) {
      expect(await save(refused)).toEqual({ ok: false, reason: "invalid" });
    }
    expect(await listVersions(db, where)).toHaveLength(1);

    const withPhone = edited(located, (a) => {
      a.business.phone = "+44 117 496 0123";
    });
    expect(await save(withPhone)).toMatchObject({
      ok: true,
      site: { version: 2 },
    });
    expect(await readAnswersFor(actor(), { siteId: site.id })).toEqual({
      ok: true,
      version: 2,
      answers: withPhone,
    });
  });

  it("refuses a stale save as a conflict and writes nothing", async () => {
    const site = await newSite();
    await saveAnswersFor(actor(), {
      siteId: site.id,
      baseVersion: 1,
      answers: renamedAnswers(),
    });
    const stale = await saveAnswersFor(actor(), {
      siteId: site.id,
      baseVersion: 1,
      answers: edited(bakery(), (a) => {
        a.business.name = "Stale";
      }),
    });
    expect(stale).toEqual({ ok: false, reason: "conflict", currentVersion: 2 });
    const versions = await listVersions(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(versions.map((v) => v.version)).toEqual([2, 1]);
  });

  it("refuses answers that fail the schema, writing nothing", async () => {
    const site = await newSite();
    const outcome = await saveAnswersFor(actor(), {
      siteId: site.id,
      baseVersion: 1,
      answers: { business: {} },
    });
    expect(outcome).toEqual({ ok: false, reason: "invalid" });
    const versions = await listVersions(db, {
      organisationId: AGENCY_ID,
      siteId: site.id,
    });
    expect(versions).toHaveLength(1);
  });

  it("says there are no answers for a site from a URL, or with legacy answers", async () => {
    const legacy = await createSite(db, {
      organisationId: AGENCY_ID,
      companyId: company,
      spec: validSpec(),
      authorId: author,
    });
    expect(await readAnswersFor(actor(), { siteId: legacy.id })).toEqual({
      ok: true,
      version: 1,
      answers: null,
    });
    const site = await createSite(db, {
      organisationId: AGENCY_ID,
      companyId: company,
      spec: {
        ...validSpec(),
        source: { origin: "url", sourceUrl: "https://example.com/" },
      },
      authorId: author,
    });
    expect(await readAnswersFor(actor(), { siteId: site.id })).toEqual({
      ok: true,
      version: 1,
      answers: null,
    });
    expect(
      await saveAnswersFor(actor(), {
        siteId: site.id,
        baseVersion: 1,
        answers: bakery(),
      }),
    ).toEqual({ ok: false, reason: "no-answers" });
    expect(
      await listVersions(db, { organisationId: AGENCY_ID, siteId: site.id }),
    ).toHaveLength(1);
  });

  it("cannot read or write another organisation's site", async () => {
    const site = await newSite();
    const other = actor(otherOrg);
    expect(await readAnswersFor(other, { siteId: site.id })).toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(
      await saveAnswersFor(other, {
        siteId: site.id,
        baseVersion: 1,
        answers: renamedAnswers(),
      }),
    ).toEqual({ ok: false, reason: "not-found" });
    expect(
      await listVersions(db, { organisationId: AGENCY_ID, siteId: site.id }),
    ).toHaveLength(1);
  });

  it("refuses a malformed request", async () => {
    expect(await readAnswersFor(actor(), { siteId: "nope" })).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(await saveAnswersFor(actor(), null)).toEqual({
      ok: false,
      reason: "invalid",
    });
  });
});
