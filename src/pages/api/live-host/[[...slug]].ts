import type { NextApiRequest, NextApiResponse } from "next";
import { servePublicRequest } from "@/crm/public-site-route";

/**
 * A site at the root of its own custom domain (P11.3). Not called by address:
 * a rewrite in `next.config.ts` sends every request whose `Host` is not one of
 * ours here (`src/crm/domains/rewrites.ts`). The host is looked up among the
 * domains whose owner has proved control; any other host is a plain 404. Same
 * serving code as `/live/<id>`: `src/crm/public-site-route.ts`. The page is read
 * from the address asked for (`req.url`), not from the router's `slug`.
 */
export default function handler(req: NextApiRequest, res: NextApiResponse) {
  return servePublicRequest(req, res, "host");
}
