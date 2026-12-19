
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
};

export default function configForPhase(phase: string): NextConfig {
  if (phase !== PHASE_DEVELOPMENT_SERVER) return nextConfig;

  return {
    ...nextConfig,
    experimental: {
      // Match FastAPI's 200 MiB file limit plus multipart overhead.
      middlewareClientMaxBodySize: 200 * 1024 * 1024 + 64 * 1024,
      proxyTimeout: 180_000,
    },
    async rewrites() {
      return [
        { source: "/api/v1/:path*", destination: "http://127.0.0.1:8000/api/v1/:path*" },
        { source: "/media/:path*", destination: "http://127.0.0.1:8000/media/:path*" },
      ];
    },
  };
}
