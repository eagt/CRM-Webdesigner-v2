"use server";

import { resolveGenerationActor } from "../generation/actor";
import {
  addDomainFor,
  checkDomainFor,
  listDomainsFor,
  removeDomainFor,
  type AddOutcome,
  type CheckOutcome,
  type ListOutcome,
  type RemoveOutcome,
} from "./domains";

/** The server actions behind the domains panel (P11.3). Signed-in people only; the rights are checked in `domains.ts`. */

export async function listDomainsAction(
  request: unknown,
): Promise<ListOutcome> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  return listDomainsFor(actor, request);
}

export async function addDomainAction(request: unknown): Promise<AddOutcome> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  return addDomainFor(actor, request);
}

export async function checkDomainAction(
  request: unknown,
): Promise<CheckOutcome> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  return checkDomainFor(actor, request);
}

export async function removeDomainAction(
  request: unknown,
): Promise<RemoveOutcome> {
  const actor = await resolveGenerationActor();
  if (!actor) return { ok: false, reason: "signed-out" };
  return removeDomainFor(actor, request);
}
