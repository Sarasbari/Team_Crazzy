"use client";
import { useEffect, useState, type FormEvent } from "react";
import { api, explain, word, type Catalog, type Copy } from "./model";

interface Account {
  id: string;
  person: string;
  username: string | null;
  role: string;
  department: string | null;
  manageable: boolean;
}

export function StaffAccounts({ t, catalog, reload }: { t: Copy; catalog: Catalog; reload: () => void }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [member, setMember] = useState("");
  const [role, setRole] = useState("worker");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const chosen = accounts.find((a) => a.id === member);

  useEffect(() => {
    const ctrl = new AbortController();
    api<{ accounts: Account[] }>({ op: "account", action: "list" }, undefined, ctrl.signal)
      .then((data) => setAccounts(data.accounts))
      .catch(() => {
        if (!ctrl.signal.aborted) setAccounts([]);
      });
    return () => ctrl.abort();
  }, [version]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const element = event.currentTarget;
    const form = Object.fromEntries(new FormData(element));
    const who = chosen?.person ?? String(form.person);
    if (!confirm(t("Set the password for ", "पासवर्ड तय करें: ", "पासवर्ड ठरवा: ") + who + "?")) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await api<{ error?: string }>({
        op: "account",
        ...(chosen ? { action: "reset", member: chosen.id } : { action: "create" }),
        ...form,
      });
      if (result.error) {
        setError(t("That username or name is already used.", "यह नाम पहले से है।", "हे नाव आधीच वापरले आहे."));
        return;
      }
      element.reset();
      setMember("");
      setMessage(t(
        "Saved. Give the username and password to the person privately.",
        "सहेजा गया। नाम और पासवर्ड निजी रूप से दें।",
        "जतन झाले. नाव आणि पासवर्ड खाजगीत द्या.",
      ));
      setVersion((v) => v + 1);
      reload();
    } catch (e) {
      setError(explain(e, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="rv-rule">
      <summary>{t("Staff accounts", "कर्मचारी खाते", "कर्मचारी खाती")}</summary>
      <form className="rv-confirm" onSubmit={save}>
        <label>
          {t("Account", "खाता", "खाते")}
          <select value={member} onChange={(e) => { setMember(e.target.value); setMessage(""); setError(""); }}>
            <option value="">{t("Add a new person", "नया व्यक्ति जोड़ें", "नवीन व्यक्ती जोडा")}</option>
            {accounts.filter((a) => a.manageable).map((a) => (
              <option key={a.id} value={a.id}>
                {a.person} · {a.username ?? t("no password yet", "पासवर्ड नहीं", "पासवर्ड नाही")}
              </option>
            ))}
          </select>
        </label>
        {!chosen && (
          <>
            <label>
              {t("Name or staff ID", "नाम या कर्मचारी आईडी", "नाव किंवा कर्मचारी क्रमांक")}
              <input name="person" minLength={3} maxLength={80} required />
            </label>
            <label>
              {t("Role", "भूमिका", "भूमिका")}
              <select name="role" value={role} onChange={(e) => setRole(e.target.value)}>
                {["worker", "department", "officer"].map((k) => (
                  <option key={k} value={k}>{word(t, k)}</option>
                ))}
              </select>
            </label>
            {role !== "officer" && (
              <label>
                {word(t, "department")}
                <select name="department" required defaultValue="">
                  <option value="">—</option>
                  {catalog.departments.map((d) => (
                    <option key={d.id} value={d.id}>{d.id} · {d.name}</option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        {!chosen?.username && (
          <label>
            {t("Username", "उपयोगकर्ता नाम", "वापरकर्ता नाव")}
            <input name="username" autoComplete="off" autoCapitalize="none" spellCheck={false}
              minLength={3} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,31}" required />
          </label>
        )}
        <label>
          {t("New password (8 or more characters)", "नया पासवर्ड (८+ अक्षर)", "नवीन पासवर्ड (८+ अक्षरे)")}
          <input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required />
        </label>
        <button disabled={busy} className="rv-primary">
          {chosen ? t("Reset password", "पासवर्ड बदलें", "पासवर्ड बदला") : t("Add person", "जोड़ें", "जोडा")}
        </button>
      </form>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
