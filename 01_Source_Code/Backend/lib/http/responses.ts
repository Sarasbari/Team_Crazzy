import { NextResponse } from "next/server";

export function normalizeGrievanceIdParam(raw: string): string {
  const trimmed = decodeURIComponent(raw).trim().toUpperCase();
  if (/^GRV-\d{5,}$/.test(trimmed)) return trimmed;
  const match = /^(?:GRV[\s-]*)?(\d{1,6})$/.exec(trimmed);
  if (match && match[1]) {
    return `GRV-${match[1].padStart(5, "0")}`;
  }
  return trimmed;
}

export function jsonError(
  message: string,
  status: number,
  code?: string,
  details?: unknown
): NextResponse {
  return NextResponse.json(
    {
      error: message,
      ...(code ? { code } : {}),
      ...(details !== undefined ? { details } : {}),
    },
    { status }
  );
}
