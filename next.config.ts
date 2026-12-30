import type { NextConfig } from "next";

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
