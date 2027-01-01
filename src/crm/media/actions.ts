"use server";

import { resolveGenerationActor } from "../generation/actor";
import {
  prepareClientLogo,
  verifyClientLogo,
  type ClientPrepareOutcome,
} from "./client-logo";
import { prepareClientPhoto, verifyClientPhoto } from "./client-photo";
import { prepareUploads, type PrepareOutcome } from "./uploads";
import { verifyUploads, type VerifyOutcome } from "./verify";

/**
 * The server action the media picker calls (P4.4): "I want to send these
 * files". The organisation comes from the actor seam (`resolveGenerationActor`,
 * replaced in P5.1), never from the request. `target` says what the files are
 * for (a site, a company, or `null` for the person's own company); it is only
 * a claim, and `prepareUploads` checks the person against it. Returns an outcome, never throws.
 * `NEXT_PUBLIC_SUPABASE_URL` is read as an object lookup, so Next does not
 * inline it.
 */
export async function prepareMediaUploadAction(
  target: unknown,
  request: unknown,
): Promise<PrepareOutcome | { ok: false; reason: "signed-out" }> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  const env: Record<string, string | undefined> = process.env;
  const apiUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  if (!apiUrl) return { ok: false, reason: "failed" };
  return prepareUploads(actor, target, request, apiUrl);
}

/**
 * The second step of an upload (X.3i): the files are sent, now the server
 * reads them back and removes them if the content or the size is not right.
 * Same person check as `prepareMediaUploadAction`, with the same `target`.
 */
export async function verifyMediaUploadsAction(
  target: unknown,
  request: unknown,
): Promise<VerifyOutcome | { ok: false; reason: "signed-out" }> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  return verifyUploads(actor, target, request);
}

/**
 * A client's logo (X.32): the same two steps, for a person who may answer the
 * company's questionnaire (administrator, or assigned to it), only PNG, JPEG
 * or WebP up to 2 MB, under the company's `client-logo` folder. `companyId`
 * is a claim; `prepareClientLogo` checks the person against it.
 */
export async function prepareClientLogoAction(
  companyId: string,
  request: unknown,
): Promise<ClientPrepareOutcome | { ok: false; reason: "signed-out" }> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  const env: Record<string, string | undefined> = process.env;
  const apiUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  if (!apiUrl) return { ok: false, reason: "failed" };
  return prepareClientLogo(actor, { companyId }, request, apiUrl);
}

export async function verifyClientLogoAction(
  companyId: string,
  request: unknown,
): Promise<VerifyOutcome | { ok: false; reason: "signed-out" }> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  return verifyClientLogo(actor, { companyId }, request);
}

/**
 * A client's photos (P3.25b): the same two steps as the logo, one photo at a
 * time, PNG, JPEG or WebP up to 5 MB, under the company's `client-photo`
 * folder. `companyId` is a claim; `prepareClientPhoto` checks the person
 * against it.
 */
export async function prepareClientPhotoAction(
  companyId: string,
  request: unknown,
): Promise<ClientPrepareOutcome | { ok: false; reason: "signed-out" }> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  const env: Record<string, string | undefined> = process.env;
  const apiUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  if (!apiUrl) return { ok: false, reason: "failed" };
  return prepareClientPhoto(actor, { companyId }, request, apiUrl);
}

export async function verifyClientPhotoAction(
  companyId: string,
  request: unknown,
): Promise<VerifyOutcome | { ok: false; reason: "signed-out" }> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  return verifyClientPhoto(actor, { companyId }, request);
}
