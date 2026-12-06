"use server";

import { resolveViewer } from "../portal/viewer";
import {
  closeExportAccess,
  declineExport,
  fulfilExport,
  openExportAccess,
  requestExport,
  type ExportOutcome,
} from "./export-access";

/**
 * The server actions behind the export screen (P9.8b). Each asks who is
 * calling and refuses without a signed-in person before it reads or writes
 * anything; the organisation and the person come from the session. The rules
 * are the database's (`export_events` trigger) and `buildSiteExport`'s.
 */

const SIGNED_OUT: { ok: false; code: "not_found" } = {
  ok: false,
  code: "not_found",
};

export async function openExportAccessAction(
  request: unknown,
): Promise<ExportOutcome> {
  const viewer = await resolveViewer();
  return viewer ? openExportAccess(viewer, request) : SIGNED_OUT;
}

export async function closeExportAccessAction(
  request: unknown,
): Promise<ExportOutcome> {
  const viewer = await resolveViewer();
  return viewer ? closeExportAccess(viewer, request) : SIGNED_OUT;
}

export async function requestExportAction(
  request: unknown,
): Promise<ExportOutcome> {
  const viewer = await resolveViewer();
  return viewer ? requestExport(viewer, request) : SIGNED_OUT;
}

export async function declineExportAction(
  request: unknown,
): Promise<ExportOutcome> {
  const viewer = await resolveViewer();
  return viewer ? declineExport(viewer, request) : SIGNED_OUT;
}

export async function fulfilExportAction(
  request: unknown,
): Promise<ExportOutcome> {
  const viewer = await resolveViewer();
  return viewer ? fulfilExport(viewer, request) : SIGNED_OUT;
}
