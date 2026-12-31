import { NextResponse } from "next/server";
import {
  isLegacyDevTokenAllowed,
  isValidOfficerToken,
  OFFICER_COOKIE_NAME,
  STAFF_JWT_COOKIE,
  STAFF_MEMBER_COOKIE,
  verifyOfficerAuth,
} from "@/lib/auth/officer";
import { authenticateStaff } from "@/lib/auth/staff";
import {
  applyRateLimitHeaders,
  enforceDistributedRateLimitDecision,
  ROUTE_RATE_BUDGETS,
} from "@/lib/http/rate-limit-redis";
import { jsonError } from "@/lib/http/responses";

const ALLOWED_STAFF_ROLES = ["officer", "department", "worker", "admin"] as const;

export async function GET(request: Request) {
  const outcome = await authenticateStaff(request, { allowedRoles: ALLOWED_STAFF_ROLES });
  if (outcome.ok) {
    return NextResponse.json(
      {
        authenticated: true,
        member: outcome.member,
        memberships: outcome.memberships,
        simulations:
          outcome.member.role === "admin" && process.env.NIVARAN_DEMO_SIMULATIONS === "true",
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const auth = verifyOfficerAuth(request);
  return NextResponse.json(
    {
      authenticated: auth.authorized,
      simulations: auth.authorized && process.env.NIVARAN_DEMO_SIMULATIONS === "true",
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  const limit = await enforceDistributedRateLimitDecision(
    request,
    "officer:session",
    ROUTE_RATE_BUDGETS["officer:session"]
  );
  if (limit.response) return limit.response;

  let body: { access_token?: string; member_id?: string; token?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonError("Invalid JSON body.", 400, "INVALID_JSON");
  }

  // Primary path: verified Supabase Auth JWT + live resolution_members check.
  if (typeof body.access_token === "string" && body.access_token.trim().length > 0) {
    const req = new Request(request.url, {
      headers: {
        authorization: `Bearer ${body.access_token.trim()}`,
        ...(body.member_id ? { "x-staff-member-id": body.member_id } : {}),
      },
    });
    const outcome = await authenticateStaff(req, {
      allowedRoles: ALLOWED_STAFF_ROLES,
      memberId: body.member_id ?? null,
    });
    if (!outcome.ok) return outcome.response;

    const response = applyRateLimitHeaders(
      NextResponse.json(
        {
          authenticated: true,
          member: outcome.member,
          memberships: outcome.memberships,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      ),
      limit
    );
    const cookieOpts = {
      httpOnly: true,
      sameSite: "lax" as const,
      path: "/",
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 8,
    };
    response.cookies.set(STAFF_JWT_COOKIE, body.access_token.trim(), cookieOpts);
    response.cookies.set(STAFF_MEMBER_COOKIE, outcome.member.member_id, cookieOpts);
    response.cookies.set(OFFICER_COOKIE_NAME, "", { ...cookieOpts, maxAge: 0 });
    return response;
  }

  // Legacy demo token is disabled in production and live deployments.
  if (!isLegacyDevTokenAllowed() || !isValidOfficerToken(body.token)) {
    return jsonError(
      "Staff sign-in requires a verified Supabase Auth session.",
      401,
      "OFFICER_UNAUTHORIZED"
    );
  }

  const response = applyRateLimitHeaders(
    NextResponse.json({ authenticated: true }, { status: 200 }),
    limit
  );
  response.cookies.set(OFFICER_COOKIE_NAME, body.token!.trim(), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: false,
    maxAge: 60 * 60 * 12,
  });
  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ authenticated: false }, { status: 200 });
  const clear = {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 0,
  };
  response.cookies.set(OFFICER_COOKIE_NAME, "", clear);
  response.cookies.set(STAFF_JWT_COOKIE, "", clear);
  response.cookies.set(STAFF_MEMBER_COOKIE, "", clear);
  return response;
}
