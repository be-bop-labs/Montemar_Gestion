import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  images: {
    unoptimized: true,
  },
  trailingSlash: false,
  reactStrictMode: true,
  turbopack: {
    resolveAlias: {
      "@aws-sdk/client-s3": "./src/lib/stubs/empty-module.ts",
    },
  },
};

export default nextConfig;
