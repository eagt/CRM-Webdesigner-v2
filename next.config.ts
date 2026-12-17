import type { NextConfig } from "next";
import { securityHeaders } from "./src/app/security-headers";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  headers: async () => [
    { source: "/:path*", headers: securityHeaders(process.env) },
  ],
  // The export builds the site's stylesheet from the section CSS files on disk
  // (`readSectionCss`, P2.8); a deployed function must ship them (P9.8b).
  outputFileTracingIncludes: {
    "/api/export/check": ["./src/sections/**/*.css"],
    "/api/export/download": ["./src/sections/**/*.css"],
  },
};

export default nextConfig;
