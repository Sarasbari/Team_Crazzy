type Operation = "speech" | "classify" | "embed" | "narrate" | "vision";
type Counters = { promptTokenCount?: number; totalTokenCount?: number };

// Only emit measured units. Never serialize provider objects, user input or error text.
export async function metered<T>(
  operation: Operation,
  attempt: number,
  invoke: () => Promise<T>,
  audioSeconds?: number,
): Promise<T> {
  if (process.env.NIVARAN_USAGE_METRICS !== "true") return invoke();
  const start = Date.now();
  let result: T | undefined;
  try {
    result = await invoke();
    return result;
  } finally {
    try {
      const counters = (result as { usageMetadata?: Counters } | undefined)?.usageMetadata;
      const safe = (v: unknown) =>
        typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
      console.info(
        JSON.stringify({
          event: "provider_usage",
          operation,
          attempt,
          returned: result !== undefined && (!(result instanceof Response) || result.ok),
          elapsedMs: Date.now() - start,
          audioSeconds: safe(audioSeconds),
          promptTokens: safe(counters?.promptTokenCount),
          totalTokens: safe(counters?.totalTokenCount),
        }),
      );
    } catch {
      // Accounting must never disrupt intake.
    }
  }
}
