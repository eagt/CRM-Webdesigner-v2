/**
 * A request from another site is refused (P9.8b): when the browser sends an
 * `Origin` header, its host must be the host the request was sent to. A
 * request with no `Origin` (the same page's own form post in older browsers,
 * a script) passes this check and still needs the person's session cookie.
 */
export function sameOrigin(headers: {
  origin?: string | string[];
  host?: string | string[];
}): boolean {
  const origin = Array.isArray(headers.origin)
    ? headers.origin[0]
    : headers.origin;
  if (origin === undefined) return true;
  const host = Array.isArray(headers.host) ? headers.host[0] : headers.host;
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
