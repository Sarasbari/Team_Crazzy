import type { SupabaseClient } from "@supabase/supabase-js";

export async function citizenId(db: SupabaseClient, request: Request) {
  const token = /^Bearer ([^\s]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return null;
  const { data: { user }, error } = await db.auth.getUser(token);
  if (error || !user || user.is_anonymous) return null;
  const google = user.email_confirmed_at && user.identities?.some(identity =>
    identity.provider === "google" && identity.identity_data?.email_verified === true);
  return (user.phone_confirmed_at && user.phone) || google ? user.id : null;
}
