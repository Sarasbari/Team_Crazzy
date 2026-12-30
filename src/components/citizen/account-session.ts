"use client";

import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

const MAX_TIMEOUT_MS = 2_147_483_647;

export async function newCitizenClient(): Promise<SupabaseClient> {
  // Keep @supabase/supabase-js out of the initial guest bundle until sign-in is requested.
  const { createClient } = await import("@supabase/supabase-js");
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        flowType: "pkce",
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: "nivaran-citizen",
      },
    }
  );
}

// Keep the verifier and any in-progress complaint in the original tab.
export async function googleLogin(db: SupabaseClient, linkTo?: string) {
  const popup = window.open("about:blank", "_blank", "popup,width=500,height=680");
  if (!popup) throw Error();
  try {
    const options = {
      provider: "google" as const,
      options: {
        redirectTo: location.origin + "/citizen/callback",
        skipBrowserRedirect: true,
        queryParams: { prompt: "select_account" },
      },
    };
    const { data, error } = linkTo
      ? await db.auth.linkIdentity(options)
      : await db.auth.signInWithOAuth(options);
    if (error || !data.url) throw Error();
    const code = await new Promise<string>((resolve, reject) => {
      function finish(code?: string) {
        clearInterval(check);
        window.removeEventListener("message", receive);
        if (code) resolve(code);
        else reject(Error());
      }
      function receive(event: MessageEvent) {
        if (
          event.origin === location.origin &&
          event.source === popup &&
          event.data?.type === "citizen-google"
        )
          finish(event.data.code);
      }
      const deadline = Date.now() + 180000;
      const check = setInterval(() => {
        if (popup.closed || Date.now() > deadline) finish();
      }, 500);
      window.addEventListener("message", receive);
      popup.location.replace(data.url);
    });
    const result = await db.auth.exchangeCodeForSession(code);
    if (result.error || !result.data.session) throw Error();
    if (linkTo && result.data.session.user.id !== linkTo) {
      await db.auth.signOut({ scope: "local" });
      throw Error();
    }
    return result.data.session;
  } finally {
    popup.close();
  }
}

export type CitizenSession = {
  picture?: string;
  /** Names from Google, used to pre-fill an empty profile. */
  name?: string;
  surname?: string;
  /** Present for a Supabase sign-in; Clerk sessions bring `end` instead. */
  db?: SupabaseClient;
  end?: () => Promise<void>;
  token: string;
  expires: number;
  id: string;
  email?: string;
  signedAt: number;
  google: boolean;
  phone: boolean;
  /** Local no-login mode: there is no account to link or manage. */
  local?: boolean;
};

export type SessionPhase = "signed_out" | "signed_in" | "associated" | "separate";

function useCitizenSessionStore() {
  const [session, setSession] = useState<CitizenSession | null>(null);
  const [autoSave, setAutoSave] = useState(true);
  const [outcome, setOutcome] = useState<"saved" | "separate" | null>(null);

  useEffect(() => {
    if (!session) return;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const remaining = Math.max(0, session.expires - Date.now());
      // Avoid 32-bit signed int overflow firing immediately for >24.8d expiries.
      if (remaining > MAX_TIMEOUT_MS) {
        timer = setTimeout(schedule, MAX_TIMEOUT_MS);
      } else {
        timer = setTimeout(() => setSession(null), remaining);
      }
    };
    schedule();
    return () => clearTimeout(timer);
  }, [session]);

  function signOut() {
    if (session) void (session.end ? session.end() : session.db?.auth.signOut({ scope: "local" }));
    setSession(null);
    setAutoSave(true);
    setOutcome(null);
  }

  async function associate(id: string, secret: string) {
    if (!session || !autoSave || !secret || Date.now() >= session.expires) return;
    try {
      const result = await fetch("/api/v1/citizen/cases", {
        method: "POST",
        signal: AbortSignal.timeout(6000),
        headers: {
          authorization: "Bearer " + session.token,
          "x-grievance-id": id,
          "x-receipt-token": secret,
        },
      });
      setOutcome(result.ok ? "saved" : "separate");
    } catch {
      setOutcome("separate");
    }
  }

  const phase: SessionPhase = !session
    ? "signed_out"
    : outcome === "saved"
      ? "associated"
      : outcome === "separate"
        ? "separate"
        : "signed_in";

  return {
    phase,
    session,
    setSession,
    autoSave,
    setAutoSave,
    outcome,
    setOutcome,
    signOut,
    associate,
  };
}

export type Account = ReturnType<typeof useCitizenSessionStore>;

const CitizenSessionContext = createContext<Account | null>(null);

// Keeps in-memory citizen auth alive across Next.js App Router navigations (/ <-> /my-cases).
export function CitizenSessionProvider({ children }: { children: ReactNode }) {
  const value = useCitizenSessionStore();
  return createElement(CitizenSessionContext.Provider, { value }, children);
}

export function useCitizenSession(): Account {
  const shared = useContext(CitizenSessionContext);
  const local = useCitizenSessionStore();
  return shared ?? local;
}
