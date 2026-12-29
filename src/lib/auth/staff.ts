import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import {
  isLiveNoAuthEnabled,
  liveNoAuthMembers,
  liveRole,
  type LiveMember,
} from "@/lib/live-portals";

/**
 * Canonical staff authorization backed by Supabase Auth + live `resolution_members`.
 *
 * - No parallel `staff_roles` table and no `dept_lead` role (preserves officer,
 *   department, worker, admin).
 * - Never trusts stale JWT role claims; every protected request queries
 *   `resolve_staff_memberships(auth_user_id, selected_member_id)` live.
 * - Distinct HTTP codes: 401 (unauthenticated), 403 (authenticated, missing or
 *   out-of-scope/revoked membership), 503 (auth verification unavailable).
 */

export type StaffRole = "officer" | "department" | "worker" | "admin";

export const STAFF_JWT_COOKIE = "nivaran_staff_jwt";
export const STAFF_MEMBER_COOKIE = "nivaran_member_id";

export interface StaffMembership {
  member_id: string;
  person: string;
  role: StaffRole;
  department: string | null;
  district: string;
  clearance: boolean;
  can_review_appeals: boolean;
}

export interface StaffAuthOptions {
  allowedRoles?: readonly StaffRole[];
  district?: string;
  department?: string;
  requireClearance?: boolean;
  requireAppeals?: boolean;
  memberId?: string | null;
}

export type StaffAuthOutcome =
  | { ok: true; userId: string; member: StaffMembership; memberships: StaffMembership[] }
  | { ok: false; response: NextResponse };

function readCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    if (part.slice(0, idx).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(idx + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

export function extractBearerJwt(request: Request): string | null {
  const authHeader = request.headers.get("authorization");
  const match = /^Bearer\s+([^\s]+)$/i.exec(authHeader ?? "");
  if (match?.[1]) return match[1];
  return readCookie(request.headers.get("cookie"), STAFF_JWT_COOKIE);
}

export function extractSelectedMemberId(request: Request, explicit?: string | null): string | null {
  if (explicit && /^[0-9a-f-]{36}$/i.test(explicit)) return explicit;
  const header = request.headers.get("x-staff-member-id")?.trim();
  if (header && /^[0-9a-f-]{36}$/i.test(header)) return header;
  const cookie = readCookie(request.headers.get("cookie"), STAFF_MEMBER_COOKIE);
  if (cookie && /^[0-9a-f-]{36}$/i.test(cookie)) return cookie;
  return null;
}

function deny(
  status: 401 | 403 | 503,
  code: string,
  message: string,
  extra?: Record<string, unknown>
): StaffAuthOutcome {
  return {
    ok: false,
    response: NextResponse.json(
      { error: message, code, ...(extra ?? {}) },
      { status, headers: { "Cache-Control": "no-store" } }
    ),
  };
}

function checkStaffPolicy(
  selected: StaffMembership,
  options: StaffAuthOptions
): StaffAuthOutcome | null {
  if (options.allowedRoles && !options.allowedRoles.includes(selected.role)) {
    return deny(403, "STAFF_ROLE_DENIED", "Your role is not authorized for this action.");
  }
  if (
    options.district &&
    selected.district.toLowerCase() !== options.district.toLowerCase()
  ) {
    return deny(403, "STAFF_DISTRICT_DENIED", "Cross-district access is forbidden.");
  }
  if (options.department && selected.role !== "admin" && selected.role !== "officer") {
    if (!selected.department || selected.department !== options.department) {
      return deny(403, "STAFF_DEPARTMENT_DENIED", "Cross-department access is forbidden.");
    }
  }
  if (options.requireClearance && !selected.clearance) {
    return deny(403, "STAFF_CLEARANCE_REQUIRED", "Sensitive-case clearance required.");
  }
  if (options.requireAppeals && !selected.can_review_appeals) {
    return deny(403, "STAFF_APPEAL_AUTHORITY_REQUIRED", "Senior Nodal Officer appeal clearance required.");
  }
  return null;
}

function toStaffMembership(m: ReturnType<typeof liveNoAuthMembers>[number]): StaffMembership {
  return {
    member_id: m.id,
    person: m.person,
    role: m.role,
    department: m.department,
    district: m.district,
    clearance: m.clearance,
    can_review_appeals: m.role === "officer" || m.role === "admin",
  };
}

async function resolveLiveNoAuthStaff(
  request: Request,
  options: StaffAuthOptions,
  dbClient?: SupabaseClient
): Promise<StaffAuthOutcome | null> {
  const host = request.headers.get("host");
  if (!isLiveNoAuthEnabled(host)) return null;

  const portRole = liveRole(host, false);
  const selectedMemberId = extractSelectedMemberId(request, options.memberId);
  let all: LiveMember[] = [];
  if (!dbClient) {
    try {
      const { getLiveNoAuthMembers } = await import("@/lib/live-no-auth-db");
      all = await getLiveNoAuthMembers();
    } catch {
      all = liveNoAuthMembers().filter((m) => m.active);
    }
  } else {
    all = liveNoAuthMembers().filter((m) => m.active);
  }
  if (all.length === 0) return null;

  const candidateRoles: StaffRole[] = portRole
    ? [portRole]
    : options.allowedRoles?.length
      ? [...options.allowedRoles]
      : ["officer", "admin", "department", "worker"];

  let picked: LiveMember | undefined;
  for (const r of candidateRoles) {
    const matches = all.filter((m) => m.active && m.role === r);
    if (selectedMemberId) {
      picked = matches.find((m) => m.id === selectedMemberId);
      if (picked) break;
    } else if (options.department) {
      picked = matches.find((m) => m.department === options.department) ?? matches[0];
      if (picked) break;
    } else if (matches[0]) {
      picked = matches[0];
      break;
    }
  }
  if (!picked && portRole) {
    picked = all.find((m) => m.active && m.role === portRole);
  }
  if (!picked) {
    return deny(403, "STAFF_ROLE_DENIED", "No local live member matches this role.");
  }

  const member = toStaffMembership(picked);
  const policyError = checkStaffPolicy(member, options);
  if (policyError) return policyError;

  const memberships = all
    .filter((m) => !portRole || m.role === portRole)
    .map(toStaffMembership);
  return { ok: true, userId: "live-no-auth", member, memberships };
}

export async function authenticateStaff(
  request: Request,
  options: StaffAuthOptions = {},
  dbClient?: SupabaseClient
): Promise<StaffAuthOutcome> {
  const jwt = extractBearerJwt(request);
  if (!jwt) {
    const localBypass = await resolveLiveNoAuthStaff(request, options, dbClient);
    if (localBypass) return localBypass;
    return deny(401, "STAFF_UNAUTHENTICATED", "Sign in with a verified staff account.");
  }

  const supabase = dbClient ?? getSupabaseAdmin();
  const { data: userData, error: userErr } = await supabase.auth.getUser(jwt);
  if (userErr || !userData?.user || userData.user.is_anonymous) {
    return deny(401, "STAFF_INVALID_SESSION", "Staff session is invalid or expired.");
  }

  const userId = userData.user.id;
  const selectedMemberId = extractSelectedMemberId(request, options.memberId);

  const { data: rows, error: memberErr } = await supabase.rpc("resolve_staff_memberships", {
    p_auth_user_id: userId,
    p_member_id: null,
  });

  if (memberErr) {
    return deny(503, "STAFF_MEMBERSHIP_UNAVAILABLE", "Could not verify staff membership.");
  }

  const memberships = (Array.isArray(rows) ? rows : []) as StaffMembership[];
  if (memberships.length === 0) {
    return deny(403, "STAFF_NO_ACTIVE_MEMBERSHIP", "No active staff membership found.");
  }

  let selected: StaffMembership | undefined;
  if (selectedMemberId) {
    selected = memberships.find((m) => m.member_id === selectedMemberId);
    if (!selected) {
      return deny(403, "STAFF_MEMBERSHIP_REVOKED", "Selected membership is inactive or revoked.");
    }
  } else if (memberships.length === 1) {
    selected = memberships[0];
  } else if (options.allowedRoles) {
    const matching = memberships.filter((m) => options.allowedRoles!.includes(m.role));
    if (matching.length === 1) {
      selected = matching[0];
    } else if (matching.length === 0) {
      return deny(403, "STAFF_ROLE_DENIED", "Your role is not authorized for this action.");
    } else {
      return deny(403, "STAFF_MEMBERSHIP_REQUIRED", "Select which active membership to use.", {
        memberships: matching,
      });
    }
  } else {
    return deny(403, "STAFF_MEMBERSHIP_REQUIRED", "Select which active membership to use.", {
      memberships,
    });
  }

  if (!selected) {
    return deny(403, "STAFF_ROLE_DENIED", "Access denied.");
  }

  const policyError = checkStaffPolicy(selected, options);
  if (policyError) return policyError;

  return { ok: true, userId, member: selected, memberships };
}

export function isIsolatedNonProdTraining(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.PAPER_DEMO === "1"
  );
}
