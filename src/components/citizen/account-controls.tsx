"use client";

import { useState } from "react";
import type { Session } from "@supabase/supabase-js";
import type { Copy } from "@/components/resolution/model";
import { googleLogin, type CitizenSession } from "./account-session";

type Props = { session: CitizenSession; t: Copy; linked: (result: Session) => void };

export function AccountControls({ session, t, linked }: Props) {
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [number, setNumber] = useState("");
  const { db, id } = session;
  // Phone sign-in remains only for the browser tests' fixture backend.
  const phoneEnabled=process.env.NEXT_PUBLIC_SUPABASE_URL==="http://127.0.0.1:38912";
  // Linking and device controls belong to Supabase sign-ins.
  if (!db) return null;

  async function update(action: () => Promise<void>) {
    if (busy) return;
    if (Date.now() - session.signedAt > 300000) {
      setNotice(t("Sign out and sign in again to confirm this change.", "फिर से साइन इन करें।", "पुन्हा साइन इन करा."));
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      await action();
    } catch {
      setNotice(t("Change not confirmed. Check the code or provider. Existing accounts cannot be merged.",
        "कोड या सेवा जाँचें। पुराने खाते नहीं जोड़े जा सकते।", "कोड किंवा सेवा तपासा. जुनी खाती एकत्र करता येत नाहीत."));
    } finally {
      setBusy(false);
    }
  }

  return <details>
    <summary>{t("Sign-in methods and devices","साइन इन और डिवाइस","साइन इन आणि उपकरणे")}</summary>
    {(!session.google||phoneEnabled)&&<p>{t("Add a second way to recover access. Use a number or Google account you control.",
      "खाता वापस पाने के लिए अपना दूसरा माध्यम जोड़ें।", "खाते परत मिळवण्यासाठी दुसरा पर्याय जोडा.")}</p>}
    {session.google ? <p>Google ✓</p> : <button type="button" disabled={busy} onClick={() => void update(async () => {
      const result = await googleLogin(db, id);
      if (!result.user.identities?.some(i => i.provider === "google")) throw Error();
      linked(result);
    })}>{t("Link Google","Google जोड़ें","Google जोडा")}</button>}
    {session.phone ? <p>{t("Phone verified","फ़ोन सत्यापित","फोन पडताळला")} ✓</p> :
      phoneEnabled&&<form key={number} onSubmit={e => {
        e.preventDefault();
        const value = String(new FormData(e.currentTarget).get("value"));
        void update(async () => {
          if (!number) {
            const phone = "+91" + value;
            const { error } = await db.auth.updateUser({ phone });
            if (error) throw error;
            setNumber(phone);
          } else {
            const { data, error } = await db.auth.verifyOtp({ phone: number, token: value, type: "phone_change" });
            if (error || !data.session || data.session.user.id !== id || !data.session.user.phone_confirmed_at) throw Error();
            linked(data.session);
            setNumber("");
          }
        });
      }}>
        <label>{number ? t("SMS code","एसएमएस कोड","एसएमएस कोड") : t("Link mobile (+91)","फ़ोन जोड़ें (+91)","फोन जोडा (+91)")}
          <input name="value" required inputMode="numeric" autoComplete={number ? "one-time-code" : "tel-national"}
            pattern={number ? "[0-9]{6}" : "[0-9]{10}"} maxLength={number ? 6 : 10} />
        </label>
        <button disabled={busy}>{number ? t("Verify phone","फ़ोन सत्यापित करें","फोन पडताळा") : t("Send linking code","कोड भेजें","कोड पाठवा")}</button>
        {number && <button type="button" disabled={busy} onClick={() => setNumber("")}>{t("Change number","नंबर बदलें","क्रमांक बदला")}</button>}
      </form>}
    <button type="button" disabled={busy} onClick={() => void update(async () => {
      const { error } = await db.auth.signOut({ scope: "others" });
      if (error) throw error;
      setNotice(t("Other sessions revoked. Existing access tokens can last until expiry.",
        "अन्य सत्र रद्द हुए। मौजूदा टोकन समाप्ति तक चल सकते हैं।",
        "इतर सत्रे रद्द केली. जुनी टोकने मुदत संपेपर्यंत वापरता येतील."));
    })}>{t("Sign out other devices","अन्य डिवाइस से साइन आउट","इतर उपकरणांवरून साइन आउट")}</button>
    <p role="status">{notice}</p>
  </details>;
}
