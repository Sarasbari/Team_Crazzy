import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ["@opentelemetry/sdk-node", "@langfuse/otel"],
};

export default nextConfig;
