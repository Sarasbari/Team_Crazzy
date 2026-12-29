import { citizenId } from "@/lib/auth/citizen";
import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import {
  inferTalukaFromLocality,
  normalizeLocality,
  normalizeTaluka,
} from "@/lib/constants/nanded";
import { rejectOversizedBody } from "@/lib/http/guards";
import {
  applyRateLimitHeaders,
  enforceDistributedRateLimitDecision,
  ROUTE_RATE_BUDGETS,
} from "@/lib/http/rate-limit-redis";
import { jsonError } from "@/lib/http/responses";
import { digest, newReceipt } from "@/lib/auth/receipt";
import { runPreLlmSafetyScreen } from "@/lib/ai/safety";
import { flagInjection } from "@/lib/ai/injection-log";
import {
  createGrievanceRequestSchema,
  createGrievanceResponseSchema,
  idempotencyKeySchema,
} from "@/lib/schemas";

const MAX_BODY_BYTES = 64 * 1024;

export async function POST(request: Request) {
  const limit = await enforceDistributedRateLimitDecision(
    request,
    "grievances:create",
    ROUTE_RATE_BUDGETS["grievances:create"]
  );
  if (limit.response) return limit.response;

  const oversized = rejectOversizedBody(request, MAX_BODY_BYTES);
  if (oversized) return oversized;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Invalid JSON request body.", 400, "INVALID_JSON");
  }

  const parsed = createGrievanceRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(
      parsed.error.issues.map((i) => i.message).join("; "),
      400,
      "VALIDATION_ERROR",
      parsed.error.issues
    );
  }

  const rawIdempotencyKey = request.headers.get("idempotency-key");
  let idempotencyKey: string | null = null;
  if (rawIdempotencyKey && rawIdempotencyKey.trim().length > 0) {
    const idem = idempotencyKeySchema.safeParse(rawIdempotencyKey);
    if (!idem.success) {
      return jsonError(
        idem.error.issues.map((i) => i.message).join("; "),
        400,
        "INVALID_IDEMPOTENCY_KEY"
      );
    }
    idempotencyKey = idem.data;
  }

  const { complaint_text, language, broad_location_taluka, broad_location_locality } =
    parsed.data;

  const normalizedLocality = normalizeLocality(broad_location_locality);
  const normalizedTaluka =
    normalizeTaluka(broad_location_taluka) ?? inferTalukaFromLocality(normalizedLocality);

  const supabase = getSupabaseAdmin();

  const actor=await citizenId(supabase,request);
  if(!actor)return jsonError("Sign in to report.",401,"SIGN_IN");
  const {data:profile,error:failure}=await supabase.rpc("citizen_account",{p_actor:actor,p_input:{op:"read"}});
  if(failure)return jsonError("Profile unavailable.",503,"PROFILE_UNAVAILABLE");
  if(!profile?.complete)return jsonError("Complete your profile first.",422,"PROFILE_REQUIRED");
  if (request.headers.get("x-citizen-confirmed") !== "1")
    return jsonError("Review the draft before submitting.", 422, "CONFIRMATION_REQUIRED");
  const receipt = newReceipt(request);
  const screen = runPreLlmSafetyScreen(complaint_text);
  const { data, error } = await supabase.rpc("create_intake", {
    p_key: idempotencyKey ? "intake:" + digest(actor+":"+idempotencyKey) : null,
    p_hash: digest(JSON.stringify(parsed.data)),
    p_row: {
      complaint_text,
      language: language ?? null,
      broad_location_taluka: broad_location_taluka ?? normalizedTaluka,
      broad_location_locality: broad_location_locality ?? normalizedLocality,
      normalized_taluka: normalizedTaluka,
      normalized_locality: normalizedLocality,
      receipt_hash: digest(receipt),
      sensitive: screen.pre_screen_sensitive || request.headers.get("x-protected-dictation")==="1",
      identity_hiding: true,
      data_origin: "LIVE",
      status: "Submitted",
      workflow_stage: "ANALYSIS_PENDING",
      ai_auto_closed: false,
    },
  });
  if (error || !data) {
    if (error?.code === "23505")
      return jsonError("Submission key already used.", 409, "KEY_CONFLICT");
    return jsonError("Could not save complaint. Retry with the same key.", 500, "DB_ERROR");
  }
  await flagInjection(supabase, data.grievance_id, "complaint", [complaint_text]);
  // A replay never issues a replacement credential to a holder of the key alone.
  const { receipt_hash, ...result } = data;
  const payload = result.deduplicated
    ? {
        grievance_id: result.grievance_id,
        status: result.status,
        workflow_stage: result.workflow_stage,
        normalized_taluka: receipt_hash === digest(receipt) ? result.normalized_taluka : null,
        normalized_locality:
          receipt_hash === digest(receipt) ? result.normalized_locality : null,
        deduplicated: true,
      }
    : createGrievanceResponseSchema.parse(result);
  return applyRateLimitHeaders(
    NextResponse.json(
      {
        ...payload,
        ...(receipt_hash === digest(receipt) ? { receipt_token: receipt } : {}),
      },
      { status: result.deduplicated ? 200 : 201, headers: { "Cache-Control": "no-store" } }
    ),
    limit
  );
}
