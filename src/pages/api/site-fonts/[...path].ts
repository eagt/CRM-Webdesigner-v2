import type { NextApiRequest, NextApiResponse } from "next";
import { serveLiveFont } from "@/crm/live-fonts";

/**
 * `GET /site-fonts/<family>.css` and `/site-fonts/<family>/<name>.woff2` (X.33),
 * reached through a rewrite in `next.config.ts`. The fonts of a served site,
 * on its own address. The work is in `src/crm/live-fonts.ts`.
 */
export default function handler(req: NextApiRequest, res: NextApiResponse) {
  const path = req.query.path;
  return serveLiveFont(
    req,
    res,
    typeof path === "string" ? [path] : (path ?? []),
  );
}
