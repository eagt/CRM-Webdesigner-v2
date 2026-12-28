"use server";

import { revalidatePath } from "next/cache";
import { resolveViewer } from "../portal/viewer";
import {
  setClientTextEdits,
  submitTextEdit,
  type SubmitOutcome,
  type SwitchOutcome,
} from "./text-edits";

/**
 * The server actions behind the text-edit screen (P11.5). Each asks who is
 * calling and refuses without a signed-in person before it reads or writes
 * anything; the organisation and the author come from the session. The rules
 * are in `text-edits.ts` and the database.
 */

const SIGNED_OUT: { ok: false; code: "not_found" } = {
  ok: false,
  code: "not_found",
};

export async function submitTextEditAction(
  request: unknown,
): Promise<SubmitOutcome> {
  const viewer = await resolveViewer();
  return viewer ? submitTextEdit(viewer, request) : SIGNED_OUT;
}

export async function setClientTextEditsAction(
  request: unknown,
): Promise<SwitchOutcome> {
  const viewer = await resolveViewer();
  if (!viewer) return SIGNED_OUT;
  const outcome = await setClientTextEdits(viewer, request);
  if (outcome.ok) revalidatePath("/companies");
  return outcome;
}
