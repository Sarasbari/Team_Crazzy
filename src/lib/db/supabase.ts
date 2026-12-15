import { createClient, type SupabaseClient } from "@supabase/supabase-js";

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

let cachedAdminClient: SupabaseClient | null = null;
let cachedPublicClient: SupabaseClient | null = null;
let testAdminOverride: SupabaseClient | null = null;

/**
 * Allows automated verification tests to inject an in-memory Supabase stub
 * only when NIVARAN_ENABLE_TEST_DB_HOOK === "true".
 */
export function setSupabaseAdminForTest(client: SupabaseClient | null): void {
  if (process.env.NIVARAN_ENABLE_TEST_DB_HOOK !== "true") {
    throw new Error("Test DB hook requires NIVARAN_ENABLE_TEST_DB_HOOK=true");
  }
  testAdminOverride = client;
}

/**
 * Server-only Supabase client using SUPABASE_SERVICE_ROLE_KEY.
 * Never import this file into Client Components or expose the service role key.
 */
export function getSupabaseAdmin(): SupabaseClient {
  if (typeof window !== "undefined") {
    throw new Error("getSupabaseAdmin() must only run on the server.");
  }
  if (testAdminOverride && process.env.NIVARAN_ENABLE_TEST_DB_HOOK === "true") {
    return testAdminOverride;
  }
  if (!cachedAdminClient) {
    cachedAdminClient = createClient(
      requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
      requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      }
    );
  }
  return cachedAdminClient;
}

export function getSupabasePublic(): SupabaseClient {
  if (!cachedPublicClient) {
    cachedPublicClient = createClient(
      requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
      requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      }
    );
  }
  return cachedPublicClient;
}
