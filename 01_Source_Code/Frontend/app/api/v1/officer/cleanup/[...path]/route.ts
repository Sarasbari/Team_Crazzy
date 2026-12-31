import { z } from "zod";
import { requireOfficerAuth } from "@/lib/auth/officer";
import { enforceRateLimit, rejectOversizedBody } from "@/lib/http/guards";
import {
  cleanupBody,
  cleanupCall,
  cleanupScope,
  dispatchCleanup,
} from "@/lib/services/cleanup-jobs";

type Context = { params: Promise<{ path: string[] }> };
function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
async function handle(request: Request, context: Context) {
  const scope = cleanupScope();
  if (!scope) return reply({}, 404);
  const denied =
    (await requireOfficerAuth(request)) ??
    enforceRateLimit(request, "cleanup", { limit: 180, windowMs: 60000 });
  if (denied) return denied;
  const path = (await context.params).path;
  const [resource, id, verb] = path;
  const isReport = resource === "reports" && !!id && /^GRV-\d{5,}$/.test(id);
  const call = cleanupCall(scope);
  try {
    if (request.method === "GET" && path.length === 2) {
      if (resource === "runs" && id === scope) return reply(await call("run", {}));
      if (isReport) return reply(await call("read", { report: id }));
    }
    if (request.method !== "POST" || path.length !== 3) return reply({}, 404);
    const op =
      isReport && verb === "decision"
        ? "decision"
        : resource === "jobs" && z.uuid().safeParse(id).success
          ? verb === "checks"
            ? "check"
            : verb === "corrections"
              ? "correction"
              : null
          : null;
    if (!op) return reply({}, 404);
    const key = request.headers.get("x-idempotency-key");
    if (!z.uuid().safeParse(key).success) return reply({}, 400);
    const tooLarge = rejectOversizedBody(request, 4096);
    if (tooLarge) return tooLarge;
    const raw = await request.text();
    if (raw.length > 4096) return reply({}, 413);
    const parsed = cleanupBody[op].safeParse(JSON.parse(raw));
    if (!parsed.success || ("job" in parsed.data && parsed.data.job !== id)) return reply({}, 422);
    const result = await call(op, { ...parsed.data, key, ...(isReport ? { report: id } : {}) });
    // A receiver outage must not turn a committed decision into an apparent failure.
    try {
      await dispatchCleanup(call);
    } catch {
      return reply({ ...result, pending: true }, 202);
    }
    return reply(result);
  } catch (error) {
    const code = (error as { code?: string }).code;
    return reply(
      {},
      error instanceof SyntaxError
        ? 400
        : code === "P0002"
          ? 404
          : code === "23505"
            ? 409
            : code === "23514" || code === "22007"
              ? 422
              : 503,
    );
  }
}
export { handle as GET, handle as POST };
