import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { digest } from "@/lib/auth/receipt";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { enforceRateLimit, rejectOversizedBody } from "@/lib/http/guards";
import { runPreLlmSafetyScreen } from "@/lib/ai/safety";
import {
  resolutionEnabled,
  resolutionRequest,
  resolutionRpc,
  training,
} from "@/lib/services/resolution";

const cookie = "nivaran_staff";
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
export async function POST(request: NextRequest) {
  if (!resolutionEnabled()) return reply({}, 404);
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    (request.headers.has("origin") &&
      new URL(request.headers.get("origin")!).host !== request.headers.get("host"))
  )
    return reply({}, 403);
  const blocked =
    rejectOversizedBody(request, 2500000) ??
    enforceRateLimit(request, "resolution", { limit: 240, windowMs: 60000 });
  if (blocked) return blocked;
  try {
    const raw = await request.text();
    if (raw.length > 2500000) return reply({}, 413);
    const parsed = resolutionRequest.safeParse(JSON.parse(raw));
    if (!parsed.success) return reply({}, 422);
    const body = parsed.data;
    const { op, ...input } = body;
    const params: Record<string, unknown> = { ...input };
    const local = training();
    const session = request.cookies.get(cookie)?.value;
    if (op === "login") {
      const limit = enforceRateLimit(request, "resolution-login", {
        limit: local ? 200 : 12,
        windowMs: 60000,
      });
      if (limit) return limit;
      const secret =
        body.credential ||
        (local ? JSON.parse(process.env.RESOLUTION_CODES ?? "{}")[body.member] : null);
      if (typeof secret !== "string" || secret.length < 32) return reply({}, 401);
      const token = randomBytes(32).toString("hex");
      const data = await resolutionRpc(digest(secret), op, {
        member: body.member,
        session: digest(token),
      });
      if (session) await resolutionRpc(digest(session), "logout", {});
      const response = reply(data);
      response.cookies.set(cookie, token, {
        httpOnly: true,
        secure: !local && process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/api/v1/resolution",
        maxAge: 28800,
      });
      return response;
    }
    if (op === "logout") {
      if (session) await resolutionRpc(digest(session), op, {});
      const response = reply({});
      response.cookies.set(cookie, "", { path: "/api/v1/resolution", maxAge: 0 });
      return response;
    }
    const citizen = ["demo_intake", "track", "enroll", "respond"].includes(op);
    const secret = citizen ? request.headers.get("x-receipt-token") : session;
    if (!secret || !/^[a-f0-9]{64}$/.test(secret)) return reply({}, 401);
    if (op === "provision") {
      const code = randomBytes(32).toString("hex");
      const result = await resolutionRpc(digest(secret), op, {
        ...params,
        credential: digest(code),
      });
      return reply({ ...result, code });
    }
    if (op === "demo_intake") {
      if (!local) return reply({}, 404);
      params.protect = body.protect || runPreLlmSafetyScreen(body.description).pre_screen_sensitive;
    }
    if (params.origin) params.originHash = digest(request.headers.get("x-prior-receipt") ?? "");
    const intake = op === "demo_intake" || op === "enroll" ? body.siteProof : undefined;
    const completion = op === "command" && body.action === "PHOTO";
    if (completion || intake?.photo) {
      const file = completion ? body.image : intake?.photo;
      if (!file || (completion && !body.kind)) return reply({}, 422);
      try {
        const sharp = (await import("sharp")).default;
        const source = sharp(Buffer.from(file.split(",")[1]!, "base64"), {
          limitInputPixels: 16000000,
        });
        const metadata = await source.metadata();
        if (!["jpeg", "png", "webp"].includes(metadata.format ?? "") || (metadata.pages ?? 1) > 1)
          return reply({}, 422);
        const buffer = await source
          .rotate()
          .resize(1280, 1280, { fit: "inside", withoutEnlargement: true })
          .jpeg({ quality: 78 })
          .toBuffer();
        if (buffer.length > 1500000) return reply({}, 422);
        const encoded = buffer.toString("base64");
        if (intake) params.siteProof = { ...intake, photo: encoded, checksum: digest(encoded) };
        else {
          params.image = encoded;
          params.checksum = digest(encoded);
        }
      } catch {
        return reply({}, 422);
      }
    } else if ("image" in params && op !== "image") return reply({}, 422);
    if (op === "enroll" && body.category) {
      const { data, error } = await getSupabaseAdmin().rpc("resolution_finalize", {
        p_auth: digest(secret),
        p_input: params,
      });
      if (error) throw error;
      return reply(data);
    }
    const result = await resolutionRpc(digest(secret), op === "policy" ? "admin" : op, params);
    return reply(result);
  } catch (e) {
    const code = (e as { code?: string }).code;
    return reply(
      {},
      e instanceof SyntaxError
        ? 400
        : code === "P0002"
          ? 404
          : code === "42501"
            ? 403
            : code === "23505" || code === "40P01" || code === "40001"
              ? 409
              : code?.startsWith("23") || code?.startsWith("22")
                ? 422
                : 503,
    );
  }
}
