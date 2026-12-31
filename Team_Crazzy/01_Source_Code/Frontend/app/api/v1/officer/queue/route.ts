import { NextResponse } from "next/server";
import { requireOfficerAuth } from "@/lib/auth/officer";
import { jsonError } from "@/lib/http/responses";
import { officerQueueQuerySchema } from "@/lib/schemas";
import { getOfficerQueue } from "@/lib/services/officer-queue";

export async function GET(request: Request) {
  const authError = await requireOfficerAuth(request);
  if (authError) return authError;

  const url = new URL(request.url);
  const parsedQuery = officerQueueQuerySchema.safeParse({
    filter: url.searchParams.get("filter") ?? undefined,
    taluka: url.searchParams.get("taluka") ?? undefined,
    search: url.searchParams.get("search") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
    offset: url.searchParams.get("offset") ?? undefined,
    cursor: url.searchParams.get("cursor") ?? undefined,
  });

  if (!parsedQuery.success) {
    return jsonError(
      parsedQuery.error.issues.map((i) => i.message).join("; "),
      400,
      "VALIDATION_ERROR"
    );
  }

  try {
    const result = await getOfficerQueue(
      parsedQuery.data,
      url.searchParams.get("overview") === "1",
      url.searchParams.get("exact") === "1",
      url.searchParams.get("total") === "1"
    );
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Officer queue query failed";
    if (msg === "INVALID_CURSOR") {
      return jsonError("Invalid or stale queue cursor.", 400, "INVALID_CURSOR");
    }
    return jsonError(msg, 500, "DB_ERROR");
  }
}
