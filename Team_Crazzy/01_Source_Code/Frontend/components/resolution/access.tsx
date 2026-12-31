"use client";
import { useState } from "react";
import { api, explain, type Copy, type Catalog } from "./model";
import { StaffAccounts } from "./staff-accounts";

export function AccessTools({
  t,
  catalog,
  audit,
  reload,
}: {
  t: Copy;
  catalog: Catalog;
  audit: boolean;
  reload: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!audit) return <StaffAccounts t={t} catalog={catalog} reload={reload} />;
  return (
    <details className="rv-rule">
      <summary>{t("Export masked audit", "सुरक्षित निर्यात", "सुरक्षित निर्यात")}</summary>
      <form
        className="rv-confirm"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const form = new FormData(e.currentTarget);
          if (!confirm(t("Export dates, actions, stages and departments only?", "निर्यात करें?", "निर्यात करायची?")))
            return;
          setBusy(true);
          setError("");
          try {
            const data = await api({ op: "export", ...Object.fromEntries(form) });
            const url = URL.createObjectURL(
              new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
            );
            const link = document.createElement("a");
            link.href = url;
            link.download = "masked-audit.json";
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            reload();
          } catch (e) {
            setError(explain(e, t));
          } finally {
            setBusy(false);
          }
        }}
      >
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
        <label>
          {t("Reason", "कारण", "कारण")}
          <input name="note" required minLength={4} maxLength={200} />
        </label>
        <button disabled={busy} className="rv-primary">
          {t("Export JSON", "निर्यात", "निर्यात")}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
