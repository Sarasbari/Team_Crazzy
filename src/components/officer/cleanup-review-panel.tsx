"use client";

import { useEffect, useState } from "react";
import { proposeCleanup, type CleanupRun } from "@/lib/engines/cleanup-decision";
import type { UiLang } from "@/lib/i18n/ui-labels";
import styles from "./cleanup.module.css";

const LANG_INDEX: Record<UiLang, 0 | 1 | 2> = { en: 0, mr: 1, hi: 2 };

const labels: Record<string, string[]> = {
  OPEN: ["Open a separate job", "स्वतंत्र काम नोंदवा", "अलग कार्य खोलें"],
  ATTACH: ["Attach to this job", "याच कामाला जोडा", "इसी कार्य से जोड़ें"],
  DISPUTE: ["Request reinspection", "पुन्हा तपासणी मागवा", "दोबारा जाँच कराएँ"],
  RECUR: ["Open recurrence", "पुन्हा झालेली समस्या नोंदवा", "दोबारा हुई समस्या दर्ज करें"],
  REVIEW: ["Hold for review", "तपासणी आवश्यक", "समीक्षा आवश्यक"],
  CLARIFY: ["Confirm the exact landmark first", "आधी अचूक ठिकाण निवडा", "पहले सही स्थान चुनें"],
  START: ["Start cleanup", "सफाई सुरू करा", "सफाई शुरू करें"],
  FINISH: ["Crew reports completion", "पथकाने काम पूर्ण केले", "दल ने काम पूरा बताया"],
  CLEAN: ["Verify clear", "स्वच्छतेची खात्री करा", "सफाई की पुष्टि करें"],
  DIRTY: ["Still dirty", "अजूनही अस्वच्छ", "अब भी गंदा"],
  UNKNOWN: ["Unable to verify", "पडताळणी अशक्य", "पुष्टि नहीं हुई"],
  UNLINK: ["Correct wrong link", "चुकीची जोडणी काढा", "गलत संबंध हटाएँ"],
  INVALIDATE: ["Dispute prior proof", "पुराव्यावर आक्षेप", "प्रमाण पर आपत्ति"],
  RETRY: ["Retry delivery", "पुन्हा पाठवा", "फिर भेजें"],
  S1: ["Rear plot", "मागची जागा", "पीछे का मैदान"],
  S2: ["Front gate across the road", "रस्त्यापलीकडील प्रवेशद्वार", "सड़क पार सामने का गेट"],
  title: ["Cleanup review", "स्वच्छता पडताळणी", "सफाई की समीक्षा"],
  VERIFIED_CLEAR: ["Verified clear", "स्वच्छता पडताळली", "सफाई सत्यापित"],
  IN_PROGRESS: ["In progress", "काम सुरू आहे", "कार्य जारी है"],
  AWAITING_CHECK: ["Awaiting verification", "पडताळणी बाकी", "जाँच बाकी है"],
  DISPUTED: ["Reinspection needed", "पुनर्तपासणी आवश्यक", "दोबारा जाँच आवश्यक"],
  ACCEPTED: ["Order accepted", "आदेश स्वीकारला", "आदेश स्वीकृत"],
  signout: ["Sign out", "बाहेर पडा", "साइन आउट"],
  warningFooter: [
    "Simulation only · Test receiver · Field cleanliness unmeasured",
    "केवळ प्रात्यक्षिक · चाचणी आदेश · प्रत्यक्ष स्वच्छता मोजलेली नाही",
    "केवल प्रदर्शन · परीक्षण आदेश · स्थल की सफाई मापी नहीं गई",
  ],
  newSite: [
    "No open job at the selected site.",
    "निवडलेल्या ठिकाणी काम प्रलंबित नाही.",
    "चुने गए स्थान पर कोई काम लंबित नहीं है।",
  ],
  sameSite: [
    "This site already has an active job.",
    "या ठिकाणी आधीच काम सुरू आहे.",
    "इस स्थान पर काम पहले से जारी है।",
  ],
  returned: [
    "Observed after verified clearance. Keep the original job history.",
    "पडताळलेल्या सफाईनंतर पुन्हा कचरा दिसला.",
    "सफाई की पुष्टि के बाद फिर से कचरा दिखा।",
  ],
  disputed: [
    "Clearance has not been verified.",
    "सफाईची खात्री झालेली नाही.",
    "सफाई की पुष्टि नहीं हुई है।",
  ],
  confirm: ["Confirm decision", "निर्णय निश्चित करा", "निर्णय की पुष्टि करें"],
  reload: ["Refresh", "पुन्हा पहा", "फिर देखें"],
  reports: ["Reports", "तक्रारी", "शिकायतें"],
  jobs: ["Jobs", "कामे", "कार्य"],
  recurrences: ["Recurrences", "पुनरावृत्ती", "पुनरावृत्ति"],
  orders: ["Accepted orders", "स्वीकृत आदेश", "स्वीकृत आदेश"],
  warning: [
    "Keep every receipt. Check the site and time before dispatch.",
    "प्रत्येक पावती कायम राहील. ठिकाण व वेळ तपासा.",
    "हर रसीद सुरक्षित रहेगी। स्थान और समय जाँचें।",
  ],
};
const base = "/api/v1/officer/cleanup/";
const time = (value: string) =>
  new Date(value).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
