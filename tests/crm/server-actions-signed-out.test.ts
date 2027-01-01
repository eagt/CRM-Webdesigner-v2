import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// X.3h: every server action is found by its id, not its address, so each one
// must refuse a visitor who is not signed in, before it reads or writes
// anything. This file calls EVERY exported server action with nobody signed
// in, and fails if a new one is added without being listed here, so a new
// action cannot ship without this check.

const touched = vi.hoisted(() => ({ db: vi.fn(), fetch: vi.fn() }));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock("@/crm/auth/session", () => ({
  getSignedInUser: vi.fn(async () => null),
  createSessionClient: vi.fn(async () => null),
}));
// Any use of the server's own database client by a signed-out call is a
// failure: the client is a proxy that records every property read.
vi.mock("@/crm/auth/service-client", () => ({
  createServiceClient: () =>
    new Proxy(
      {},
      {
        get(_target, name) {
          touched.db(String(name));
          throw new Error(`database used: ${String(name)}`);
        },
      },
    ),
}));
vi.mock("@/crm/ai-provider-settings-repository", () => ({
  resolveAiClient: vi.fn(async () => {
    touched.db("resolveAiClient");
    return null;
  }),
}));

import { changeRoleAction } from "@/crm/admin/actions";
import {
  clearProviderAction,
  saveProviderAction,
  savePersonAccessAction,
  sendTestEmailAction,
  sendTestErrorAction,
} from "@/crm/admin/actions";
import {
  inviteAction,
  setPasswordAction,
  signOutAction,
} from "@/crm/auth/actions";
import { submitClientAnswersAction } from "@/crm/client-questionnaire-action";
import {
  addDomainAction,
  checkDomainAction,
  listDomainsAction,
  removeDomainAction,
} from "@/crm/domains/action";
import {
  readAnswersAction,
  saveAnswersAction,
} from "@/crm/edit-answers-action";
import {
  closeExportAccessAction,
  declineExportAction,
  fulfilExportAction,
  openExportAccessAction,
  requestExportAction,
} from "@/crm/export/actions";
import {
  generateCompanySiteAction,
  generateSiteAction,
} from "@/crm/generation/actions";
import { latestVersionAction } from "@/crm/latest-version-action";
import {
  prepareClientLogoAction,
  prepareClientPhotoAction,
  prepareMediaUploadAction,
  verifyClientLogoAction,
  verifyClientPhotoAction,
  verifyMediaUploadsAction,
} from "@/crm/media/actions";
import { companyAction } from "@/crm/portal/company-actions";
import { publishReviewAction } from "@/crm/publish-review-action";
import { publishSiteAction, unpublishSiteAction } from "@/crm/publish-action";
import {
  addCommentAction,
  addNoteAction,
  decideReviewAction,
  replyToCommentAction,
  requestReviewAction,
  setCommentResolvedAction,
} from "@/crm/review/actions";
import { saveVersionAction } from "@/crm/save-version-action";
import {
  decideTextEditAction,
  setClientTextEditsAction,
  submitTextEditAction,
} from "@/crm/text-edits/actions";
import {
  importCompanySiteAction,
  importSiteAction,
  importSiteAgainAction,
  readCompanySiteAction,
  readSiteAction,
  readSiteAgainAction,
} from "@/crm/site-import/actions";
import {
  compareVersionAction,
  listHistoryAction,
  restoreVersionAction,
} from "@/crm/version-history-actions";

const COMPANY = "7d6d1a52-3a3e-4bb5-9d3e-3a8d1f6f0c11";
const SITE = "5f0b3c9e-8f0a-4c1e-9a55-0e1f9d2b7a22";
const form = () => new FormData();
const state = { status: "idle", message: "", issues: [] } as never;

/**
 * Every action, called the way a browser could call it with junk or with
 * plausible-looking values, and what "refused" looks like for it. `kind` is
 * the guard the action relies on, for the matrix in docs/security-matrix.md.
 */
const ACTIONS: Record<
  string,
  { run: () => Promise<unknown>; refused: (out: unknown) => boolean }
