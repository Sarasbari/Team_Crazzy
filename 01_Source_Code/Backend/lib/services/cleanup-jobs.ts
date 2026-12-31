import { z } from "zod";
import { getSupabaseAdmin } from "@/lib/db/supabase";

export function cleanupScope() {
  const scope = process.env.SANITATION_DEMO_SCOPE;
  return process.env.SANITATION_JOBS_ENABLED === "true" &&
    scope &&
    z.uuid().safeParse(scope).success
    ? scope
    : null;
}

export type Payload = Record<string, unknown>;
export type CleanupCall = (op: string, data: Payload) => Promise<Payload>;

export function cleanupCall(scope: string): CleanupCall {
  return async (op, data) => {
    const result = await getSupabaseAdmin().rpc("cleanup_api", {
      p_scope: scope,
      p_op: op,
      p_data: data,
    });
    if (result.error) throw result.error;
    return result.data;
  };
}

// An independent durable test receiver. No field or municipal endpoint in this release.
export async function dispatchCleanup(call: CleanupCall, max = 5) {
  for (let count = 0; count < max; count++) {
    const claim = await call("claim", {});
    if (!claim.job) break;
    try {
      const receipt = await call("receive", claim);
      if (!receipt.receiver) throw new Error("Missing receiver acknowledgment");
      await call("ack", { ...claim, receiver: receipt.receiver });
    } catch {
      await call("fail", claim);
    }
  }
}

const base = {
  version: z.int().nonnegative(),
  reason: z.enum(["LANDMARK", "REINSPECT", "FIELD_CHECK", "WRONG_SITE", "RETRY", "INVALID_PROOF"]),
};
const job = { ...base, report: z.string().regex(/^GRV-\d{5,}$/), job: z.uuid() };
export const cleanupBody = {
  decision: z.strictObject({
    ...base,
    site: z.string().regex(/^S\d{1,5}$/),
    target: z.uuid().nullable(),
    action: z.enum(["OPEN", "ATTACH", "RECUR", "DISPUTE"]),
  }),
  check: z.union([
    z.strictObject({ ...job, action: z.enum(["START", "FINISH", "RETRY"]) }),
    z.strictObject({
      ...job,
      action: z.enum(["CLEARANCE", "48H", "7D"]),
      observed: z.iso.datetime({ offset: true }),
      result: z.enum(["CLEAN", "DIRTY", "UNKNOWN"]),
      evidence: z.string().regex(/^SIM-[A-Z0-9-]{1,45}$/),
    }),
  ]),
  correction: z.strictObject({ ...job, action: z.enum(["UNLINK", "INVALIDATE"]) }),
};
