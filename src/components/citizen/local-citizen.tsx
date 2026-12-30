"use client";

import { useEffect } from "react";
import { newCitizenClient, useCitizenSession } from "./account-session";

/**
 * `npm run dev:live` only: the server already answers citizen requests without a
 * token on the local ports, so the screen skips Google sign-in too. The empty
 * token is never accepted anywhere else.
 */
export function LocalCitizen(): null {
  const { session, setSession } = useCitizenSession();

  useEffect(() => {
    if (session) return;
    let active = true;
    void newCitizenClient().then((db) => {
      if (!active) return;
      setSession({
        db, token: "", id: "local", signedAt: Date.now(), expires: Date.now() + 86_400_000,
        google: false, phone: false, local: true,
      });
    });
    return () => { active = false; };
  }, [session, setSession]);

  return null;
}
