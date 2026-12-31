"use client";
/** Clerk Google sign-in for the citizen portal, fed into the app's own citizen session. */
import { createContext, useContext, useEffect, type ReactNode } from "react";
import { ClerkProvider, useClerk, useSignIn, useSignUp, useUser } from "@clerk/nextjs";
import { CLERK_SESSION } from "@/lib/auth/clerk-session";
import { useCitizenSession } from "./account-session";

type GoogleSignIn = () => Promise<void>;

const GoogleContext = createContext<GoogleSignIn | null>(null);

/** Null where Clerk is not set up; the caller then keeps its own sign-in. */
export function useClerkGoogle(): GoogleSignIn | null {
  return useContext(GoogleContext);
}

const YEAR_MS = 365 * 86_400_000;
const WAIT_MS = 180_000;
/** The popup closes itself on success a moment before the result arrives. */
const CLOSED_GRACE_TICKS = 12;

function unlessClosed<T>(work: Promise<T>, popup: Window): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const deadline = Date.now() + WAIT_MS;
    let closedTicks = 0;
    const timer = setInterval(() => {
      if (popup.closed) closedTicks++;
      if (closedTicks > CLOSED_GRACE_TICKS || Date.now() > deadline) {
        clearInterval(timer);
        reject(Error("Sign-in was not finished"));
      }
    }, 500);
    work.then(resolve, reject).finally(() => clearInterval(timer));
  });
}

function Bridge({ children }: { children: ReactNode }) {
  const { isLoaded, user } = useUser();
  const clerk = useClerk();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const { setSession } = useCitizenSession();
  const userId = user?.id;

  function enter() {
    const person = clerk.user;
    if (!person) return;
    const google = person.externalAccounts.some((account) =>
      account.provider === "google" && account.verification?.status === "verified");
    // Only Google accounts are citizens here; the server refuses the rest too.
    if (!google) return void clerk.signOut();
    setSession((current) => current?.id === person.id ? current : {
      token: `${CLERK_SESSION}:${person.id}`,
      id: person.id,
      email: person.primaryEmailAddress?.emailAddress,
      picture: person.hasImage ? person.imageUrl : undefined,
      name: person.firstName ?? undefined,
      surname: person.lastName ?? undefined,
      google: true,
      phone: false,
      signedAt: Date.now(),
      expires: Date.now() + YEAR_MS,
      end: () => clerk.signOut(),
    });
  }

  useEffect(() => {
    if (!isLoaded) return;
    if (userId) enter();
    else setSession((current) => current?.token.startsWith(CLERK_SESSION) ? null : current);
    // Runs only when Clerk's own state changes, so signing out here is not undone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, userId]);

  const signInWithGoogle: GoogleSignIn = async () => {
    if (clerk.user) return enter();
    // A popup keeps the half-written complaint on this page.
    const popup = window.open("about:blank", "_blank", "popup,width=500,height=680");
    if (!popup) throw Error("Popup blocked");
    try {
      const page = location.origin + "/citizen/callback";
      const { error } = await unlessClosed(signIn.sso({
        popup, strategy: "oauth_google", redirectUrl: page, redirectCallbackUrl: page, oidcPrompt: "select_account",
      }), popup);
      if (error) throw error;
      if (signIn.existingSession) {
        await clerk.setActive({ session: signIn.existingSession.sessionId });
      } else if (signIn.isTransferable) {
        // First visit: the Google account becomes a new Clerk user.
        const created = await signUp.create({ transfer: true });
        if (created.error || signUp.status !== "complete") throw Error("Sign-up was not finished");
        const done = await signUp.finalize();
        if (done.error) throw done.error;
      } else {
        const done = await signIn.finalize();
        if (done.error) throw done.error;
      }
      enter();
    } finally {
      popup.close();
    }
  };

  return <GoogleContext.Provider value={signInWithGoogle}>{children}</GoogleContext.Provider>;
}

export function CitizenAuth({ clerk, children }: { clerk: boolean; children: ReactNode }) {
  if (!clerk) return children;
  return <ClerkProvider><Bridge>{children}</Bridge></ClerkProvider>;
}
