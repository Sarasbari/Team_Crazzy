"use client";
import { useEffect, useState } from "react";
import { api, explain, word, type Desk, type Copy, type Catalog } from "./model";

export function AccessTools({
  desk,
  t,
  catalog,
  audit,
  reload,
}: {
  desk: Desk;
  t: Copy;
  catalog: Catalog;
  audit: boolean;
  reload: () => void;
}) {
  const [role, setRole] = useState("worker");
  const [member, setMember] = useState("");
  const [credential, setCredential] = useState<{ member: string; code: string }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!credential) return;
    const hide = () => setCredential(undefined);
    const timer = setTimeout(hide, 60000);
    document.addEventListener("visibilitychange", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [credential]);
  return (
    <details className="rv-rule">
      <summary>
        {audit
          ? t("Export masked audit", "सुरक्षित निर्यात", "सुरक्षित निर्यात")
          : t("Issue or rotate staff access", "प्रवेश प्रबंधन", "प्रवेश व्यवस्थापन")}
      </summary>
      <form
        className="rv-confirm"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const form = new FormData(e.currentTarget);
          if (
            !confirm(
              audit
                ? t(
                    "Export dates, actions, stages and departments only?",
                    "निर्यात करें?",
                    "निर्यात करायची?",
                  )
                : t("Issue a new private access key for ", "नई कुंजी दें ", "नवीन कळ द्या ") +
                    (desk.roster.find((m) => m.id === member)?.person ?? form.get("person")) +
                    "?",
            )
          )
            return;
          setBusy(true);
          setError("");
          setCredential(undefined);
          try {
            if (audit) {
              const data = await api({ op: "export", ...Object.fromEntries(form) });
              const url = URL.createObjectURL(
                new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
              );
              const link = document.createElement("a");
              link.href = url;
              link.download = "masked-audit.json";
              link.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            } else {
              const result = await api<{ member: string; code: string }>({
                op: "provision",
                action: member ? "ROTATE" : "ISSUE",
                member: member || undefined,
                ...Object.fromEntries(form),
                days: Number(form.get("days")),
              });
              setCredential(result);
            }
            reload();
          } catch (e) {
            setError(explain(e, t));
          } finally {
            setBusy(false);
          }
        }}
      >
        {audit ? (
          <div className="rv-flex">
            <label>
              {t("From","से","पासून")} · IST
              <input name="from" type="date" required />
            </label>
            <label>
              {t("Through","तक","पर्यंत")} · IST
              <input name="to" type="date" required />
            </label>
          </div>
        ) : (
          <>
            <label>
              {t("Staff account", "खाता", "खाते")}
              <select
                value={member}
                onChange={(e) => {
                  setMember(e.target.value);
                  setCredential(undefined);
                }}
              >
                <option value="">{t("New identity", "नई पहचान", "नवीन ओळख")}</option>
                {desk.roster
                  .filter(
                    (m) =>
                      m.active && !m.clearance && m.role !== "admin" && m.person !== desk.person,
                  )
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.person} · {m.department}
                    </option>
                  ))}
              </select>
            </label>
            {!member && (
              <>
                <label>
                  {t("Unique staff ID", "कर्मचारी आईडी", "कर्मचारी क्रमांक")}
                  <input name="person" minLength={3} maxLength={80} required />
                </label>
                <label>
                  {t("Role", "भूमिका", "भूमिका")}
                  <select name="role" value={role} onChange={(e) => setRole(e.target.value)}>
                    {["worker", "department", "officer"].map((k) => (
                      <option key={k} value={k}>
                        {word(t, k)}
                      </option>
                    ))}
                  </select>
                </label>
                {role !== "officer" && (
                  <label>
                    {word(t, "department")}
                    <select name="department" required defaultValue="">
                      <option value="">—</option>
                      {catalog.departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.id} · {d.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}
            <label>
              {t("Valid for days", "अवधि (दिन)", "कालावधी (दिवस)")}
              <input type="number" name="days" defaultValue={30} min={1} max={365} required />
            </label>
          </>
        )}
        <label>
          {t("Reason", "कारण", "कारण")}
          <input name="note" required minLength={4} maxLength={200} />
        </label>
        <button disabled={busy} className="rv-primary">
          {audit
            ? t("Export JSON", "निर्यात", "निर्यात")
            : t("Issue access key", "कुंजी दें", "कळ द्या")}
        </button>
      </form>
      {credential && (
        <section role="status">
          <p>{t("Private · save securely within one minute","निजी · एक मिनट के भीतर सुरक्षित रखें","खाजगी · एका मिनिटात सुरक्षित जतन करा")}</p>
          <code>{credential.member}</code>
          <p>
            <code>{credential.code}</code>
          </p>
          <button onClick={() => setCredential(undefined)}>{t("Hide","छिपाएँ","लपवा")}</button>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
