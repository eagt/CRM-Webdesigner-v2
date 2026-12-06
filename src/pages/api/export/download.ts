import type { NextApiRequest, NextApiResponse } from "next";
import { viewerFromCookies } from "@/crm/auth/request-viewer";
import { downloadSiteExport } from "@/crm/export/download";
import { sameOrigin } from "@/crm/export/same-origin";

/**
 * `POST /api/export/download` (P9.8b): the form on the export screen
 * (`projectId`, `siteId`). Builds the package again (the check is only a
 * preview), writes the audit row BEFORE sending a byte, then streams the zip.
 * Any failure is a 303 back to the export screen with `?failed=<code>`.
 * A POST, not a link, because it writes. A Pages Router route because the
 * export imports `react-dom/server` (see `src/pages/README.md`).
 */
export const config = { maxDuration: 300 };

/** The zip is written in pieces so a large package is not held in a second copy. */
const CHUNK = 256 * 1024;

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).end();
    return;
  }
  if (!sameOrigin(req.headers)) {
    res.status(403).end();
    return;
  }
  const viewer = await viewerFromCookies(req.cookies);
  const out = await downloadSiteExport(viewer, req.body);
  if (!out.ok) {
    res.redirect(303, out.backTo);
    return;
  }
  res.status(200);
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Length", String(out.zip.byteLength));
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${out.fileName}"`,
  );
  for (let at = 0; at < out.zip.byteLength; at += CHUNK) {
    const piece = Buffer.from(
      out.zip.buffer,
      out.zip.byteOffset + at,
      Math.min(CHUNK, out.zip.byteLength - at),
    );
    if (!res.write(piece)) {
      await new Promise<void>((done) => res.once("drain", () => done()));
    }
  }
  res.end();
}
