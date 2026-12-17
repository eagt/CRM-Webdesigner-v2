/**
 * The security headers of every response of the app (X.3d), used by
 * `headers()` in `next.config.ts`. They are fixed when the app is built. An
 * exported site is static files and gets none of them.
 */

type Env = Partial<Record<"NODE_ENV" | "VERCEL_ENV", string | undefined>>;

export function securityHeaders(env: Env): { key: string; value: string }[] {
  // React's development build uses eval.
  const evalInDev = env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
  const headers = [
    // Enforced: no site may show the app in a frame (clickjacking). The editor
    // and portal previews are `srcdoc` frames, which this does not touch.
    { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
    // Not enforced yet: a browser only logs what these would block. There are
    // no rules for styles, fonts, images or frames, so Google Fonts, Supabase
    // storage and Turnstile's frame are unaffected.
    {
      key: "Content-Security-Policy-Report-Only",
      value: `script-src 'self' 'unsafe-inline'${evalInDev} https://challenges.cloudflare.com`,
    },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
    },
  ];
  if (env.VERCEL_ENV === "production") {
    // No `includeSubDomains` or `preload`: both reach beyond this host and are
    // hard to undo once browsers have seen them.
    headers.push({
      key: "Strict-Transport-Security",
      value: "max-age=63072000",
    });
  }
  return headers;
}
