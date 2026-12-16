import crypto from "node:crypto";
import { NextResponse } from "next/server";

export const OFFICER_COOKIE_NAME = "nivaran_officer_token";

function sha256(value: string): Buffer {
  return crypto.createHash("sha256").update(value, "utf8").digest();
}

export function isValidOfficerToken(candidate: string | null | undefined): boolean {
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

export function requireOfficerAuth(request: Request): NextResponse | null {
  const result = verifyOfficerAuth(request);
  if (!result.authorized) {
    return NextResponse.json(
      {
        error: "Unauthorized: valid x-officer-token or officer session required.",
        code: "OFFICER_UNAUTHORIZED",
      },
      { status: 401 }
    );
  }
  return null;
}
