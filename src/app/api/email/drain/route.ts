import { createServiceClient } from "@/crm/auth/service-client";
import { handleDrainRequest } from "@/crm/email/drain-request";

/**
 * `POST /api/email/drain` (P6.5c): called every 15 minutes by
 * `.github/workflows/email-outbox-drain.yml`. Logic and rules are in
 * `src/crm/email/drain-request.ts`. Only POST is exported, so any other
 * method gets 405 from Next. A POST handler is never cached, and the reply
 * carries `Cache-Control: no-store`. (`export const dynamic` is not allowed
 * with `cacheComponents`.)
 */
export async function POST(request: Request) {
  return handleDrainRequest(request, { createDb: createServiceClient });
}
