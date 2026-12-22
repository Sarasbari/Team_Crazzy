import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { citizenId } from "@/lib/auth/citizen";
import { verifyOfficerAuth } from "@/lib/auth/officer";
import { authenticateStaff } from "@/lib/auth/staff";
import {
  scoreImageWithGeminiVision,
  SUPPORTED_VISION_MIMES,
  type SupportedVisionMime,
} from "@/lib/ai/vision";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import {
  evaluateMediaAuthenticity,
  type AuthenticityCandidateMatch,
  type C2paStatus,
  type ExifStatus,
} from "@/lib/engines/media-authenticity";
import { rejectOversizedBody } from "@/lib/http/guards";
import { enforceDistributedRateLimit, ROUTE_RATE_BUDGETS } from "@/lib/http/rate-limit-redis";
import { jsonError } from "@/lib/http/responses";
import { verifyImageMagicBytes } from "@/lib/storage/r2";

export const maxDuration = 60;

const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const VALID_EXIF = new Set<ExifStatus>(["PRESENT", "MISSING", "INVALID", "UNVERIFIABLE", "UNKNOWN"]);
const VALID_C2PA = new Set<C2paStatus>(["VALID", "INVALID", "MISSING", "UNVERIFIABLE", "UNKNOWN"]);

/**
 * Live Gemini Vision authenticity check endpoint (reuses existing GEMINI_API_KEY).
 *
 * - Authenticated citizens or active staff only (prevents anonymous quota burn).
 * - Checks magic bytes, SHA-256 cross-case reuse (gracefully optional if v2 table not pushed yet),
 *   Gemini Vision synthetic risk, and deterministic 3-lane policy gate.
 * - Never auto-rejects complaints: AI flags route to REVIEW_HUMAN.
 */
export async function POST(request: Request) {
  const limited = await enforceDistributedRateLimit(
    request,
    "media:upload",
    ROUTE_RATE_BUDGETS["media:upload"]
  );
  if (limited) return limited;

  const oversized = rejectOversizedBody(request, MAX_IMAGE_BYTES + 1024 * 1024);
  if (oversized) return oversized;

  const supabase = getSupabaseAdmin();
  const [staff, citizen] = await Promise.all([
    authenticateStaff(request, { allowedRoles: ["officer", "department", "worker", "admin"] }),
    citizenId(supabase, request).catch(() => null),
  ]);
  if (!staff.ok && !verifyOfficerAuth(request).authorized && !citizen) {
    return jsonError("Sign in or provide staff credentials to run image verification.", 401, "UNAUTHORIZED");
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("Expected multipart/form-data body.", 400, "INVALID_FORM_DATA");
  }

  const file = form.get("file") ?? form.get("image");
  if (!(file instanceof Blob) || file.size === 0) {
    return jsonError("Missing non-empty image file in 'file' or 'image' field.", 400, "MISSING_IMAGE");
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return jsonError("Image exceeds 12MB limit.", 413, "IMAGE_TOO_LARGE");
  }

  const rawMime = file.type.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  if (!(SUPPORTED_VISION_MIMES as readonly string[]).includes(rawMime)) {
    return jsonError("Supported image formats: image/jpeg, image/png, image/webp.", 400, "UNSUPPORTED_MEDIA_TYPE");
  }
  const mimeType = rawMime as SupportedVisionMime;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!verifyImageMagicBytes(bytes, mimeType)) {
    return jsonError("Uploaded file bytes do not match image format.", 400, "INVALID_IMAGE_BYTES");
  }

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const grievanceId = String(form.get("grievance_id") ?? "").trim() || null;
  const categoryHint = String(form.get("category_hint") ?? "").trim() || null;
  const rawExif = String(form.get("exif_status") ?? "UNKNOWN").toUpperCase() as ExifStatus;
  const rawC2pa = String(form.get("c2pa_status") ?? "UNKNOWN").toUpperCase() as C2paStatus;
  const exifStatus: ExifStatus = VALID_EXIF.has(rawExif) ? rawExif : "UNKNOWN";
  const c2paStatus: C2paStatus = VALID_C2PA.has(rawC2pa) ? rawC2pa : "UNKNOWN";

  // Check cross-case SHA-256 reuse when media_objects table is available (never expose other case details).
  let existingMatches: AuthenticityCandidateMatch[] = [];
  try {
    const { data } = await supabase
      .from("media_objects")
      .select("grievance_id, sha256, phash")
      .eq("sha256", sha256)
      .limit(5);
    existingMatches = (data ?? []).map((row) => ({
      grievance_id: row.grievance_id ? String(row.grievance_id) : null,
      sha256: String(row.sha256),
      phash: row.phash !== null && row.phash !== undefined ? BigInt(String(row.phash)) : null,
    }));
  } catch {
    existingMatches = [];
  }

  const vision = await scoreImageWithGeminiVision({
    bytes,
    mimeType,
    expectedCategoryHint: categoryHint,
  });

  const authenticity = evaluateMediaAuthenticity({
    grievanceId,
    sha256,
    phash: null,
    exifStatus,
    c2paStatus,
    visionSyntheticRisk: vision.ok ? vision.assessment.synthetic_risk : null,
    existingMatches,
  });

  if (vision.ok) {
    authenticity.reasons.push(...vision.assessment.signals.map((s) => `Vision: ${s}`));
  } else {
    authenticity.reasons.push(`Vision unavailable (${vision.code}); continuing without auto-reject.`);
  }

  return NextResponse.json(
    {
      sha256,
      mime_type: mimeType,
      byte_size: bytes.byteLength,
      vision: vision.ok
        ? {
            available: true,
            model_used: vision.modelUsed,
            ...vision.assessment,
          }
        : {
            available: false,
            code: vision.code,
          },
      authenticity,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
