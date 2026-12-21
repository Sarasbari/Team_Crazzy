import { useEffect, useState } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export function newCitizenClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { flowType: "pkce", persistSession: false, autoRefreshToken: false,
      detectSessionInUrl: false, storageKey: "nivaran-citizen" },
  });
}

// Keep the verifier and any in-progress complaint in the original tab.
export async function googleLogin(db: SupabaseClient, linkTo?: string) {
  const popup = window.open("about:blank", "_blank", "popup,width=500,height=680");
  if (!popup) throw Error();
  try {
    const options = {
      provider: "google" as const, options: { redirectTo: location.origin + "/citizen/callback",
        skipBrowserRedirect: true, queryParams: { prompt: "select_account" } },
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
        if (event.origin === location.origin && event.source === popup && event.data?.type === "citizen-google")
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
  picture?:string; db: SupabaseClient; token: string; expires: number; id: string;
  email?: string; signedAt: number; google: boolean; phone: boolean;
};

export function useCitizenSession() {
  const [session, setSession] = useState<CitizenSession | null>(null);
  const [autoSave, setAutoSave] = useState(true);
  const [outcome, setOutcome] = useState<"saved" | "separate" | null>(null);

  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(() => setSession(null), Math.max(0, session.expires - Date.now()));
    return () => clearTimeout(timer);
  }, [session]);

  function signOut() {
    if (session) void session.db.auth.signOut({ scope: "local" });
    setSession(null);
    setAutoSave(true);
    setOutcome(null);
  }

  async function associate(id: string, secret: string) {
    if (!session || !autoSave || !secret || Date.now() >= session.expires) return;
    try {
      const result = await fetch("/api/v1/citizen/cases", {
        method: "POST", signal: AbortSignal.timeout(6000),
        headers: { authorization: "Bearer " + session.token, "x-grievance-id": id, "x-receipt-token": secret },
      });
      setOutcome(result.ok ? "saved" : "separate");
    } catch {
      setOutcome("separate");
    }
  }

  return { session, setSession, autoSave, setAutoSave, outcome, setOutcome, signOut, associate };
}

export type Account = ReturnType<typeof useCitizenSession>;
