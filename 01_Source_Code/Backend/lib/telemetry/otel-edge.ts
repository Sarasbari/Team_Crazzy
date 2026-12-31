/**
 * Cloudflare Workers / Edge-safe OTLP/HTTP JSON exporter.
 *
 * Uses pure `fetch` with a bounded timeout and strict attribute allowlist so:
 * - Zero NodeSDK daemon/background timer dependency on `workerd`.
 * - Raw prompts, complaint text, identifiers, location, tokens and media are
 *   always dropped before leaving the process.
 */

const ALLOWED_TELEMETRY_KEYS = new Set([
  "route",
  "method",
  "status",
  "duration_ms",
  "workflow_stage",
  "category_id",
  "department_id",
  "retry",
  "source",
  "trace_id",
  "span_id",
  "event",
  "level",
  "cache_hit",
  "channel",
  "code",
]);

export function redactTelemetryAttributes(
  fields: Record<string, unknown>
): Record<string, string | number | boolean> {
  const safe: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (!ALLOWED_TELEMETRY_KEYS.has(key)) continue;
    if (typeof value === "string") {
      // Never emit long free-text strings or credential-shaped tokens.
      if (value.length > 120) continue;
      if (/^Bearer\s|sk-|AIza|eyJ/i.test(value)) continue;
      safe[key] = value;
    } else if (typeof value === "number" && Number.isFinite(value)) {
      safe[key] = value;
    } else if (typeof value === "boolean") {
      safe[key] = value;
    }
  }
  return safe;
}

export async function exportOtlpLogHttp(params: {
  endpoint?: string;
  serviceName?: string;
  event: string;
  level: "debug" | "info" | "warn" | "error";
  fields?: Record<string, unknown>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<boolean> {
  const endpoint = (params.endpoint ?? process.env.OTEL_EXPORTER_OTLP_ENDPOINT)?.trim();
  if (!endpoint || /^(1|true|yes)$/i.test(process.env.OTEL_SDK_DISABLED ?? "")) {
    return false;
  }

  const safeAttrs = redactTelemetryAttributes(params.fields ?? {});
  const body = {
    resourceLogs: [
      {
        resource: {
          attributes: [
            { key: "service.name", value: { stringValue: params.serviceName ?? "nivaranos" } },
          ],
        },
        scopeLogs: [
          {
            scope: { name: "nivaranos.edge" },
            logRecords: [
              {
                timeUnixNano: String(BigInt(Date.now()) * 1_000_000n),
                severityText: params.level.toUpperCase(),
                body: { stringValue: params.event },
                attributes: Object.entries(safeAttrs).map(([key, val]) => ({
                  key,
                  value:
                    typeof val === "number"
                      ? { doubleValue: val }
                      : typeof val === "boolean"
                        ? { boolValue: val }
                        : { stringValue: val },
                })),
              },
            ],
          },
        ],
      },
    ],
  };

  try {
    const res = await (params.fetchImpl ?? fetch)(`${endpoint.replace(/\/+$/, "")}/v1/logs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(params.timeoutMs ?? 1_500),
    });
    return res.ok;
  } catch {
    // Telemetry outages must never break request handling.
    return false;
  }
}
