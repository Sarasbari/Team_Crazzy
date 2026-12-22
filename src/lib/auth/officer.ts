import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  authenticateStaff,
  STAFF_JWT_COOKIE,
  STAFF_MEMBER_COOKIE,
  type StaffAuthOptions,
  type StaffAuthOutcome,
} from "@/lib/auth/staff";

export const OFFICER_COOKIE_NAME = "nivaran_officer_token";

/**
 * Legacy demo token is strictly banned in production.
 * Only isolated non-production test harnesses / Paper City training may opt in.
 */
export function isLegacyDevTokenAllowed(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    (process.env.NIVARAN_ENABLE_TEST_DB_HOOK === "true" ||
      process.env.PAPER_DEMO === "1")
  );
}

function sha256(value: string): Buffer {
  return crypto.createHash("sha256").update(value, "utf8").digest();
}

export function isValidOfficerToken(candidate: string | null | undefined): boolean {
  if (!isLegacyDevTokenAllowed()) return false;
  const expected = process.env.OFFICER_DEMO_TOKEN?.trim();
  if (!expected || typeof candidate !== "string") return false;
  const trimmed = candidate.trim();
  if (!trimmed) return false;
  return crypto.timingSafeEqual(sha256(trimmed), sha256(expected));
}

function readCookieValue(cookieHeader: string | null, cookieName: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    if (name === cookieName) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

export interface OfficerAuthResult {
  authorized: boolean;
  actor: string;
}

export function hasStaffJwtCookie(cookieHeader: string | null): boolean {
  return Boolean(readCookieValue(cookieHeader, STAFF_JWT_COOKIE));
}

export function verifyOfficerAuth(request: Request): OfficerAuthResult {
  const headerToken = request.headers.get("x-officer-token");
  if (isValidOfficerToken(headerToken)) {
    return { authorized: true, actor: "HUMAN_OFFICER" };
  }

  const cookieToken = readCookieValue(request.headers.get("cookie"), OFFICER_COOKIE_NAME);
  if (isValidOfficerToken(cookieToken)) {
    return { authorized: true, actor: "HUMAN_OFFICER" };
  }

  return { authorized: false, actor: "ANONYMOUS" };
}

/**
 * Preferred server-side RBAC check backed by Supabase Auth + live `resolution_members`.
 * Always re-checks active status, revocation, district, department and clearance.
 */
export async function requireStaffAuth(
  request: Request,
  options: StaffAuthOptions = { allowedRoles: ["officer", "admin"] }
): Promise<StaffAuthOutcome> {
  const outcome = await authenticateStaff(request, options);
  if (outcome.ok) return outcome;

  // Allow isolated non-production test harnesses using OFFICER_DEMO_TOKEN when no JWT is sent.
  if (outcome.response.status === 401 && verifyOfficerAuth(request).authorized) {
    return {
      ok: true,
      userId: "legacy-test-harness",
      member: {
        member_id: "00000000-0000-0000-0000-000000000000",
        person: "TEST_OFFICER",
        role: "officer",
        department: null,
        district: options.district ?? "Nanded",
        clearance: true,
        can_review_appeals: false,
      },
      memberships: [],
    };
  }
  return outcome;
}

export function requireOfficerAuth(request: Request): NextResponse | null {
  const result = verifyOfficerAuth(request);
  if (!result.authorized) {
    return NextResponse.json(
      {
        error: "Unauthorized: valid staff session required.",
        code: "OFFICER_UNAUTHORIZED",
      },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }
  return null;
}

export { STAFF_JWT_COOKIE, STAFF_MEMBER_COOKIE };
