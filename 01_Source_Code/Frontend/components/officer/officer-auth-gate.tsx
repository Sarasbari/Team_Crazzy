"use client";

import { useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@supabase/supabase-js";

interface MembershipOption {
  member_id: string;
  person: string;
  role: string;
  department: string | null;
  district: string;
}

interface OfficerAuthGateProps {
  onAuthenticated: () => void;
}

function getBrowserSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function OfficerAuthGate({ onAuthenticated }: OfficerAuthGateProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pendingJwt, setPendingJwt] = useState<string | null>(null);
  const [memberships, setMemberships] = useState<MembershipOption[]>([]);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  async function exchangeSession(accessToken: string, memberId?: string) {
    const res = await fetch("/api/v1/officer/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ access_token: accessToken, member_id: memberId }),
    });
    const data = (await res.json()) as {
      authenticated?: boolean;
      memberships?: MembershipOption[];
      code?: string;
      error?: string;
    };
    if (!res.ok || !data.authenticated) {
      if (data.code === "STAFF_MEMBERSHIP_REQUIRED" && Array.isArray(data.memberships)) {
        setPendingJwt(accessToken);
        setMemberships(data.memberships);
        return;
      }
      throw new Error(data.error || "Staff authorization failed.");
    }
    setPassword("");
    setPendingJwt(null);
    onAuthenticated();
  }

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setAuthSubmitting(true);
    setAuthError(null);
    try {
      const supabase = getBrowserSupabase();
      if (!supabase) throw new Error("Staff sign-in is not configured on this deployment.");
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error || !data.session?.access_token) {
        throw new Error(error?.message || "Invalid email or password.");
      }
      await exchangeSession(data.session.access_token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handlePickMembership(memberId: string) {
    if (!pendingJwt) return;
    setAuthSubmitting(true);
    setAuthError(null);
    try {
      await exchangeSession(pendingJwt, memberId);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Membership selection failed");
    } finally {
      setAuthSubmitting(false);
    }
  }

  return (
    <section className="mx-auto mt-6 max-w-md rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 civic-card-shadow">
      <div className="flex items-center gap-2.5 text-[var(--ink-primary)]">
        <div className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-[var(--bg-subtle)]">
          <ShieldCheck className="h-5 w-5 text-[var(--ink-primary)]" />
        </div>
        <div>
          <h1 className="text-base font-semibold">Staff Console Sign-In</h1>
          <p className="text-xs text-[var(--ink-secondary)]">
            Sign in with your verified district staff account. Access is checked
            live against active memberships on every action.
          </p>
        </div>
      </div>

      {memberships.length > 0 && pendingJwt ? (
        <div className="mt-4 flex flex-col gap-2">
          <p className="text-xs font-medium text-[var(--ink-secondary)]">
            Select active membership:
          </p>
          {memberships.map((m) => (
            <Button
              key={m.member_id}
              type="button"
              disabled={authSubmitting}
              onClick={() => handlePickMembership(m.member_id)}
              className="min-h-11 justify-start rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-left text-xs font-medium text-[var(--ink-primary)]"
            >
              {m.person} · {m.role} · {m.district}
              {m.department ? ` (${m.department})` : ""}
            </Button>
          ))}
        </div>
      ) : (
        <form onSubmit={handleSignIn} className="mt-4 flex flex-col gap-3">
          <Input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="staff@nanded.gov.in"
            aria-label="Staff email"
            autoComplete="username"
            className="min-h-11 rounded-[8px] border-[var(--border-subtle)] bg-[var(--bg-subtle)] civic-focus"
          />
          <Input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            aria-label="Password"
            autoComplete="current-password"
            className="min-h-11 rounded-[8px] border-[var(--border-subtle)] bg-[var(--bg-subtle)] civic-focus"
          />
          {authError && (
            <p role="alert" className="text-xs font-medium text-[var(--status-danger)]">
              {authError}
            </p>
          )}
          <Button
            type="submit"
            disabled={authSubmitting || !email.trim() || !password}
            className="min-h-11 rounded-[8px] bg-[var(--ink-primary)] text-sm font-semibold text-[var(--bg-canvas)] whitespace-nowrap civic-navy-shadow civic-focus"
          >
            {authSubmitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Verifying…
              </>
            ) : (
              "Sign In"
            )}
          </Button>
        </form>
      )}
    </section>
  );
}
