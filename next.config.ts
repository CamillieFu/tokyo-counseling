import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // One image runs everywhere: a standalone Node server (05 §2, ADR 0002).
  output: "standalone",
  poweredByHeader: false,
  // Compression is done by CloudFront for static assets. Compressing in the app could
  // buffer the NDJSON reply stream (05 §2, ADR 0006).
  compress: false,
  reactStrictMode: true,
  // The repo documents itself (README, docs/); don't generate AGENTS.md on every dev start.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
