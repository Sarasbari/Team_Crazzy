"use client";

import { useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface OfficerAuthGateProps {
  onAuthenticated: () => void;
}

export function OfficerAuthGate({ onAuthenticated }: OfficerAuthGateProps) {
  const [tokenInput, setTokenInput] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  async function handleUnlockSession(e: React.FormEvent) {
    e.preventDefault();
    if (!tokenInput.trim()) return;
    setAuthSubmitting(true);
    setAuthError(null);
    try {
      const res = await fetch("/api/v1/officer/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: tokenInput.trim() }),
      });
      const data = (await res.json()) as {
        authenticated?: boolean;
        error?: string;
      };
      if (!res.ok || !data.authenticated) {
        throw new Error(data.error || "Invalid officer token.");
      }
      setTokenInput("");
      onAuthenticated();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : "Authentication failed"
      );
    } finally {
      setAuthSubmitting(false);
    }
  }

  return (
    <section className="mx-auto mt-6 max-w-md rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 civic-card-shadow">
      <div className="flex items-center gap-2.5 text-[var(--ink-primary)]">
        <div className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-[var(--bg-subtle)]">
          <KeyRound className="h-5 w-5 text-[var(--ink-primary)]" />
        </div>
        <div>
          <h1 className="text-base font-semibold">Officer Console Unlock</h1>
          <p className="text-xs text-[var(--ink-secondary)]">
            Enter your server-configured{" "}
            <code className="civic-mono">OFFICER_DEMO_TOKEN</code> to start an
            HttpOnly session.
          </p>
        </div>
      </div>

      <form onSubmit={handleUnlockSession} className="mt-4 flex flex-col gap-3">
        <Input
          type="password"
          value={tokenInput}
          onChange={(e) => setTokenInput(e.target.value)}
          placeholder="Enter officer demo token"
          aria-label="Officer demo token"
          className="min-h-11 rounded-[8px] border-[var(--border-subtle)] bg-[var(--bg-subtle)] civic-focus"
        />
        {authError && (
          <p role="alert" className="text-xs font-medium text-[var(--status-danger)]">
            {authError}
          </p>
        )}
        <Button
          type="submit"
          disabled={authSubmitting || !tokenInput.trim()}
          className="min-h-11 rounded-[8px] bg-[var(--ink-primary)] text-sm font-semibold text-[var(--bg-canvas)] whitespace-nowrap civic-navy-shadow civic-focus"
        >
          {authSubmitting ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Verifying…
            </>
          ) : (
            "Unlock Officer Console"
          )}
        </Button>
      </form>
    </section>
  );
}
