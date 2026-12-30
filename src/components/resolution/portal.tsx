"use client";
import {placeLabel} from "./officer-case";
import { SafetyNotice } from "./safety-notice";
import { LinkedTasks } from "./linked-tasks";
import { SilentCitizens } from "./followups";
import { RecurringHotspots } from "./hotspots";
import { Escalations } from "./escalation";
import {dueDate,staffName} from "./staff-copy";
import {publicLabel} from "../citizen/public-label";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { ClipboardCheck, Building2, HardHat, ShieldCheck } from "lucide-react";
import { ReportPager } from "@/components/ui/report-pager";
import type { UiLang } from "@/lib/i18n/ui-labels";
import { caseHeading, translatedRows } from "@/lib/i18n/catalog";
import {
  api,
  word,
  localize,
  explain,
  date,
  type Catalog,
  type Desk,
  type Membership,
  type Copy,
  type Row,
} from "./model";
import { CitizenDesk } from "./citizen";
import "../../app/staff.css";
import { StaffScene } from "./staff-scene";
import {StaffDestination} from "./staff-tools";
import {queueViews} from "@/lib/engines/staff-queue";
import {DeskPage,stages} from "./pages";
import {ScreenMenu} from "../showcase/navigation";
import {caption,type Screen} from "../showcase/screens";
import { SystemHealth } from "./health";
import { DeskProfile } from "./desk-profile";
import { LanguageBar,Progress } from "../showcase/paper";
import { Briefing } from "./briefing";
import { CaseActions } from "./actions";
import {DistrictBoard} from "./district-board";
import { Outcomes, TaskList } from "./operations";