> = {
  changeRoleAction: {
    run: () => changeRoleAction(state, form()),
    refused: (o) => (o as { status: string }).status === "error",
  },
  savePersonAccessAction: {
    run: () => savePersonAccessAction(state, form()),
    refused: (o) => (o as { status: string }).status === "error",
  },
  saveProviderAction: {
    run: () => saveProviderAction(state, form()),
    refused: (o) => (o as { status: string }).status === "error",
  },
  clearProviderAction: {
    run: () => clearProviderAction(),
    refused: (o) => (o as { status: string }).status === "error",
  },
  sendTestEmailAction: {
    run: () => sendTestEmailAction(state, form()),
    refused: (o) => (o as { status: string }).status === "error",
  },
  sendTestErrorAction: {
    run: () => sendTestErrorAction(state, form()),
    refused: (o) => (o as { status: string }).status === "error",
  },
  // `signInAction` is the one action meant for a visitor (rate-limited and
  // checked by Turnstile in its own tests, tests/crm/auth/actions.test.ts).
  signOutAction: {
    run: () => signOutAction().catch((e: Error) => e.message),
    refused: (o) => o === "redirect:/sign-in",
  },
  setPasswordAction: {
    run: () => {
      const data = form();
      data.set("password", "a-long-enough-password");
      data.set("confirm", "a-long-enough-password");
      return setPasswordAction({ error: null } as never, data);
    },
    refused: (o) => Boolean((o as { error?: string }).error),
  },
  inviteAction: {
    run: () => {
      const data = form();
      data.set("email", "someone@example.test");
      data.set("role", "admin");
      return inviteAction({ outcome: null }, data);
    },
    refused: (o) => (o as { outcome: { ok: boolean } }).outcome?.ok === false,
  },
  submitClientAnswersAction: {
    run: () => submitClientAnswersAction({ companyId: COMPANY, answers: {} }),
    refused: (o) =>
      (o as { ok: boolean; code?: string }).ok === false &&
      (o as { code?: string }).code === "not_allowed",
  },
  readAnswersAction: {
    run: () => readAnswersAction({ siteId: SITE }),
    refused: (o) => (o as { reason?: string }).reason === "signed-out",
  },
  saveAnswersAction: {
    run: () => saveAnswersAction({ siteId: SITE }),
    refused: (o) => (o as { reason?: string }).reason === "signed-out",
  },
  listDomainsAction: {
    run: () => listDomainsAction({ siteId: SITE }),
    refused: (o) => (o as { reason?: string }).reason === "signed-out",
  },
  addDomainAction: {
    run: () => addDomainAction({ siteId: SITE, host: "a.example" }),
    refused: (o) => (o as { reason?: string }).reason === "signed-out",
  },
  checkDomainAction: {
    run: () => checkDomainAction({ siteId: SITE, domainId: COMPANY }),
    refused: (o) => (o as { reason?: string }).reason === "signed-out",
  },
  removeDomainAction: {
    run: () => removeDomainAction({ siteId: SITE, domainId: COMPANY }),
    refused: (o) => (o as { reason?: string }).reason === "signed-out",
  },
  openExportAccessAction: {
    run: () => openExportAccessAction({ companyId: COMPANY }),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  closeExportAccessAction: {
    run: () => closeExportAccessAction({ companyId: COMPANY }),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  requestExportAction: {
    run: () => requestExportAction({ companyId: COMPANY }),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  declineExportAction: {
    run: () => declineExportAction({ companyId: COMPANY, note: "no" }),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  fulfilExportAction: {
    run: () => fulfilExportAction({ companyId: COMPANY }),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  generateSiteAction: {
    run: () => generateSiteAction({}),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  generateCompanySiteAction: {
    run: () => generateCompanySiteAction(COMPANY, {}),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  latestVersionAction: {
    run: () => latestVersionAction({ siteId: SITE }),
    refused: (o) => (o as { reason?: string }).reason === "signed-out",
  },
  prepareMediaUploadAction: {
    run: () => prepareMediaUploadAction({ siteId: SITE }, { files: [] }),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  verifyMediaUploadsAction: {
    run: () => verifyMediaUploadsAction({ siteId: SITE }, { paths: [] }),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  prepareClientLogoAction: {
    run: () => prepareClientLogoAction(COMPANY, { files: [] }),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  verifyClientLogoAction: {
    run: () => verifyClientLogoAction(COMPANY, { paths: [] }),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  prepareClientPhotoAction: {
    run: () => prepareClientPhotoAction(COMPANY, { files: [] }),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  verifyClientPhotoAction: {
    run: () => verifyClientPhotoAction(COMPANY, { paths: [] }),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  companyAction: {
    run: () => companyAction({ operation: "create", name: "Nope" }),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  publishSiteAction: {
    run: () => publishSiteAction({ siteId: SITE, version: 1 }),
    refused: (o) => (o as { reason?: string }).reason === "signed-out",
  },
  unpublishSiteAction: {
    run: () => unpublishSiteAction({ siteId: SITE }),
    refused: (o) => (o as { reason?: string }).reason === "signed-out",
  },
  publishReviewAction: {
    run: () => publishReviewAction({ siteId: SITE, version: 1 }),
    refused: (o) => (o as { reason?: string }).reason === "signed-out",
  },
  addCommentAction: {
    run: () => addCommentAction({}),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  replyToCommentAction: {
    run: () => replyToCommentAction({}),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  setCommentResolvedAction: {
    run: () => setCommentResolvedAction({}),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  submitTextEditAction: {
    run: () => submitTextEditAction({}),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  setClientTextEditsAction: {
    run: () => setClientTextEditsAction({}),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  decideTextEditAction: {
    run: () => decideTextEditAction({}),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  addNoteAction: {
    run: () => addNoteAction({}),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  requestReviewAction: {
    run: () => requestReviewAction({}),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  decideReviewAction: {
    run: () => decideReviewAction({}),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  saveVersionAction: {
    run: () => saveVersionAction({ siteId: SITE }),
    refused: (o) => (o as { reason?: string }).reason === "signed-out",
  },
  readSiteAction: {
    run: () => readSiteAction({ address: "example.test" }),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  importSiteAction: {
    run: () => importSiteAction({}),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  readCompanySiteAction: {
    run: () => readCompanySiteAction(COMPANY, { address: "example.test" }),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  importCompanySiteAction: {
    run: () => importCompanySiteAction(COMPANY, {}),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  readSiteAgainAction: {
    run: () => readSiteAgainAction({ siteId: SITE }),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  importSiteAgainAction: {
    run: () => importSiteAgainAction({ siteId: SITE }),
    refused: (o) => (o as { ok: boolean }).ok === false,
  },
  listHistoryAction: {
    run: () => listHistoryAction({ siteId: SITE }),
    refused: (o) => (o as { reason?: string }).reason === "signed-out",
  },
  compareVersionAction: {
    run: () => compareVersionAction({ siteId: SITE }),
    refused: (o) => (o as { reason?: string }).reason === "signed-out",
  },
  restoreVersionAction: {
    run: () => restoreVersionAction({ siteId: SITE }),
    refused: (o) => (o as { reason?: string }).reason === "signed-out",
  },
};

/** Actions that are meant for, or harmless to, a visitor. Each says why. */
const OPEN_TO_VISITORS: Record<string, string> = {
  signInAction:
    "the sign-in form itself: rate limited and checked by Turnstile (tests/crm/auth/actions.test.ts)",
  submitContactAction:
    "a dev-only form pattern that validates its input and saves nothing (tests/ui2/form-pattern.test.ts)",
};

function filesMarkedServer(dir: string, found: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) filesMarkedServer(path, found);
    else if (/\.tsx?$/.test(name)) {
      const source = readFileSync(path, "utf8");
      if (
        /^\s*["']use server["'];?/m.test(
          source.split("\n").slice(0, 3).join("\n"),
        )
      )
        found.push(path);
    }
  }
  return found;
}

beforeEach(() => {
  touched.db.mockClear();
  touched.fetch.mockClear();
  vi.stubGlobal("fetch", touched.fetch);
});

describe("the list of server actions", () => {
  it("names every exported server action, so a new one cannot skip the signed-out check", () => {
    const exported: string[] = [];
    for (const file of filesMarkedServer(join(process.cwd(), "src"))) {
      const source = readFileSync(file, "utf8");
      for (const m of source.matchAll(/^export\s+async\s+function\s+(\w+)/gm))
        exported.push(m[1]);
    }
    const known = new Set([
      ...Object.keys(ACTIONS),
      ...Object.keys(OPEN_TO_VISITORS),
    ]);
    expect(exported.filter((n) => !known.has(n))).toEqual([]);
    expect([...known].filter((n) => !exported.includes(n))).toEqual([]);
  });
});

describe("with nobody signed in, every server action refuses and touches nothing", () => {
  it.each(Object.keys(ACTIONS))("%s", async (name) => {
    const out = await ACTIONS[name].run();
    expect(ACTIONS[name].refused(out), JSON.stringify(out)).toBe(true);
    expect(touched.db).not.toHaveBeenCalled();
    expect(touched.fetch).not.toHaveBeenCalled();
  });
});
