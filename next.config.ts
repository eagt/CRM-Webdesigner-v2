import type { NextConfig } from "next";
import { customHostRewrites } from "./src/crm/domains/rewrites";
import { securityHeaders } from "./src/app/security-headers";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  headers: async () => [
    { source: "/:path*", headers: securityHeaders(process.env) },
  ],
  // A published site is served at /live/<site id>/<page> (P11.2) by a Pages
  // Router route, because the renderer imports `react-dom/server`.
  // A client's custom domain (P11.3) is served at its own root: every request
  // whose Host is not ours goes to /api/live-host, before the CRM's own pages.
  rewrites: async () => ({
    beforeFiles: customHostRewrites(process.env),
    afterFiles: [
      { source: "/live/:siteId", destination: "/api/live/:siteId" },
      {
        source: "/live/:siteId/:slug*",
        destination: "/api/live/:siteId/:slug*",
      },
      // The served site's fonts (X.33), on its own address.
      { source: "/site-fonts/:path*", destination: "/api/site-fonts/:path*" },
    ],
    fallback: [],
  }),
  // The export builds the site's stylesheet from the section CSS files on disk
  // (`readSectionCss`, P2.8); a deployed function must ship them (P9.8b).
  outputFileTracingIncludes: {
    "/api/export/check": ["./src/sections/**/*.css"],
    "/api/export/download": ["./src/sections/**/*.css"],
    "/api/live/[siteId]/[[...slug]]": ["./src/sections/**/*.css"],
    "/api/live-host/[[...slug]]": ["./src/sections/**/*.css"],
  },
};

export default nextConfig;
