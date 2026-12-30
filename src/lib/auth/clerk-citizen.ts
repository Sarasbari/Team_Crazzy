/**
 * Turns a Clerk Google sign-in into the citizen account the rest of the app
 * knows: a Supabase user ID, matched by the Google-verified email.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CACHE_MS = 5 * 60_000;
/** The Supabase admin API cannot search by email, so accounts are read page by page. */
const PAGE_SIZE = 1000;

export interface ClerkPerson {
  id: string;
  privateMetadata: Record<string, unknown>;
  externalAccounts: ReadonlyArray<{
    provider: string;
    emailAddress: string;
    verification: { status?: string | null } | null;
  }>;
}

export interface StoredAccount {
  id: string;
  confirmed: boolean;
}

export interface AccountStore {
  byId: (id: string) => Promise<StoredAccount | null>;
  byEmail: (email: string) => Promise<StoredAccount | null>;
  /** Null when the account could not be created, for instance because it now exists. */
  create: (email: string) => Promise<string | null>;
}

export function clerkEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && env.CLERK_SECRET_KEY) &&
    env.RESOLUTION_TRAINING !== "local" &&
    // The fixture backend used by the browser tests has its own sign-in.
    env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:38912";
}

export function googleEmail(person: ClerkPerson): string | null {
  const google = person.externalAccounts.find((account) =>
    /^(oauth_)?google$/.test(account.provider) && account.verification?.status === "verified");
  return google?.emailAddress.trim().toLowerCase() || null;
}

export async function citizenFor(
  person: ClerkPerson,
  store: AccountStore,
  remember: (citizenId: string) => Promise<void>,
): Promise<string | null> {
  const email = googleEmail(person);
  if (!email) return null;
  const known = person.privateMetadata.citizenId;
  if (typeof known === "string" && UUID_RE.test(known) && await store.byId(known)) return known;

  let existing = await store.byEmail(email);
  let id: string | null = null;
  if (!existing) {
    id = await store.create(email);
    // Another request may have created it first.
    if (!id) existing = await store.byEmail(email);
  }
  // Never hand over an account whose email was never proven.
  if (existing) id = existing.confirmed ? existing.id : null;
  if (id) await remember(id);
  return id;
}

function supabaseStore(db: SupabaseClient): AccountStore {
  return {
    async byId(id) {
      const { data } = await db.auth.admin.getUserById(id);
      return data.user ? { id: data.user.id, confirmed: !!data.user.email_confirmed_at } : null;
    },
    async byEmail(email) {
      for (let page = 1; ; page++) {
        const { data, error } = await db.auth.admin.listUsers({ page, perPage: PAGE_SIZE });
        if (error) throw error;
        const user = data.users.find((u) => u.email?.toLowerCase() === email);
        if (user) return { id: user.id, confirmed: !!user.email_confirmed_at };
        if (data.users.length < PAGE_SIZE) return null;
      }
    },
    async create(email) {
      const { data } = await db.auth.admin.createUser({ email, email_confirm: true, app_metadata: { source: "clerk" } });
      return data.user?.id ?? null;
    },
  };
}

const cache = new Map<string, { citizenId: string; until: number }>();

/** The citizen behind the request's Clerk session cookie, or null. */
export async function clerkCitizenId(db: SupabaseClient, request: Request): Promise<string | null> {
  if (!clerkEnabled()) return null;
  const { createClerkClient } = await import("@clerk/backend");
  const clerk = createClerkClient({
    secretKey: process.env.CLERK_SECRET_KEY,
    publishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
  });
  // A fresh request: the body may already be read, and Clerk must look at the cookie, not our header.
  const headers = new Headers(request.headers);
  headers.delete("authorization");
  const host = headers.get("host") ?? new URL(request.url).host;
  const state = await clerk.authenticateRequest(new Request(request.url, { headers }), {
    authorizedParties: [`https://${host}`, `http://${host}`],
  });
  const userId = state.isAuthenticated ? state.toAuth().userId : null;
  if (!userId) return null;

  const cached = cache.get(userId);
  if (cached && cached.until > Date.now()) return cached.citizenId;
  const citizenId = await citizenFor(await clerk.users.getUser(userId), supabaseStore(db), async (id) => {
    await clerk.users.updateUserMetadata(userId, { privateMetadata: { citizenId: id } });
  });
  if (citizenId) cache.set(userId, { citizenId, until: Date.now() + CACHE_MS });
  return citizenId;
}
