/**
 * Where to go after signing in. The value comes from the address bar, so it is
 * untrusted: only a path on this site is accepted (an open redirect would let
 * a crafted sign-in link send a person to another site right after they typed
 * their password). Anything else is the fallback.
 */
export const DEFAULT_NEXT = "/account";

export function safeNext(value: unknown, fallback = DEFAULT_NEXT): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 500) {
    return fallback;
  }
  // One leading slash only: `//host` and `/\host` are read as another host.
  if (!value.startsWith("/") || value.startsWith("//")) return fallback;
  // No backslash, control character or encoded form of either, which some
  // browsers treat as a slash.
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return fallback;
  if (/%(5c|2f|0[0-9a-f]|1[0-9a-f])/i.test(value.split("?")[0] ?? "")) {
    return fallback;
  }
  try {
    const url = new URL(value, "http://localhost");
    if (url.origin !== "http://localhost") return fallback;
  } catch {
    return fallback;
  }
  return value;
}
