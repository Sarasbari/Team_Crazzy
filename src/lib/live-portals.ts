export const liveRoles = ["officer", "department", "worker", "admin"] as const;
export type LiveRole = (typeof liveRoles)[number];
export const liveBase = 3200;

export type LiveMember = {
  id: string;
  person: string;
  role: LiveRole;
  department: string | null;
  active: boolean;
  clearance: boolean;
  district: string;
};

export const livePortalLinks = [
  { key: "citizen", port: liveBase },
  ...liveRoles.map((key, index) => ({ key, port: liveBase + index + 1 })),
] as const;

export function isLocalLiveHost(host: string | null): boolean {
  return /^(?:127\.0\.0\.1|localhost):320[0-4]$/.test(host ?? "");
}

export function isLiveNoAuthRuntime(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.LIVE_NO_AUTH === "1" &&
    process.env.RESOLUTION_TRAINING !== "local"
  );
}

// Strictly scoped to local dev:live loopback ports (3200-3204) when LIVE_NO_AUTH=1.
// Production builds, deployed hosts, and training mode remain unaffected.
export function isLiveNoAuthEnabled(host: string | null): boolean {
  return isLiveNoAuthRuntime() && isLocalLiveHost(host);
}

// A port selects a sign-in screen, never a permission. Only local development
// has a port per desk. Deployed sites continue to use the standard entry.
export function liveRole(host: string | null, localTraining: boolean): LiveRole | undefined {
  if (localTraining || process.env.NODE_ENV === "production") return;
  const port = /^(?:127\.0\.0\.1|localhost):(320[1-4])$/.exec(host ?? "")?.[1];
  return port ? liveRoles[Number(port) - liveBase - 1] : undefined;
}

export function liveNoAuthMembers(): LiveMember[] {
  if (!isLiveNoAuthRuntime()) return [];
  try {
    const parsed = JSON.parse(process.env.RESOLUTION_MEMBERS ?? "[]");
    return Array.isArray(parsed) ? (parsed as LiveMember[]) : [];
  } catch {
    return [];
  }
}

export function liveNoAuthCodes(): Record<string, string> {
  if (!isLiveNoAuthRuntime()) return {};
  try {
    const parsed = JSON.parse(process.env.RESOLUTION_CODES ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

export function pickLiveNoAuthMember(
  role: LiveRole,
  options?: { memberId?: string | null; department?: string | null }
): LiveMember | null {
  const candidates = liveNoAuthMembers().filter((m) => m.active && m.role === role);
  if (options?.memberId) {
    return candidates.find((m) => m.id === options.memberId) ?? null;
  }
  if (options?.department) {
    const deptMatch = candidates.find((m) => m.department === options.department);
    if (deptMatch) return deptMatch;
  }
  return candidates[0] ?? null;
}
