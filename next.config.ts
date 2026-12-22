import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: [
    "@line/line-bot-mcp-server",
    "@line/bot-sdk",
    "@modelcontextprotocol/sdk",
    "@marp-team/marp-cli",
    "@marp-team/marp-core",
    "puppeteer",
    "pg",
    "@electric-sql/pglite",
  ],
  async rewrites() {
    return [
      {
        source: "/.well-known/oauth-protected-resource",
        destination: "/well-known/oauth-protected-resource",
      },
      {
        source: "/.well-known/oauth-protected-resource/:path*",
        destination: "/well-known/oauth-protected-resource/:path*",
      },
      {
        source: "/.well-known/oauth-authorization-server",
        destination: "/well-known/oauth-authorization-server",
      },
    ];
  },
};

export default nextConfig;
