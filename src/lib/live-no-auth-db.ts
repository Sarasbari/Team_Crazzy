import { getSupabaseAdmin } from "@/lib/db/supabase";
import {
  isLiveNoAuthRuntime,
  liveNoAuthCodes,
  liveNoAuthMembers,
  type LiveMember,
  type LiveRole,
} from "@/lib/live-portals";
import { digest } from "@/lib/auth/receipt";
import { resolutionRpc } from "@/lib/services/resolution";

let cachedMembers: { rows: LiveMember[]; expiresAt: number } | null = null;

export async function getLiveNoAuthMembers(role?: LiveRole): Promise<LiveMember[]> {
  if (!isLiveNoAuthRuntime()) return [];

  let rows: LiveMember[];
  if (cachedMembers && cachedMembers.expiresAt > Date.now()) {
    rows = cachedMembers.rows;
  } else {
    try {
      const { data, error } = await getSupabaseAdmin()
        .from("resolution_members")
        .select("id,person,role,department,district,clearance,active,valid_until,revoked_at")
        .eq("active", true)
        .is("revoked_at", null)
        .order("person", { ascending: true });
      if (error || !Array.isArray(data)) throw new Error(error?.message ?? "unavailable");
      const now = Date.now();
      rows = data
        .filter((m) => !m.valid_until || Date.parse(String(m.valid_until)) > now)
        .map((m) => ({
          id: String(m.id),
          person: String(m.person),
          role: m.role as LiveRole,
          department: m.department ? String(m.department) : null,
          district: String(m.district),
          clearance: Boolean(m.clearance),
          active: true,
        }));
      // Sort canonical pilot personas first (Mira, Dev, Lead D001, Crew D001).
      const preferred = new Set(["Mira", "Dev"]);
      rows.sort((a, b) => {
        const pa = preferred.has(a.person) ? 0 : 1;
        const pb = preferred.has(b.person) ? 0 : 1;
        if (pa !== pb) return pa - pb;
        return a.person.localeCompare(b.person);
      });
      cachedMembers = { rows, expiresAt: Date.now() + 60_000 };
    } catch {
      rows = liveNoAuthMembers().filter((m) => m.active);
    }
  }

  return role ? rows.filter((m) => m.role === role) : rows;
}

export async function createLiveNoAuthSession(
  role: LiveRole,
  scopedSession: string,
  memberId?: string
): Promise<LiveMember | null> {
  if (!isLiveNoAuthRuntime()) return null;

  const candidates = await getLiveNoAuthMembers(role);
  const picked = memberId
    ? candidates.find((m) => m.id === memberId)
    : candidates[0];
  if (!picked) return null;

  const hashedSession = digest(scopedSession);
  const localSecret = liveNoAuthCodes()[picked.id];
  if (typeof localSecret === "string" && localSecret.length >= 32) {
    try {
      await resolutionRpc(digest(localSecret), "login", {
        member: picked.id,
        session: hashedSession,
      });
      return picked;
    } catch {
      // Fall through if .env.resolution.local belongs to another project.
    }
  }

  const expires = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();
  const { error } = await getSupabaseAdmin()
    .from("resolution_sessions")
    .insert({ token: hashedSession, member: picked.id, expires });
  if (error) throw error;
  return picked;
}
