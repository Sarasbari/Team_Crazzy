"use client";
import { useEffect, useState, type FormEvent } from "react";
import { api, explain, type Copy } from "./model";

export function ChangePassword({ t }: { t: Copy }) {
  const [username, setUsername] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    api<{ username: string | null }>({ op: "account", action: "mine" }, undefined, ctrl.signal)
      .then((data) => setUsername(data.username))
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const element = event.currentTarget;
    const form = new FormData(element);
    const password = String(form.get("password"));
    setMessage("");
    if (password !== form.get("again")) {
      setError(t("The new passwords do not match.", "नए पासवर्ड मेल नहीं खाते।", "नवीन पासवर्ड जुळत नाहीत."));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await api<{ error?: string }>({
        op: "account", action: "change", current: String(form.get("current")), password,
      });
      if (result.error) {
        setError(result.error === "locked"
          ? t("Too many wrong tries. Try again in 15 minutes.", "बहुत बार गलत प्रयास। १५ मिनट बाद आज़माएँ।", "खूप चुकीचे प्रयत्न झाले. १५ मिनिटांनी पुन्हा प्रयत्न करा.")
          : t("The current password is wrong.", "वर्तमान पासवर्ड गलत है।", "सध्याचा पासवर्ड चुकीचा आहे."));
        return;
      }
      element.reset();
      setMessage(t(
        "Password changed. Other devices were signed out.",
        "पासवर्ड बदल गया। अन्य उपकरण बाहर हो गए।",
        "पासवर्ड बदलला. इतर उपकरणे बाहेर पडली.",
      ));
    } catch (e) {
      setError(explain(e, t));
    } finally {
      setBusy(false);
    }
  }

  // Accounts without a password sign in another way, so there is nothing to change.
  if (!username) return null;
  return (
    <form className="rv-confirm mt-3 grid max-w-sm gap-3" onSubmit={save}>
      <p>{t("Username", "उपयोगकर्ता नाम", "वापरकर्ता नाव")} · <code>{username}</code></p>
      <label className="grid gap-1">
        {t("Current password", "वर्तमान पासवर्ड", "सध्याचा पासवर्ड")}
        <input name="current" type="password" autoComplete="current-password" maxLength={72} required />
      </label>
      <label className="grid gap-1">
        {t("New password (8 or more characters)", "नया पासवर्ड (८+ अक्षर)", "नवीन पासवर्ड (८+ अक्षरे)")}
        <input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required />
      </label>
      <label className="grid gap-1">
        {t("New password again", "नया पासवर्ड फिर से", "नवीन पासवर्ड पुन्हा")}
        <input name="again" type="password" autoComplete="new-password" minLength={8} maxLength={72} required />
      </label>
      <button disabled={busy} className="rv-primary justify-self-start">
        {t("Change password", "पासवर्ड बदलें", "पासवर्ड बदला")}
      </button>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
