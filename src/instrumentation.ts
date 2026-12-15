import { ensureLangfuseTelemetry } from "@/lib/telemetry/langfuse";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    ensureLangfuseTelemetry();
  }
}
