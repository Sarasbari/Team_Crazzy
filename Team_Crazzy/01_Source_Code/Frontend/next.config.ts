import type { NextConfig } from "next";
import path from "node:path";

// npm scripts run from 01_Source_Code, one level above this Next.js project.
const sourceRoot = path.join(__dirname, "..");

// Next only reads env files beside this config; ours sits at 01_Source_Code.
// Values already in the environment win.
for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(path.join(sourceRoot, file));
  } catch {
    // The file is optional.
  }
}

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  {
    key: "Permissions-Policy",
    value: "camera=(self), microphone=(self), geolocation=(self), payment=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
];

const nextConfig: NextConfig = {
  ...(process.env.NIVARAN_QA_BUILD === "staff" ? { distDir: ".next/staff" } : {}),
  ...(process.env.NIVARAN_QA_BUILD === "main" ? { distDir: ".next/main-qa" } : {}),
  ...(process.env.NIVARAN_QA_BUILD === "true" ? { distDir: ".next/site" } : {}),
  ...(process.env.PAPER_DEV === "1" ? {distDir: ".next/paper", devIndicators: false as const} : {}),
  output: "standalone",
  // Backend/ and Database/ are siblings of this folder.
  turbopack: { root: sourceRoot },
  outputFileTracingRoot: sourceRoot,
  outputFileTracingIncludes: { "/**": ["../Database/data/**/*"] },
  experimental: { externalDir: true },
  images: {
    unoptimized: true,
  },
  allowedDevOrigins: [
  "yash-ideapad-slim-3-15iah8.tail900624.ts.net",
  "*.ts.net",
  "*.ngrok-free.dev",
],
  serverExternalPackages: [
    "@opentelemetry/api",
    "@opentelemetry/api-logs",
    "@opentelemetry/sdk-node",
    "@opentelemetry/sdk-trace-base",
    "@opentelemetry/sdk-logs",
    "@opentelemetry/sdk-metrics",
    "@opentelemetry/resources",
    "@opentelemetry/exporter-trace-otlp-http",
    "@opentelemetry/exporter-logs-otlp-http",
    "@opentelemetry/exporter-metrics-otlp-http",
    "@langfuse/otel",
  ],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
