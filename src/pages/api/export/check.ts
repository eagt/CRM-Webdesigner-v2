import type { NextApiRequest, NextApiResponse } from "next";
import { viewerFromCookies } from "@/crm/auth/request-viewer";
import { checkSiteExport } from "@/crm/export/check";
import { sameOrigin } from "@/crm/export/same-origin";

/**
 * `POST /api/export/check` (P9.8b): the export screen's "Check Export". JSON
 * `{ projectId, siteId }`. A Pages Router route because the export imports
 * `react-dom/server` (see `src/pages/README.md`).
 */
export const config = { maxDuration: 300 };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).json({ ok: false, code: "invalid" });
    return;
  }
  if (!sameOrigin(req.headers)) {
    res.status(403).json({ ok: false, code: "not_allowed" });
    return;
  }
  if (!String(req.headers["content-type"]).startsWith("application/json")) {
    res.status(415).json({ ok: false, code: "invalid" });
    return;
  }
  const viewer = await viewerFromCookies(req.cookies);
  if (!viewer) {
    res.status(200).json({ ok: false, code: "not_found" });
    return;
  }
  res.status(200).json(await checkSiteExport(viewer, req.body));
}
