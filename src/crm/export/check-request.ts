import type { CheckExportOutcome } from "./check";

/**
 * The browser's call to "Check Export" (P9.8b): a same-site JSON POST to the
 * Pages Router route that builds the package (`src/pages/api/export/check.ts`;
 * why it is not a server action is in `src/pages/README.md`). The person's
 * session cookie goes with it; the server decides everything. Type import
 * only from `check.ts`, so nothing of the build reaches the browser.
 */
export async function checkExportRequest(
  request: unknown,
): Promise<CheckExportOutcome> {
  try {
    const res = await fetch("/api/export/check", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(request),
    });
    const body: unknown = await res.json();
    if (
      typeof body === "object" &&
      body !== null &&
      "ok" in body &&
      typeof body.ok === "boolean"
    ) {
      return body as CheckExportOutcome;
    }
  } catch {
    // Offline, or the answer was not JSON.
  }
  return { ok: false, code: "failed" };
}
