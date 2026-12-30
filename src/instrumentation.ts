import { logEvent } from "@/lib/observability/logger";
import { ensureLangfuseTelemetry } from "@/lib/telemetry/langfuse";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    ensureLangfuseTelemetry();
    const { startScheduler } = await import("@/lib/services/scheduler");
    startScheduler();
    logEvent("info", "telemetry.initialized", {
      otlp_export: process.env.OTEL_EXPORTER_OTLP_ENDPOINT ? "enabled" : "disabled",
      langfuse: Boolean(
        process.env.LANGFUSE_PUBLIC_KEY && process.env.LANGFUSE_SECRET_KEY
      ),
    });
  }
}
