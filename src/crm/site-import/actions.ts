"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { resolveAiClient } from "../ai-provider-settings-repository";
import { createSessionClient } from "../auth/session";
import { resolveGenerationActor, resolveNoCompany } from "../generation/actor";
import type { GenerationActor } from "../generation/actor";
import { actorForCompany } from "../generation/company-actor";
import { importSiteAgain, readSiteAgain } from "./again";
import { importNetwork } from "./network";
import { importSite, readSite, stop, type ImportDeps } from "./run";
import type {
  ImportAgainOutcome,
  ImportOutcome,
  ReadAgainOutcome,
  ReadOutcome,
} from "./types";

/**
 * The server actions of the import screen (P7.10). Each resolves who is asking
 * (the auth seam, never the request), and only for a signed-in person reads
 * the organisation's AI settings and opens the person's own client (storage
 * is written with it, so the bucket's policies decide). The request comes
 * from the browser and is checked inside the step. Never throws.
 *
 * The page sets `maxDuration` for both (`src/app/(app)/(signed-in)/(framed)/import`).
 */

async function depsFor(actor: GenerationActor | null): Promise<ImportDeps> {
  // An object lookup, so Next does not inline the value at build time.
  const env: Record<string, string | undefined> = process.env;
  if (!actor) {
    return { actor: null, personDb: null, ai: null, apiUrl: null, network: {} };
  }
  // `createServerClient` is not typed with our schema; it is the same database.
  const personDb =
    (await createSessionClient()) as SupabaseClient<Database> | null;
  return {
    actor,
    personDb,
    ai: await resolveAiClient(actor.db, actor.organisationId),
    apiUrl: env.NEXT_PUBLIC_SUPABASE_URL ?? null,
    network: importNetwork(),
  };
}

export async function readSiteAction(request: unknown): Promise<ReadOutcome> {
  const actor = await resolveGenerationActor();
  if (!actor) {
    const code = await resolveNoCompany();
    if (code) return stop(code);
  }
  return readSite(await depsFor(actor), request);
}

export async function importSiteAction(
  request: unknown,
): Promise<ImportOutcome> {
  const actor = await resolveGenerationActor();
  if (!actor) {
    const code = await resolveNoCompany();
    if (code) return stop(code);
  }
  return importSite(await depsFor(actor), request);
}

export async function readCompanySiteAction(
  companyId: string,
  request: unknown,
): Promise<ReadOutcome> {
  return readSite(
    await depsFor(
      await actorForCompany(await resolveGenerationActor(), companyId),
    ),
    request,
  );
}

export async function importCompanySiteAction(
  companyId: string,
  request: unknown,
): Promise<ImportOutcome> {
  return importSite(
    await depsFor(
      await actorForCompany(await resolveGenerationActor(), companyId),
    ),
    request,
  );
}

/** P7.11: Import Again, step 1 (`/sites/<id>/import-again` sets `maxDuration`). */
export async function readSiteAgainAction(
  request: unknown,
): Promise<ReadAgainOutcome> {
  return readSiteAgain(await depsFor(await resolveGenerationActor()), request);
}

/** P7.11: Import Again, step 2. */
export async function importSiteAgainAction(
  request: unknown,
): Promise<ImportAgainOutcome> {
  return importSiteAgain(
    await depsFor(await resolveGenerationActor()),
    request,
  );
}
