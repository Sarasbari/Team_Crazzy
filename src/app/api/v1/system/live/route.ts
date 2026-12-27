import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Process liveness probe (no database or external network checks).
 * Use for Kubernetes liveness and ALB target health so a transient
 * database outage does not trigger pod restart storms.
 */
export async function GET() {
  return NextResponse.json(
    {
      status: "ok",
      timestamp: new Date().toISOString(),
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