import { AccessTools } from "./access";
import { LiveRoleBar } from "@/components/live-role-bar";
function Admin({
  start=0,
  desk,
  t,
  reload,
  catalog,
}: {
  start?:number;
  desk: Desk;
  t: Copy;
  reload: () => void;
  catalog: Catalog;
}) {
  const [error, setError] = useState("");
  const [hours, setHours] = useState(desk.policy.hours);
  const [tab, setTab] = useState(start);
  const [page, setPage] = useState(1),
    [size, setSize] = useState(10);
  const rows = tab === 0 ? desk.roster : desk.audit;
  async function change(data: Record<string, unknown>, name: string) {
    if (!confirm(t("Confirm change", "बदलाव की पुष्टि", "बदलाची पुष्टी") + " · " + name + "?"))
      return;
    try {
      await api(data);
      setError("");
      reload();
    } catch (e) {
      setError(explain(e, t));
    }
  }
  return (
    <section className="rv-card">
      <div className="rv-flex">
        {[
          t("Staff access", "अनुमतियाँ", "सदस्य"),
          t("Policy", "नीति", "धोरण"),
          t("Audit", "लेखा", "लेखापरीक्षण"),
        ].map((name, i) => (
          <button
            key={i}
            aria-pressed={i === tab}
            onClick={() => {
              setPage(1);
              setTab(i);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <SystemHealth t={t}/>
      {tab === 1 ? (
        <>
          <p>
            {t("Response window in hours", "उत्तर अवधि", "प्रतिसाद तास")} · {desk.policy.hours} · v
            {desk.policy.version}
          </p>
          <div className="rv-flex">
            <input
              aria-label={t("Hours","घंटे","तास")}
              type="number"
              min={24}
              max={720}
              value={hours}
              onChange={(e) => setHours(Number(e.target.value))}
            />
            <button
              onClick={() => change({ op: "policy", action: "PROPOSE", hours }, String(hours))}
            >
              {t("Propose", "प्रस्ताव", "प्रस्ताव")}
            </button>
            {desk.policy.proposed && (
              <button
                onClick={() =>
                  change(
                    { op: "policy", action: "PUBLISH", hours: desk.policy.proposed },
                    String(desk.policy.proposed),
                  )
                }
              >
                {t("Second approval", "दूसरी मंजूरी", "दुसरी मान्यता")} · {desk.policy.proposed}
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <AccessTools
            key={tab}
            audit={tab === 2}
            desk={desk}
            t={t}
            catalog={catalog}
            reload={reload}
          />
          {tab === 0
            ? desk.roster.slice((page - 1) * size, page * size).map((m) => (
                <div className="rv-flex rv-rule" key={m.id}>
                  <strong>{m.person}</strong>
                  <span>
                    {word(t, m.role)} · {m.department ?? desk.district}
                  </span>
                  <button
                    disabled={desk.person === m.person}
                    onClick={() =>
                      change(
                        { op: "admin", action: m.active ? "REVOKE" : "ENABLE", member: m.id },
                        m.person,
                      )
                    }
                  >
                    {m.active ? t("Revoke", "हटाएँ", "रद्द करा") : t("Enable", "सक्रिय", "सक्रिय")}
                  </button>
                </div>
              ))
            : desk.audit.slice((page - 1) * size, page * size).map((a) => (
                <div className="rv-flex rv-rule" key={a.id}>
                  <code>{a.report ?? "—"}</code>
                  {a.action} · {a.department}
                  <time>{date(a.created,t)}</time>
                </div>
              ))}
          <ReportPager
            total={rows.length}
            page={page}
            size={size}
            onPage={setPage}
            onSize={(n) => {
              setPage(1);
              setSize(n);
            }}
          />
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function AiRow({ t, ai }: { t: Copy; ai: NonNullable<Row["ai"]> }) {
  return (
    <small className="rv-ai-row">
      <span>
        {t("AI estimate · Unverified", "एआई अनुमान · अपुष्ट", "एआय अंदाज · अप्रमाणित")}
        {ai.confidence != null && ` · ${Math.round(ai.confidence * 100)}%`}
        {ai.sentiment && ai.sentiment !== "UNKNOWN" && ` · ${ai.sentiment.toLowerCase()}`}
      </span>
      {ai.summary && <span>{ai.summary}</span>}
      {ai.reason && <span>{t("Rule", "नियम", "नियम")}: {ai.reason}</span>}
    </small>
  );
}

export function ResolutionPortal({
  isolated=false,
  portalRole,
  noAuth=false,
  enabled,
  members,
  ...sourceCatalog
}: Catalog & { portalRole?:Desk["role"]; noAuth?:boolean; isolated?:boolean; enabled: boolean; members: Membership[] }) {
  const demo = isolated && members.length > 0;
  const liveAuto = Boolean(noAuth && portalRole);
  const dedicated=isolated||!!portalRole;
  const [lang, setLang] = useState<UiLang>("en");
  const t = localize(lang);
  const catalog = {
    categories: translatedRows(t, sourceCatalog.categories),
    departments: translatedRows(t, sourceCatalog.departments),
  };
  const [staff, setStaff] = useState(true);
  const [login, setLogin] = useState(false);
  const [desk, setDesk] = useState<Desk>();
  const [tab, setTab] = useState("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  const [page, setPage] = useState(1),
    [size, setSize] = useState(25);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [success, setSuccess] = useState(false);
  const dirty = useRef(false);
  const [screen,openPage]=useState<Screen>();
  // Keep the displayed range tied to the rows that have actually arrived.
  const [loaded,setLoaded]=useState<{screen?:Screen;page:number;size:number}>({page,size});
  const [admin, setAdmin] = useState(false);
  const [operations, setOperations] = useState(false);
  // The Collector sees the report list under the overview only when asked for.
  const [browse, setBrowse] = useState(false);
  const [unit, setUnit] = useState("");
  const last = useRef(false);
  const background = useRef(false);
  const epoch = useRef(0);
  const hasDeskRef = useRef(false);
  const refresh = () => setVersion((n) => n + 1);
  useEffect(() => {
    if (!desk?.member || !staff || login) return;
    const sync = () => {
      if (
        document.visibilityState === "visible" &&
        navigator.onLine &&
        !dirty.current &&
        !busy &&
        !operations &&
        !admin
      ) {
        background.current = true;
        setVersion((v) => v + 1);
      }
    };
    window.addEventListener("focus", sync);
    const timer = setInterval(sync, 12000);
    return () => {
      window.removeEventListener("focus", sync);
      clearInterval(timer);
    };
  }, [desk?.member, staff, login, busy, operations, admin]);
  function safe() {
    if (
      dirty.current &&
      !confirm(t("Discard the unsaved change?", "बदलाव हटाएँ?", "बदल रद्द करायचा?"))
    )
      return false;
    dirty.current = false;
    return true;
  }
  function reset() {
    openPage(undefined);
    epoch.current++;
    setDesk(undefined);
    setLogin(true);
    hasDeskRef.current = false;
    setError("");
    setSelected("");
    setTab("all");
    setSearch("");
    setPage(1);
    setAdmin(false);
    setOperations(false);
    setSuccess(false);
  }
  useEffect(() => {
    if (!enabled || !staff || login) return;
    const ctrl = new AbortController();
    const serial = ++epoch.current;
    const timeout = setTimeout(
      async () => {
        if (!hasDeskRef.current && !background.current) {
          // Avoid a noisy 401 on initial unauthenticated load of /resolution.
          try {
            const check = await fetch("/api/v1/resolution", {
              cache: "no-store",
              signal: ctrl.signal,
            });
            const status = check.ok ? ((await check.json()) as { authenticated?: boolean; noAuthError?: boolean }) : null;
            if (ctrl.signal.aborted || serial !== epoch.current) return;
            if (status && !status.authenticated) {
              if (liveAuto && status.noAuthError) {
                setError(
                  localize(lang)(
                    "Local live auto-login could not reach Supabase or load a credential for this role.",
                    "इस भूमिका के लिए लोकल लाइव स्वतः प्रवेश उपलब्ध नहीं हो सका।",
                    "या भूमिकेसाठी स्थानिक थेट स्वयंचलित प्रवेश सुरू होऊ शकला नाही.",
                  ),
                );
              }
              setLogin(true);
              setBusy(false);
              return;
            }
          } catch {
            if (ctrl.signal.aborted || serial !== epoch.current) return;
          }
        }
        if (!background.current&&!dirty.current) setBusy(true);
        background.current = false;
        try {
          const data = await api<Desk>(
            { op: "list", filter: screen&&Object.hasOwn(queueViews,screen)?"view:"+screen:tab, offset: (page - 1) * size, limit: size, search },
            undefined,
            ctrl.signal,
          );
          if (ctrl.signal.aborted || serial !== epoch.current) return;
          if (page > 1 && (page - 1) * size >= data.total) {
            setPage(Math.max(1, Math.ceil(data.total / size)));
            return;
          }
          setLoaded({screen,page,size});
          setDesk(data);
          hasDeskRef.current = true;
          setLogin(false);
          setError("");
          if (last.current) {
            setSelected(data.cases.at(-1)?.report ?? "");
            last.current = false;
          }
        } catch (e) {
          if (ctrl.signal.aborted || serial !== epoch.current) return;
          if (e instanceof Error && ["401", "403", "404"].includes(e.message)) {
            setDesk(undefined);
    hasDeskRef.current = false;
            setLogin(true);
          } else setError(explain(e, localize(lang)));
        } finally {
          if (serial === epoch.current) setBusy(false);
        }
      },
      search ? 250 : 0,
    );
    return () => {
      ctrl.abort();
      clearTimeout(timeout);
    };
  }, [enabled, staff, version, page, size, tab, search, lang, login, screen, liveAuto]);
  async function account(payload: Record<string, unknown>) {
    if (!safe()) return;
    reset();
    setLogin(true);
    setBusy(true);
    try {
      await api(payload);
      setLogin(payload.op === "logout");
      if (payload.op !== "logout") refresh();
    } catch (e) {
      setError(explain(e, t));
      setLogin(true);
    } finally {
      setBusy(false);
    }
  }
  const row = desk?.cases.find((r) => r.report === selected) ?? desk?.cases[0];
  const idx = desk?.cases.findIndex((r) => r.report === row?.report) ?? -1;
  function navigate(n: number) {
    if (!safe()) return;
    setSuccess(false);
    if (desk?.cases[n]) setSelected(desk.cases[n]!.report);
    else {
      last.current = n < 0;
      setSelected("");
      setPage(page + (n < 0 ? -1 : 1));
    }
  }
  function filter(value: string, target?:Screen) {
    if (!safe()) return;
    openPage(target);
    setSearch("");
    setPage(1);
    setSelected("");
    setTab(value);
    setAdmin(false);
    setOperations(false);
    setSuccess(false);
  }
  /** Shows a case from a notice or a related report, even when this page of the queue lacks it. */
  function openReport(report: string) {
    if (!safe()) return;
    setSuccess(false);
    if (!desk?.cases.some((c) => c.report === report)) {
      setTab("all");
      setSearch(report);
      setPage(1);
    }
    setSelected(report);
    if (innerWidth < 900)
      document.getElementById("rv-case")?.scrollIntoView();
  }
  const counts = desk?.counts ?? {};
  const all = Object.values(counts).reduce((sum, n) => sum + n, 0);
  const person = desk?.role;
  const overview = person === "admin" && !screen && !operations && !admin && tab === "all" && !search;
  const preferredStages =
    person === "worker"
      ? ["ALLOCATED", "STARTED", "RETURNED"]
      : person === "department"
        ? ["ASSIGNED", "ACKNOWLEDGED", "VERIFY"]
        : person === "admin"
          ? ["CLOSED", "DISPUTED", "BLOCKED"]
          : ["ROUTING", "VERIFY", "DISPUTED"];
  const tabs = [...new Set([...preferredStages, ...Object.keys(counts)])];
  const shortcuts = person==="officer"?preferredStages:dedicated ? tabs.filter(stage=>counts[stage]).slice(0,3) : preferredStages;
  const done = () => {
    setBusy(true);
    setSuccess(true);
    dirty.current = false;
    refresh();
  };
  return (
    <div className="rv-shell pc-staff" data-desk={staff ? person??portalRole : undefined}>
      <header className="rv-top">
        <Link prefetch={false} href={isolated&&desk?"/resolution?persona="+encodeURIComponent(desk.person):demo?"/resolution":"/"} className="rv-brand">
          <i className="sd-mark" aria-hidden="true" />
          Nivaran<span>OS</span>
        </Link>
        {!dedicated&&<nav>
          <button
            disabled={busy}
            aria-pressed={!staff}
            onClick={async () => {
              if (!staff || !safe()) return;
              try {
                if (desk && !demo) await api({ op: "logout" });
                reset();
                setLogin(!demo);
                setStaff(false);
              } catch (e) {
                setError(explain(e, t));
              }
            }}
          >
            {word(t, "citizen")}
          </button>
          <button
            aria-pressed={staff}
            onClick={() => {
              if (!staff) {
                setStaff(true);
                refresh();
              }
            }}
          >
            {t("Staff", "कर्मचारी", "कर्मचारी")}
          </button>
        </nav>}
        {liveAuto && portalRole && <LiveRoleBar current={portalRole} t={t} lang={lang} />}
        {liveAuto && members.length > 1 && desk && (
          <label className="pc-person">
            {word(t, desk.role)}
            <select
              value={desk.member}
              disabled={busy}
              onChange={(e) => {
                if (!safe()) return;
                void account({ op: "login", member: e.target.value });
              }}
            >
              {members.map((member) => (
                <option key={member.id} value={member.id}>
                  {staffName(t, member.person)}
                  {member.department ? " · " + publicLabel(t, member.department) : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        {isolated&&desk?.trainingPeople&&<label className="pc-person">
          {t("Demo","डेमो","डेमो")}
          <select value={demo?desk.member:desk.person} disabled={busy} onChange={e=>{
            if(!safe())return;
            const destination=new URL(location.href);
            destination.searchParams.set("persona",e.target.value);
            destination.searchParams.set("lang",lang);
            window.location.href=destination.href;
          }}>
            {demo
              ?members.map(member=><option key={member.id} value={member.id}>{staffName(t,member.person)} · {word(t,member.role)}{member.department?" · "+publicLabel(t,member.department):""}</option>)
              /* The demo gateway lists every staff member of this portal's role by name. */
              :desk.trainingPeople.map(person=>{const unit=person.match(/D\d{3}$/)?.[0];return <option key={person} value={person}>{person}{unit?" · "+publicLabel(t,unit):""}</option>})}
          </select>
        </label>}
        <LanguageBar lang={lang} change={setLang}/>
        {!isolated && !liveAuto && staff && desk && (
          <button onClick={() => account({ op: "logout" })}>
            {t("Sign out", "बाहर निकलें", "बाहेर पडा")}
          </button>
        )}
      </header>
      <main className={!staff || desk ? "min-h-[540px]" : "rv-narrow min-h-[540px]"}>
        {!dedicated&&staff&&<div className="nv-byline"><span>{t("Staff workspace","कर्मचारी कक्ष","कर्मचारी कक्ष")}</span>
          <Link href="/">{t("Return to village","गाँव का पृष्ठ","गावाचे पान")} ↗</Link></div>}
        {staff && !desk && portalRole && (
          <div className="sd-banner">
            <div className="sd-heading">
              <div className="pc-eyebrow">{t("Nanded district","नांदेड़ जिला","नांदेड जिल्हा")}</div>
              <h1>{portalRole==="admin"?t("District Collector","जिलाधिकारी","जिल्हाधिकारी"):
                portalRole==="department"?t("Department head","विभाग प्रमुख","विभाग प्रमुख"):word(t,portalRole)}<em>.</em></h1>
            </div>
            <StaffScene desk={{role:portalRole,department:""}} t={t} change={portalRole}/>
          </div>
        )}
        {staff && !desk && !portalRole && (
          <div className="rv-mast">
            <div>
              <p className="rv-eyebrow">
                {demo
                  ? t(
                      "Nanded · Isolated training · Synthetic data",
                      "नांदेड · प्रशिक्षण · काल्पनिक डेटा",
                      "नांदेड · प्रशिक्षण · काल्पनिक माहिती",
                    )
                  : "NivaranOS · Nanded"}
              </p>
              <h1>
                {staff
                  ? person
                    ? word(t, person)
                    : t("Staff sign-in", "कर्मचारी प्रवेश", "कर्मचारी प्रवेश")
                  : t("Your reports", "आपकी शिकायतें", "तुमच्या तक्रारी")}
              </h1>
              {demo && (
                <p className="rv-scope">
                  {staff
                    ? t(
                        "Only reports from this demo appear here.",
                        "यहाँ केवल इस डेमो की शिकायतें हैं।",
                        "येथे फक्त या डेमोतील तक्रारी आहेत.",
                      )
                    : t(
                        "Training only · use fictional information.",
                        "प्रशिक्षण के लिए काल्पनिक जानकारी दें।",
                        "प्रशिक्षणासाठी काल्पनिक माहिती द्या.",
                      )}{" "}
                  {staff && (
                    <a href="/" target="_blank" rel="noopener noreferrer">
                      {t("New citizen report", "नई शिकायत", "नवीन तक्रार")} ↗
                    </a>
                  )}
                </p>
              )}
            </div>
            <div className="rv-scene" aria-hidden="true" />
          </div>
        )}
        {!enabled ? (
          <section className="rv-card">
            <p>
              {t("Managed resolution is disabled. The Citizen and Officer workspaces remain available.","निवारण सेवा बंद है। नागरिक और अधिकारी पोर्टल उपलब्ध हैं।","निवारण सेवा बंद आहे. नागरिक आणि अधिकारी पोर्टल उपलब्ध आहेत.")}
            </p>
            <Link href="/">{t("Return to NivaranOS","NivaranOS पर लौटें","NivaranOS वर परत जा")}</Link>
          </section>
        ) : !staff ? (
          <CitizenDesk catalog={catalog} t={t} demo={demo} />
        ) : (
          <>
            {error && (
              <p role="alert">
                {error} <button onClick={refresh}>{t("Retry", "फिर से", "पुन्हा")}</button>
              </p>
            )}
            {login && !desk && !busy && !liveAuto && (
              <form
                className="rv-card"
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  void account({
                    op: "login",
                    member: demo
                      ? members.find((m) => m.person === "Mira")?.id
                      : data.get("member"),
                    credential: data.get("credential") || undefined,
                  });
                  e.currentTarget.reset();
                }}
              >
                {demo ? (
                  <label>
                    {t("Presenter code", "प्रस्तुतकर्ता कोड", "सादरकर्ता कोड")}
                    <input
                      name="credential"
                      type="password"
                      inputMode="numeric"
                      autoComplete="off"
                      pattern="[0-9]{8}"
                      required
                    />
                    <small>
                      {t(
                        "Enter the eight digits from the demo window once. Start as Mira, then switch roles below.",
                        "डेमो विंडो के आठ अंक डालें। मीरा से शुरू करें और भूमिका बदलें।",
                        "डेमो विंडोतील आठ अंक टाका. मीरा म्हणून सुरू करा व भूमिका बदला.",
                      )}
                    </small>
                  </label>
                ) : (
                  <>
                    <label>
                      {t("Membership ID", "सदस्यता कोड", "सदस्यत्व क्रमांक")}
                      <input name="member" autoComplete="username" required />
                    </label>
                    <label>
                      {t("Private access key", "निजी कुंजी", "खाजगी संकेत")}
                      <input name="credential" type="password" autoComplete="current-password" minLength={32} required />
                    </label>
                  </>
                )}
                <button disabled={busy} className="rv-primary">
                  {t("Sign in", "प्रवेश करें", "प्रवेश करा")}
                </button>
              </form>
            )}
            <div
              role="status"
              aria-live="polite"
              className="min-h-6 text-sm text-[var(--ink-secondary)]"
            >
              {busy ? t("Updating…", "लोड हो रहा है…", "अद्ययावत करत आहे…") : ""}
            </div>
            {desk && (
              <>
                {demo && (
                  <DemoRoles
                    members={members}
                    desk={desk}
                    departments={catalog.departments}
                    unit={unit || row?.department || desk.department || "D002"}
                    onUnit={setUnit}
                    t={t}
                    busy={busy}
                    enter={(member) => {
                      setUnit(unit || row?.department || desk.department || "D002");
                      void account({ op: "login", member });
                    }}
                  />
                )}
                <nav className="js-worknav">
                  <ScreenMenu role={desk.role} t={t} current={screen} visit={s=>{
                    const home=["officerHome","departmentHome","workerHome","adminHome","today"].includes(s);
                    filter(stages[s]??"all",home?undefined:s);
                    if(s==="cleanup")setSearch("C007");
                    window.scrollTo(0,0);
                  }}/>
                  {screen&&<button type="button" onClick={()=>filter("all")}>← {t("Home","होम","मुख्यपृष्ठ")}</button>}
                </nav>
                {!screen&&<><DeskProfile key={desk.member} desk={desk} t={t} catalog={catalog} choose={id=>{
                  if(!safe())return;
                  setAdmin(false);setOperations(false);setSuccess(false);setSelected(id);
                  setTab("all");setPage(1);setSearch(id);
                }}/>
                <div className="sd-banner">
                  <div className="sd-heading">
                    <div className="pc-eyebrow">
                      {desk.district} · {person==="admin"?t("District Collector","जिलाधिकारी","जिल्हाधिकारी"):person==="department"?t("Department head","विभाग प्रमुख","विभाग प्रमुख"):word(t,desk.role)}
                    </div>
                    <h1>
                      {person === "officer"
                        ? t("Case review","मामलों की समीक्षा","तक्रार आढावा")
                        : person === "worker"
                          ? t("Field visits", "स्थल दौरे", "क्षेत्रभेटी")
                          : person === "department"
                            ? (desk.department?publicLabel(t,desk.department):word(t,"department"))
                            : t("District overview", "ज़िला अवलोकन", "जिल्हा आढावा")}
                      <em>.</em>
                    </h1>
                    <div className="rv-stats">
                      {["all", ...shortcuts].map((k) => (
                        <button
                          key={k}
                          aria-pressed={!admin && !operations && tab === k}
                          onClick={() => filter(k)}
                        >
                          <b>{k === "all" ? all : (counts[k] ?? 0) + (k === "DISPUTED" ? (counts.APPEAL ?? 0) : 0)}</b>
                          {k==="all" ? person==="worker"?t("All visits","सभी दौरे","सर्व भेटी"):t("All reports","सभी शिकायतें","सर्व तक्रारी")
                            : person==="officer"&&k==="VERIFY"?t("Check work","काम जाँचें","काम तपासा")
                            : person==="worker"&&k==="ALLOCATED"?t("To start","शुरू करें","सुरू करा")
                            : person==="department"&&k==="ASSIGNED"?t("To accept","स्वीकार करें","स्वीकारा")
                            : person==="department"&&k==="ACKNOWLEDGED"?t("To assign","काम सौंपें","काम नेमा")
                            : word(t,k)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <StaffScene desk={desk} t={t} change={desk.member+":"+row?.report+":"+row?.stage}/>
                </div>
                <div className="sd-tools">
                  <nav className="sd-nav">
                    <button
                      aria-pressed={!admin && !operations && !["due", "exceptions"].includes(tab)}
                      onClick={() => filter("all")}
                    >
                      {person === "worker"
                        ? t("My tasks", "मेरे कार्य", "माझी कामे")
                        : t("Inbox", "इनबॉक्स", "इनबॉक्स")}
                    </button>
                    <button
                      aria-pressed={!admin && !operations && tab === "due"}
                      onClick={() => filter("due")}
                    >
                      {t("Overdue", "विलंबित", "विलंबित")}
                    </button>
                    <button
                      aria-pressed={!admin && !operations && tab === "exceptions"}
                      onClick={() => filter("exceptions")}
                    >
                      {t("Needs attention","ध्यान दें","लक्ष द्या")}
                    </button>
                    <button
                      aria-pressed={operations}
                      onClick={() => {
                        if (safe()) {
                          setAdmin(false);
                          setOperations(true);
                          setSuccess(false);
                        }
                      }}
                    >
                      {person === "admin"
                        ? t("Outcomes", "परिणाम", "निकाल")
                        : t("Shared work","साझा काम","सामायिक काम")}
                    </button>
                    {person === "admin" && (
                      <button
                        aria-pressed={admin}
                        onClick={() => {
                          if (safe()) {
                            setOperations(false);
                            setAdmin(true);
                          }
                        }}
                      >
                        {t("Administration", "प्रशासन", "प्रशासन")}
                      </button>
                    )}
                  </nav>
                  <div className="sd-refresh">
                    {!dedicated && desk.memberships.length > 1 && (
                      <select
                        aria-label={t("Workspace","कार्यस्थल","कार्यक्षेत्र")}
                        value={desk.member}
                        onChange={(e) => account({ op: "switch", member: e.target.value })}
                      >
                        {desk.memberships.map((m) => (
                          <option key={m.id} value={m.id}>
                            {word(t, m.role)} · {m.department ?? m.district}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      onClick={() => {
                        if (safe()) {
                          setSuccess(false);
                          refresh();
                        }
                      }}
                    >
                      {t("Refresh", "फिर देखें", "पुन्हा पहा")}
                    </button>
                  </div>
                </div>

                </>}
                {success && (
                  <p role="status">
                    {t("Saved. The queue has been updated.", "सहेजा गया।", "जतन केले.")}
                  </p>
                )}
                {overview&&<DistrictBoard total={all} t={t} catalog={catalog} version={version} demo={demo||isolated} reload={done}
                  browsing={browse} browse={()=>setBrowse(v=>!v)} open={id=>{filter("all");setSearch(id);setSelected(id)}}/>}
                {person==="admin"&&!screen&&!operations&&!admin&&tab==="all"&&search&&<p><button type="button" onClick={()=>filter("all")}>← {t("Back to overview","सारांश पर लौटें","आढाव्याकडे परत")}</button></p>}
                {screen?<section className="js-connected" aria-busy={busy} data-screen={screen}>
                  <h1>{caption(screen,t)}</h1>
                  {error? <button onClick={refresh}>{t("Retry","फिर प्रयास करें","पुन्हा प्रयत्न करा")}</button>:
                  isolated&&["publish","residence","moderation","notices","incidents"].includes(screen)?
                    (screen==="incidents"||["Mira","Dev"].includes(desk.person)?
                    <StaffDestination key={screen} screen={screen} t={t} back={()=>filter("all")} open={id=>{filter("all");setSearch(id);setSelected(id)}}/>:
                    <p>{t("Select an authorised training account for this desk.","अधिकृत प्रशिक्षण खाता चुनें।","अधिकृत प्रशिक्षण खाते निवडा.")}</p>):
                  desk.role==="admin"&&["directory","access","audit","settings"].includes(screen)?
                    <Admin key={screen} start={screen==="audit"?2:screen==="settings"?1:0} desk={desk} t={t} reload={done} catalog={catalog}/>:
                    loaded.screen!==screen?<progress/>:
                    <DeskPage key={screen} desk={desk} catalog={catalog} t={t} screen={screen} selected={selected} select={setSelected} reload={done} safe={safe}
                      dirty={v=>{dirty.current=v}} page={loaded.page} size={loaded.size} move={(n,s)=>{setSize(s);setPage(n);setSelected("")}}
                      search={search} find={v=>{setSearch(v);setPage(1);setSelected("")}}/>}
                </section>:operations ? (
                  person === "admin" ? (
                    <Outcomes catalog={catalog} demo={demo||isolated} t={t} version={version} />
                  ) : (
                    <TaskList
                      desk={desk}
                      t={t}
                      reload={done}
                      version={version}
                      dirty={(v) => {
                        dirty.current = v;
                      }}
                    />
                  )
                ) : admin && person === "admin" ? (
                  <><SafetyNotice report={null} t={t} /><Admin desk={desk} t={t} reload={done} catalog={catalog} /></>
                ) : overview&&!browse ? null : (
                  <div className="rv-layout">
                    <div className="sd-list">
                      {desk.role==="officer"&&<Escalations key={"escalations-"+desk.member} t={t}/>}
                      {desk.role==="officer"&&<SilentCitizens key={"silent-"+desk.member} t={t}/>}
                      {desk.role==="officer"&&<RecurringHotspots key={"hotspots-"+desk.member} t={t}/>}
                      {(desk.role==="officer"||desk.role==="department")&&<LinkedTasks key={desk.member} report={null} t={t} catalog={catalog}/>}
                      <Briefing
                        desk={desk}
                        selected={row?.report}
                        catalog={catalog}
                        t={t}
                        open={openReport}
                      />
                      <section className="rv-card sd-queue">
                        <h2>
                          {person === "worker"
                            ? t("Assigned work", "सौंपे गए काम", "नेमलेली कामे")
                            : t("Case queue", "शिकायत सूची", "तक्रार यादी")}{" "}
                          <small>{desk.total}</small>
                        </h2>

                        {person !== "admin" && <div className="oc-filters" role="group" aria-label={t("Show","दिखाएँ","दाखवा")}>
                          {((person === "officer"
                            ? [["all",t("All","सभी","सर्व")],["view:yourTurn",t("Your turn","आपकी बारी","तुमची पाळी")],["due",t("Overdue","विलंबित","विलंबित")],
                              ["view:repeat",t("Repeat issues","दोहराव","पुनरावृत्ती")],["view:sensitive",t("Sensitive","संवेदनशील","संवेदनशील")]]
                            : person === "worker"
                            ? [["all",t("All","सभी","सर्व")],["ALLOCATED",t("To start","शुरू करें","सुरू करा")],["STARTED",t("In progress","जारी","सुरू")],
                              ["RETURNED",t("Sent back","लौटाए गए","परत आलेली")],["BLOCKED",t("Blocked","रुके हुए","थांबलेली")]]
                            : [["all",t("All","सभी","सर्व")],["view:toAssign",t("To assign","काम सौंपें","काम नेमा")],
                              ["BLOCKED",t("Blocked","रुके हुए","थांबलेली")],["due",t("Overdue","विलंबित","विलंबित")]]
                          ) as [string,string][]).map(([value,label])=>
                            <button type="button" key={value} aria-pressed={tab===value} onClick={()=>filter(value)}>{label}</button>)}
                        </div>}
                        <div className="rv-flex">
                          <input
                            placeholder={t("Search by report number","शिकायत क्रमांक खोजें","तक्रार क्रमांक शोधा")}
                            aria-label={t("Search","खोजें","शोधा")}
                            maxLength={60}
                            value={search}
                            onChange={(e) => {
                              if (safe()) {
                                setPage(1);
                                setSearch(e.target.value);
                                setSelected("");
                              }
                            }}
                          />
                          <select
                            aria-label={t("Stage","चरण","टप्पा")}
                            value={tab}
                            onChange={(e) => filter(e.target.value)}
                          >
                            <option value="all">{t("All stages", "सभी चरण", "सर्व टप्पे")}</option>
                            {person === "officer" && (
                              <option value="checks">
                                {t("My inspections", "मेरे निरीक्षण", "माझ्या तपासण्या")}
                              </option>
                            )}
                            <option value="due">{t("Overdue", "विलंबित", "विलंबित")}</option>
                            <option value="exceptions">{t("Needs attention","ध्यान दें","लक्ष द्या")}</option>
                            {person === "officer" && <>
                              <option value="view:yourTurn">{t("Your turn","आपकी बारी","तुमची पाळी")}</option>
                              <option value="view:repeat">{t("Repeat issues","दोहराव","पुनरावृत्ती")}</option>
                              <option value="view:sensitive">{t("Sensitive","संवेदनशील","संवेदनशील")}</option>
                            </>}
                            {person === "department" && <>
                              <option value="view:toAssign">{t("To assign","काम सौंपें","काम नेमा")}</option>
                              {!tabs.includes("BLOCKED") && <option value="BLOCKED">{t("Blocked","रुके हुए","थांबलेली")}</option>}
                            </>}
                            {person === "worker" && ["RETURNED","BLOCKED"].filter(k=>!tabs.includes(k)).map(k=><option key={k} value={k}>{word(t,k)}</option>)}
                            {tabs.map((k) => (
                              <option key={k} value={k}>
                                {word(t, k)}
                              </option>
                            ))}
                          </select>
                        </div>
                        {desk.cases.map((r) => (
                          <button
                            key={r.report}
                            className="rv-result"
                            aria-pressed={r.report === row?.report}
                            onClick={() => {
                              if (safe()) {
                                setSelected(r.report);
                                setSuccess(false);
                                if (innerWidth < 900)
                                  document.getElementById("rv-case")?.scrollIntoView();
                              }
                            }}
                          >
                            <span>
                              <code>{r.report}</code>{r.department&&!r.protected&&(person==="officer"||person==="admin")&&" · "+publicLabel(t,r.department)}
                            </span>
                            <strong>{caseHeading(t,r)}</strong>
                            {person === "worker" && r.location && <span className="wk-row-place" dir="auto">{placeLabel(r.location)}</span>}
                            {r.related && (r.related.same > 0 || r.related.returned) && <span className="oc-tags">
                              {r.related.same > 0 && <span className="oc-chip" data-tone="soon">+{r.related.same} {t("same","समान","समान")}</span>}
                              {r.related.returned && <span className="oc-chip" data-tone="late">{t("Came back","फिर हुई","पुन्हा झाली")}</span>}
                            </span>}
                            {r.hasSite && (
                              <small className="rv-evidence-tag">
                                {t("Site evidence", "स्थल प्रमाण", "स्थळाचा पुरावा")}
                              </small>
                            )}
                            <span>
                              {word(t, r.stage)} · {dueDate(t,r.due)}
                            </span>
                            {r.ai && <AiRow t={t} ai={r.ai} />}
                          </button>
                        ))}
                        {!row && <p>{t("No matching work.", "कोई कार्य नहीं।", "काम नाही.")}</p>}
                        <ReportPager
                          lang={lang}
                          total={desk.total}
                          page={loaded.page}
                          size={loaded.size}
                          onPage={(n) => {
                            if (safe()) {
                              setPage(n);
                              setSelected("");
                            }
                          }}
                          onSize={(n) => {
                            if (safe()) {
                              setPage(Math.floor(((page - 1) * size) / n) + 1);
                              setSize(n);
                            }
                          }}
                        />
                      </section>
                    </div>
                    {!row && !busy && !error && (
                      <div className="sd-clear">
                        <div aria-hidden="true" />
                        <h2>{t("No matching work.", "कोई कार्य नहीं।", "काम नाही.")}</h2>
                        {(tab !== "all" || search) && (
                          <button onClick={() => filter("all")}>
                            {t("Show all reports", "सभी शिकायतें", "सर्व तक्रारी")}
                          </button>
                        )}
                      </div>
                    )}
                    {row && !busy && !error && (
                      <div id="rv-case">
                        <Progress t={t} key={row.report+row.stage} step={row.stage==="CLOSED"?5:
                          ["QUALITY","VERIFY","RESPONSE","INSPECTION"].includes(row.stage)?4:
                          ["STARTED","BLOCKED","RETURNED","APPEAL","DISPUTED"].includes(row.stage)?3:
                          row.stage==="ALLOCATED"?2:["ASSIGNED","ACKNOWLEDGED"].includes(row.stage)?1:0}/>
                        <div className="rv-flex sd-browse">
                          <strong>
                            {person === "worker"
                              ? t("Work order", "कार्य आदेश", "कामाचा आदेश")
                              : t("Case detail", "शिकायत विवरण", "तक्रारीचा तपशील")}
                          </strong>
                          <button
                            disabled={busy || (page === 1 && idx <= 0)}
                            onClick={() => navigate(idx - 1)}
                          >
                            ‹ {t("Previous", "पिछला", "मागील")}
                          </button>
                          <span>
                            {(loaded.page - 1) * loaded.size + idx + 1} / {desk.total}
                          </span>
                          <button
                            disabled={busy || (page - 1) * size + idx + 1 >= desk.total}
                            onClick={() => navigate(idx + 1)}
                          >
                            {t("Next", "अगला", "पुढील")} ›
                          </button>
                        </div>
                        <CaseActions
                          key={desk.member + "-" + row.report + "-" + row.revision}
                          desk={desk}
                          row={row}
                          t={t}
                          catalog={catalog}
                          reload={done}
                          open={openReport}
                          dirty={(v) => {
                            dirty.current = v;
                          }}
                        />
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function DemoRoles({
  members,
  desk,
  departments,
  unit,
  onUnit,
  t,
  busy,
  enter,
}: {
  members: Membership[];
  desk: Desk;
  departments: Catalog["departments"];
  unit: string;
  onUnit: (value: string) => void;
  t: Copy;
  busy: boolean;
  enter: (member: string) => void;
}) {
  const icons = {
    officer: ClipboardCheck,
    department: Building2,
    worker: HardHat,
    admin: ShieldCheck,
  };
  const available = members.filter((m) => !m.department || m.department === unit);
  const primary = (Object.keys(icons) as Membership["role"][]).map(
    (role) =>
      available.find((m) => m.role === role && m.id === desk.member) ??
      available.find((m) => m.role === role),
  );
  return (
    <section className="rv-card rv-roles">
      <a href="/" target="_blank" rel="noopener noreferrer">
        {t("New citizen report", "नई शिकायत", "नवीन तक्रार")} ↗
      </a>
      <div className="rv-flex">
        <strong>{t("Demo", "डेमो", "डेमो")}</strong>
        <select
          aria-label={word(t, "department")}
          disabled={busy}
          value={unit}
          onChange={(e) => onUnit(e.target.value)}
        >
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.id} · {d.name}
            </option>
          ))}
        </select>
        <select
          aria-label={t("All demo accounts", "सभी डेमो खाते", "सर्व डेमो खाती")}
          value=""
          disabled={busy}
          onChange={(e) => enter(e.target.value)}
        >
          <option disabled value="">
            {t("More accounts", "अन्य खाते", "इतर खाती")}
          </option>
          {available.map((m) => (
            <option key={m.id} disabled={m.id === desk.member} value={m.id}>
              {m.person} · {word(t, m.role)}
            </option>
          ))}
        </select>
      </div>
      <div className="rv-personas">
        {primary.map((m) => {
          if (!m) return null;
          const Icon = icons[m.role];
          return (
            <button
              key={m.id}
              disabled={busy || desk.member === m.id}
              aria-pressed={desk.member === m.id}
              onClick={() => enter(m.id)}
            >
              <Icon aria-hidden size={21} />
              <span>
                {word(t, m.role)}
                <small>{m.person}</small>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
