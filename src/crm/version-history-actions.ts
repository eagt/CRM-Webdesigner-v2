"use server";

import { resolveGenerationActor } from "./generation/actor";
import {
  compareVersionFor,
  listHistoryFor,
  restoreVersionFor,
  type CompareOutcome,
  type ListOutcome,
  type RestoreOutcome,
} from "./version-history";

/**
 * The server actions behind the editor's history panel (P4.8). Organisation
 * and author come from the actor seam (`resolveGenerationActor`, replaced in
 * P5.1), never from the request; nobody is signed in unless that seam says
 * so. The role check ("may this person restore?") is P5.
 */

export async function listHistoryAction(
  request: unknown,
): Promise<ListOutcome> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  return listHistoryFor(actor, request);
}

export async function compareVersionAction(
  request: unknown,
): Promise<CompareOutcome> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  return compareVersionFor(actor, request);
}

export async function restoreVersionAction(
  request: unknown,
): Promise<RestoreOutcome> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  return restoreVersionFor(actor, request);
}
