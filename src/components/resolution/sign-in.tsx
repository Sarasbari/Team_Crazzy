"use client";
import type { Copy } from "./model";

/** Why a sign-in was refused, from the status the server answered with. */
export function signInProblem(error: unknown, t: Copy): string | undefined {
  const status = error instanceof Error ? error.message : "";
  if (status === "401" || status === "422")
    return t("Wrong username or password.", "उपयोगकर्ता नाम या पासवर्ड गलत है।", "वापरकर्ता नाव किंवा पासवर्ड चुकीचा आहे.");
  if (status === "403")
    return t("This account does not belong to this desk.", "यह खाता इस कक्ष का नहीं है।", "हे खाते या कक्षाचे नाही.");
  if (status === "423")
    return t("Too many wrong tries. Try again in 15 minutes.", "बहुत बार गलत प्रयास। १५ मिनट बाद आज़माएँ।", "खूप चुकीचे प्रयत्न झाले. १५ मिनिटांनी पुन्हा प्रयत्न करा.");
  if (status === "429")
    return t("Too many sign-ins. Wait a minute.", "बहुत प्रयास हुए। एक मिनट रुकें।", "खूप प्रयत्न झाले. एक मिनिट थांबा.");
  return undefined;
}

export function SignInForm({ t, busy, submit }: {
  t: Copy;
  busy: boolean;
  submit: (username: string, password: string) => void;
}) {
  return (
    <form
      className="rv-card"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        submit(String(data.get("username") ?? ""), String(data.get("password") ?? ""));
        e.currentTarget.reset();
      }}
    >
      <label>
        {t("Username", "उपयोगकर्ता नाम", "वापरकर्ता नाव")}
        <input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={32} required />
      </label>
      <label>
        {t("Password", "पासवर्ड", "पासवर्ड")}
        <input name="password" type="password" autoComplete="current-password" maxLength={72} required />
      </label>
      <button disabled={busy} className="rv-primary">
        {t("Sign in", "प्रवेश करें", "प्रवेश करा")}
      </button>
    </form>
  );
}
