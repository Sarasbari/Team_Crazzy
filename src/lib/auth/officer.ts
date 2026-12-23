import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  authenticateStaff,
  extractSelectedMemberId,
  STAFF_JWT_COOKIE,
  STAFF_MEMBER_COOKIE,
  type StaffAuthOptions,
  type StaffAuthOutcome,
  type StaffMembership,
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

function legacyDeny(code: string, message: string): StaffAuthOutcome {
  return {
    ok: false,
    response: NextResponse.json(
      { error: message, code },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    ),
  };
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
    const member: StaffMembership = {
      member_id: "00000000-0000-0000-0000-000000000000",
      person: "TEST_OFFICER",
      role: "officer",
      department: null,
      district: "Nanded",
      clearance: true,
      can_review_appeals: false,
    };
    const selectedMemberId = extractSelectedMemberId(request, options.memberId);
    if (selectedMemberId && selectedMemberId !== member.member_id) {
      return legacyDeny("STAFF_MEMBERSHIP_REVOKED", "Selected membership is inactive or revoked.");
    }
    if (options.allowedRoles && !options.allowedRoles.includes(member.role)) {
      return legacyDeny("STAFF_ROLE_DENIED", "Your role is not authorized for this action.");
    }
    if (
      options.district &&
      member.district.toLowerCase() !== options.district.toLowerCase()
    ) {
      return legacyDeny("STAFF_DISTRICT_DENIED", "Cross-district access is forbidden.");
    }
    if (
      options.department &&
      member.role !== "admin" &&
      member.role !== "officer" &&
      member.department !== options.department
    ) {
      return legacyDeny("STAFF_DEPARTMENT_DENIED", "Cross-department access is forbidden.");
    }
    if (options.requireClearance && !member.clearance) {
      return legacyDeny("STAFF_CLEARANCE_REQUIRED", "Sensitive-case clearance required.");
    }
    if (options.requireAppeals && !member.can_review_appeals) {
      return legacyDeny(
        "STAFF_APPEAL_AUTHORITY_REQUIRED",
        "Senior Nodal Officer appeal clearance required."
      );
    }
    return {
      ok: true,
      userId: "legacy-test-harness",
      member,
      memberships: [],
    };
  }
  return outcome;
}

/**
 * Boolean helper for routes that can fall back to another credential (for
 * example a citizen receipt) when the caller is not verified staff.
 */
export async function isVerifiedStaff(
  request: Request,
  options: StaffAuthOptions = { allowedRoles: ["officer", "admin"] }
): Promise<boolean> {
  const outcome = await requireStaffAuth(request, options);
  return outcome.ok;
}

export async function requireOfficerAuth(
  request: Request,
  options: StaffAuthOptions = { allowedRoles: ["officer", "admin"] }
): Promise<NextResponse | null> {
  const outcome = await requireStaffAuth(request, options);
  return outcome.ok ? null : outcome.response;
}

export { STAFF_JWT_COOKIE, STAFF_MEMBER_COOKIE };
