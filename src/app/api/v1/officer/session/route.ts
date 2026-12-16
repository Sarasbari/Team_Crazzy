import { NextResponse } from "next/server";
import {
  isValidOfficerToken,
  OFFICER_COOKIE_NAME,
  verifyOfficerAuth,
} from "@/lib/auth/officer";
import { enforceRateLimit } from "@/lib/http/guards";
import { jsonError } from "@/lib/http/responses";

export async function GET(request: Request) {
  const auth = verifyOfficerAuth(request);
  return NextResponse.json(
    {
      authenticated: auth.authorized,
      simulations: auth.authorized && process.env.NIVARAN_DEMO_SIMULATIONS === "true",
    },
    { status: 200 }
  );
}

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, "officer:session", { limit: 12, windowMs: 60000 });
  if (limited) return limited;
  let token: string | undefined;
  try {
    const body = (await request.json()) as { token?: string };
    token = body.token;
  } catch {
    return jsonError("Invalid JSON body.", 400, "INVALID_JSON");
  }

  if (!isValidOfficerToken(token)) {
    return jsonError("Invalid officer demo token.", 401, "OFFICER_UNAUTHORIZED");
  }

  const response = NextResponse.json({ authenticated: true }, { status: 200 });
  response.cookies.set(OFFICER_COOKIE_NAME, token!.trim(), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 12,
  });
  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ authenticated: false }, { status: 200 });
  response.cookies.set(OFFICER_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}
