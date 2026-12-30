import type { SupabaseClient } from "@supabase/supabase-js";
import { clerkCitizenId, clerkEnabled } from "@/lib/auth/clerk-citizen";
import { CLERK_SESSION } from "@/lib/auth/clerk-session";
import { isLiveNoAuthEnabled } from "@/lib/live-portals";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let cachedLiveCitizen: { id: string; expiresAt: number } | null = null;

async function resolveLiveNoAuthCitizenId(db: SupabaseClient): Promise<string | null> {
  const configured = process.env.LIVE_NO_AUTH_CITIZEN_ID?.trim();
  if (configured && UUID_RE.test(configured)) return configured;

  if (cachedLiveCitizen && cachedLiveCitizen.expiresAt > Date.now()) {
    return cachedLiveCitizen.id;
  }

  const { data, error } = await db.auth.admin.listUsers({ page: 1, perPage: 20 });
  if (error || !data?.users?.length) return null;

  const nonAnon = data.users.filter((u) => !u.is_anonymous);
  const verified = nonAnon.find(
    (u) =>
      (u.phone_confirmed_at && u.phone) ||
      (u.email_confirmed_at &&
        u.identities?.some(
          (i) => i.provider === "google" && i.identity_data?.email_verified === true
        ))
  );
  const chosen = verified ?? nonAnon[0] ?? null;
  if (!chosen) return null;

  cachedLiveCitizen = { id: chosen.id, expiresAt: Date.now() + 5 * 60_000 };
  return chosen.id;
}

export async function citizenId(db: SupabaseClient, request: Request) {
  const token = /^Bearer ([^\s]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) {
    // With Clerk set up, local ports ask for a real sign-in like everywhere else.
    if (!clerkEnabled() && isLiveNoAuthEnabled(request.headers.get("host"))) {
      return resolveLiveNoAuthCitizenId(db);
    }
    return null;
  }
  // The suffix only keeps the browser's caches apart per person; the cookie says who it is.
  if (token === CLERK_SESSION || token.startsWith(CLERK_SESSION + ":")) return clerkCitizenId(db, request);
  const { data: { user }, error } = await db.auth.getUser(token);
  if (error || !user || user.is_anonymous) return null;
  const google = user.email_confirmed_at && user.identities?.some(identity =>
    identity.provider === "google" && identity.identity_data?.email_verified === true);
  return (user.phone_confirmed_at && user.phone) || google ? user.id : null;
}
