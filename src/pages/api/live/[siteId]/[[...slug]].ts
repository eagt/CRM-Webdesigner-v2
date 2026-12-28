import type { NextApiRequest, NextApiResponse } from "next";
import { servePublicRequest } from "@/crm/public-site-route";

/**
 * `GET /live/<site id>/<page>` (P11.2), reached through a rewrite in
 * `next.config.ts`. Serves the finished HTML of the site's published version.
 * A Pages Router route because the renderer imports `react-dom/server` (see
 * `src/pages/README.md`). Public: no sign-in, no cookie read or written. The
 * work is in `src/crm/public-site-route.ts`.
 */
export default function handler(req: NextApiRequest, res: NextApiResponse) {
  return servePublicRequest(req, res, "id");
}
