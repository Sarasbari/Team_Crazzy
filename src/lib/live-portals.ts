export const liveRoles = ["officer", "department", "worker", "admin"] as const;
export type LiveRole = (typeof liveRoles)[number];
export const liveBase = 3200;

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

// Skips the citizen's sign-in only; staff always sign in. Strictly scoped to local
// dev:live loopback ports (3200-3204) when LIVE_NO_AUTH=1.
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