type Props = { report?: string; scope?: string; scenarios?: { scene: string; text: string }[] };

export function CleanupReviewPanel({ report, scope, scenarios }: Props) {
  const [run, setRun] = useState<CleanupRun>();
  const [selected, setSelected] = useState("");
  const [site, setSite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [lang, setLang] = useState<UiLang>("en");
  const [ready, setReady] = useState("");
  const [visitResult, setVisitResult] = useState("UNKNOWN");
  const [login, setLogin] = useState(false);
  const t = (key: string) => labels[key]?.[LANG_INDEX[lang]] ?? key;
  const path = scope ? "runs/" + scope : "reports/" + report;
  useEffect(() => {
    const controller = new AbortController();
    fetch(base + path, { signal: controller.signal, cache: "no-store" })
      .then(async (r) => {
        if (controller.signal.aborted) return;
        if (!r.ok) {
          setRun(undefined);
          setLogin(r.status === 401);
          if (r.status !== 404 || scope)
            setError(
              r.status === 401
                ? "Officer sign-in required"
                : "Review unavailable. Use the regular queue.",
            );
          return;
        }
        const data: CleanupRun = await r.json();
        if (!controller.signal.aborted) {
          setRun(data);
          setLogin(false);
          setError("");
          setReady("");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setRun(undefined);
          setError("Could not load the review.");
        }
      });
    return () => controller.abort();
  }, [path, scope, refresh]);
  if (!run)
    return scope ? (
      <section className={styles.panel}>
        <p role="status">{error || "Loading reports…"}</p>
        {login && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const token = new FormData(e.currentTarget).get("token");
              e.currentTarget.reset();
              const r = await fetch("/api/v1/officer/session", {
                method: "POST",
                body: JSON.stringify({ token }),
              });
              if (r.ok) setRefresh((v) => v + 1);
              else setError("Sign-in failed");
            }}
          >
            <label>
              Officer token <input name="token" type="password" required />
            </label>{" "}
            <button>Sign in</button>
          </form>
        )}
        <button onClick={() => setRefresh((v) => v + 1)}>{t("reload")}</button>
      </section>
    ) : null;
  const item = run.reports.find((r) => r.id === (report || selected)) ?? run.reports[0];
  if (!item) return null;
  const current = run.jobs.find((j) => j.id === item.job);
  const target = run.jobs.filter((j) => j.site === site).at(-1);
  const action = proposeCleanup(run, item.id, site);
  const scene = scenarios?.find((s) => s.scene === item.scene);
  const held = (code: string) => run.sites.some((s) => s.code === code && s.held);
  const number = (id: string) => "J" + (run.jobs.findIndex((j) => j.id === id) + 1);
  const reload = () => {
    setSite("");
    setReady("");
    setRefresh((n) => n + 1);
  };
  async function save(choice: string) {
    if (!item || !run || busy) return;
    const correction = ["UNLINK", "INVALIDATE"].includes(choice);
    const isVisit = ["CLEAN", "DIRTY", "UNKNOWN", "48H", "7D"].includes(choice);
    const clearance = current?.checks.find((c) => c.stage === "CLEARANCE" && c.result === "CLEAN");
    const follow = choice === "48H" || choice === "7D";
    const latest = Math.max(
      ...run.reports.filter((r) => r.job === current?.id).map((r) => Date.parse(r.observed)),
      ...(current?.checks.map((c) => Date.parse(c.observed)) ?? []),
    );
    const when = follow
      ? Date.parse(clearance!.observed) + (choice === "48H" ? 48 : 168) * 3600000
      : Math.max(Date.parse(current?.opened ?? item.observed) + 4 * 3600000, latest + 60000);
    const payload = current
      ? {
          job: current.id,
          report: item.id,
          action: isVisit && !follow ? "CLEARANCE" : choice,
          reason: correction
            ? choice === "UNLINK"
              ? "WRONG_SITE"
              : "INVALID_PROOF"
            : choice === "RETRY"
              ? "RETRY"
              : "FIELD_CHECK",
          ...(isVisit
            ? {
                observed: new Date(when).toISOString(),
                result: follow ? visitResult : choice,
                evidence: "SIM-" + item.scene + "-" + choice,
              }
            : {}),
        }
      : {
          action: choice,
          site,
          target: target?.id ?? null,
          reason: choice === "DISPUTE" ? "REINSPECT" : "LANDMARK",
        };
    setBusy(true);
    try {
      const r = await fetch(
        base +
          (current
            ? "jobs/" + current.id + (correction ? "/corrections" : "/checks")
            : "reports/" + item.id + "/decision"),
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-idempotency-key": crypto.randomUUID() },
          body: JSON.stringify({ ...payload, version: run.version }),
        },
      );
      if (r.ok) reload();
      else if (r.status === 401 || r.status === 404) {
        setRun(undefined);
        reload();
      } else
        setError(
          r.status === 409
            ? "Another decision changed this run. Refresh before continuing."
            : "Decision unavailable. Refresh and verify the case.",
        );
    } catch {
      setError("Connection interrupted. Refresh to check the saved decision.");
    } finally {
      setBusy(false);
    }
  }
  const choose = (key: string) => (
    <button
      type="button"
      key={key}
      disabled={busy}
      data-choice={key}
      aria-pressed={ready === key}
      onClick={() => {
        setReady(key);
        setVisitResult("UNKNOWN");
      }}
    >
      {t(key)}
    </button>
  );
  return (
    <section className={styles.panel} aria-label={t("title")}>
      <div className={styles.row}>
        <strong>
          {t("title")} · {run.locality}
        </strong>
        <select
          aria-label="Language"
          value={lang}
          onChange={(e) => setLang(e.target.value as UiLang)}
        >
          <option value="en">English</option>
          <option value="mr">मराठी</option>
          <option value="hi">हिन्दी</option>
        </select>
        <button disabled={busy} onClick={reload}>
          {t("reload")}
        </button>
        {scope && (
          <button
            onClick={async () => {
              await fetch("/api/v1/officer/session", { method: "DELETE" });
              setRun(undefined);
              reload();
            }}
          >
            {t("signout")}
          </button>
        )}
      </div>
      <div className={styles.metrics} aria-live="polite">
        {[
          run.reports.length,
          run.jobs.length,
          run.jobs.filter((j) => j.previous && !held(j.site)).length,
          run.jobs.filter((j) => j.receiver).length,
        ].map((count, i) => (
          <div key={i}>
            <b>{count}</b>
            {t(["reports", "jobs", "recurrences", "orders"][i]!)}
          </div>
        ))}
      </div>
      {scope && (
        <div className={styles.row}>
          {run.reports.map((r) => (
            <button
              key={r.id}
              disabled={busy}
              aria-pressed={r.id === item.id}
              data-scene={r.scene}
              onClick={() => {
                setSelected(r.id);
                setSite("");
                setReady("");
              }}
            >
              {r.scene} · {r.id}
              {r.job ? " → " + number(r.job) : ""}
            </button>
          ))}
        </div>
      )}
      <p>
        {item.id} · {time(item.observed)} IST · C007 → D003
      </p>
      {scene && <blockquote>{scene.text}</blockquote>}
      {!current ? (
        <>
          <div className={styles.row}>
            {run.sites.map((s) => (
              <button
                key={s.code}
                disabled={busy || s.held}
                data-site={s.code}
                aria-pressed={site === s.code}
                onClick={() => {
                  setSite(s.code);
                  setReady("");
                }}
              >
                {s.code} · {labels[s.code] ? t(s.code) : s.label}
              </button>
            ))}
          </div>
          <p>{t("warning")}</p>
          {["CLARIFY", "REVIEW"].includes(action) ? <p>{t(action)}</p> : choose(action)}
          {target && (
            <span>
              {" "}
              · {number(target.id)} / {target.state === "OPEN" ? "Open" : t(target.state)}
            </span>
          )}
          {site && action !== "REVIEW" && (
            <p>
              {t(
                action === "RECUR"
                  ? "returned"
                  : action === "DISPUTE"
                    ? "disputed"
                    : target
                      ? "sameSite"
                      : "newSite",
              )}
            </p>
          )}
        </>
      ) : (
        <div className={styles.row}>
          <strong>
            {number(current.id)} · {t(current.site)}
          </strong>
          {held(current.site) ? (
            "Held for reconciliation"
          ) : (
            <>
              {["OPEN", "DISPUTED"].includes(current.state) && choose("START")}
              {current.state === "IN_PROGRESS" && choose("FINISH")}
              {current.state === "AWAITING_CHECK" && ["CLEAN", "DIRTY", "UNKNOWN"].map(choose)}
              {current.state === "VERIFIED_CLEAR" && (
                <>
                  {["48H", "7D"]
                    .filter((stage) => !current.checks.some((c) => c.stage === stage))
                    .map(choose)}
                  {choose("INVALIDATE")}
                </>
              )}
              {current.delivery === "FAILED" && choose("RETRY")}
              {choose("UNLINK")}
            </>
          )}
        </div>
      )}
      {ready && (
        <div className={styles.confirm}>
          {["48H", "7D"].includes(ready) && (
            <select
              aria-label="Follow-up result"
              value={visitResult}
              onChange={(e) => setVisitResult(e.target.value)}
            >
              {["UNKNOWN", "CLEAN", "DIRTY"].map((v) => (
                <option key={v} value={v}>
                  {t(v)}
                </option>
              ))}
            </select>
          )}
          <p>
            {t(ready)} · {item.id} · {current?.site ?? site}
            {["INVALIDATE", "UNLINK"].includes(ready)
              ? " · Reconcile any accepted orders manually."
              : ""}
          </p>
          <button disabled={busy} onClick={() => save(ready)}>
            {t("confirm")}
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {run.jobs.map((j) => (
        <article key={j.id}>
          <strong>
            {number(j.id)} · {t(j.site)} ·{" "}
            {held(j.site)
              ? "HOLD"
              : j.state === "OPEN"
                ? { en: "Open", mr: "प्रलंबित", hi: "लंबित" }[lang]
                : t(j.state)}
          </strong>
          {j.previous && " ← " + number(j.previous)}
          <p>
            {t(j.delivery)} · {j.receiver ?? "Awaiting receipt"}
          </p>
          {j.checks.map((c, i) => (
            <p key={i}>
              {c.stage} · {time(c.observed)} IST · {c.result} · {c.evidence}
            </p>
          ))}
        </article>
      ))}
      <small>{t("warningFooter")}</small>
    </section>
  );
}
