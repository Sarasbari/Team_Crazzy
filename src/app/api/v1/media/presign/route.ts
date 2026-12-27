import { NextResponse } from "next/server";
import { z } from "zod";
import { ownsReceipt } from "@/lib/auth/receipt";
import { verifyOfficerAuth } from "@/lib/auth/officer";
import { authenticateStaff } from "@/lib/auth/staff";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import {
  applyRateLimitHeaders,
  enforceDistributedRateLimitDecision,
  ROUTE_RATE_BUDGETS,
} from "@/lib/http/rate-limit-redis";
import { jsonError } from "@/lib/http/responses";
import {
  buildServerObjectKey,
  createPresignedR2Url,
  isMediaStorageEnabled,
  validateUploadSpec,
  type MediaPurpose,
} from "@/lib/storage/r2";

const presignRequestSchema = z.object({
  grievance_id: z.string().regex(/^GRV-\d{5,}$/),
  purpose: z.enum([
    "citizen_site",
    "citizen_voice",
    "worker_before",
    "worker_after",
    "dispute",
    "avatar",
    "collective",
    "clip",
  ]),
  content_type: z.string().trim().min(3).max(80),
  byte_size: z.number().int().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i),
});

const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/wav": "wav",
  "video/webm": "webm",
  "video/mp4": "mp4",
};

/**
 * Private S3-compatible (Backblaze B2 / R2) upload grant endpoint (Task 3).
 *
 * - Disabled by default until `NIVARAN_MEDIA_STORAGE_ENABLED=true`
 *   (legacy alias: `NIVARAN_R2_ENABLED=true`).
 * - Authorizes every upload against the citizen receipt OR active staff membership.
 * - Server generates the quarantine key; client-supplied paths are never accepted.
 */
export async function POST(request: Request) {
  if (!isMediaStorageEnabled()) {
    return jsonError(
      "Private media uploads are disabled on this deployment.",
      404,
      "MEDIA_STORAGE_DISABLED"
    );
  }

  const limit = await enforceDistributedRateLimitDecision(
    request,
    "media:upload",
    ROUTE_RATE_BUDGETS["media:upload"]
  );
  if (limit.response) return limit.response;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Invalid JSON request body.", 400, "INVALID_JSON");
  }

  const parsed = presignRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(parsed.error.issues.map((i) => i.message).join("; "), 400, "VALIDATION_ERROR");
  }

  const { grievance_id, purpose, content_type, byte_size, sha256 } = parsed.data;
  const spec = validateUploadSpec({
    purpose: purpose as MediaPurpose,
    contentType: content_type,
    byteSize: byte_size,
  });
  if (!spec.ok) {
    return jsonError(spec.reason, 400, "INVALID_MEDIA_SPEC");
  }

  const supabase = getSupabaseAdmin();
  const { data: grievance, error: grvErr } = await supabase
    .from("grievances")
    .select("grievance_id, receipt_hash")
    .eq("grievance_id", grievance_id)
    .maybeSingle();

  if (grvErr) return jsonError("Could not verify grievance ownership.", 500, "DB_ERROR");
  if (!grievance) return jsonError("Grievance not found.", 404, "NOT_FOUND");

  const staff = await authenticateStaff(request, {
    allowedRoles: ["officer", "department", "worker", "admin"],
  });
  const authorized =
    staff.ok ||
    verifyOfficerAuth(request).authorized ||
    ownsReceipt(request, grievance.receipt_hash);
  if (!authorized) {
    return jsonError("Receipt or staff authorization required for media upload.", 403, "FORBIDDEN");
  }

  const objectKey = buildServerObjectKey({
    stage: "quarantine",
    purpose: purpose as MediaPurpose,
    scopeId: grievance_id,
    extension: EXT_BY_TYPE[content_type] ?? "bin",
  });

  try {
    const uploadUrl = await createPresignedR2Url({
      method: "PUT",
      objectKey,
      contentType: content_type,
      expiresSeconds: 300,
    });
    const expiresAt = new Date(Date.now() + 365 * 86_400_000).toISOString();
    const { data: media, error: mErr } = await supabase
      .from("media_objects")
      .insert({
        grievance_id,
        purpose,
        object_key: objectKey,
        content_type,
        byte_size,
        sha256: sha256.toLowerCase(),
        processing_state: "QUARANTINED",
        review_status: "PRIVATE",
        expires_at: expiresAt,
      })
      .select("id")
      .single();
    if (mErr) throw new Error(mErr.message);

    return applyRateLimitHeaders(
      NextResponse.json(
        {
          media_object_id: media.id,
          object_key: objectKey,
          upload_url: uploadUrl,
          expires_in_seconds: 300,
        },
        { status: 201, headers: { "Cache-Control": "no-store" } }
      ),
      limit
    );
  } catch (err) {
    return jsonError(
      err instanceof Error ? err.message : "Could not issue upload grant.",
      503,
      "STORAGE_UNAVAILABLE"
    );
  }
}
