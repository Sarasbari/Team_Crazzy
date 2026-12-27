"use client";
import { caseHeading, catalogLabel } from "@/lib/i18n/catalog";
import { useEffect, useState } from "react";
import {
  api,
  actionLabel,
  word,
  date,
  explain,
  type Row,
  type Desk,
  type Copy,
  type Catalog,
} from "./model";
import {ProofPreview} from "./completion";
import { Vault } from "./vault";
import { Timeline } from "./citizen";
import { Evidence,type Attachment } from "../citizen/evidence";
import { SiteView } from "./site";
import { TaskList } from "./operations";

import {RoutingReview} from "./staff-tools";
export function actions(d: Desk, r: Row, nowMs?: number): string[] {
  if (d.role === "admin") return r.stage === "CLOSED" ? [] : ["ESCALATE"];
  const workflow: Record<string, Record<string, string[]>> = {
    officer: {
      ROUTING: r.protected ? ["ASSIGN"] : ["ASSIGN", "ASK"],
      MISROUTED: ["ASSIGN"],
      VERIFY: r.disputed ? ["REWORK"] : ["VERIFY", "REWORK"],
      DISPUTED: ["REINSPECT", "REWORK"],
      APPEAL: ["UPHOLD","REINSPECT", "REWORK"],
      INSPECTION: ["REWORK"],
      RESPONSE: [
        ...(r.deadline &&
        nowMs !== undefined &&
        Date.parse(r.deadline) <= nowMs &&
        !r.protected &&
        !r.escalated &&
        !r.disputed
          ? ["ADMIN_CLOSE"]
          : []),
        "REINSPECT",
      ],
    },
    department: {
      ASSIGNED: ["ACCEPT", "RETURN"],
      ACKNOWLEDGED: ["ALLOCATE"],
      BLOCKED: ["ALLOCATE"],
      ALLOCATED: ["ALLOCATE"],

    },
    worker: {
      ALLOCATED: ["START", "BLOCK"],
      RETURNED: ["START"],
      BLOCKED: ["START"],
      STARTED: [
        "SUBMIT",
        "BLOCK",
        ...(!r.protected ? ["PHOTO"] : []),
      ],
    },
  };
  return workflow[d.role]?.[r.stage] ?? [];
}
export function CaseActions({
  desk,
  row,
  t,
  catalog,
  reload,
  dirty,
  initial,
}: {
  initial?: string;
  desk: Desk;
  row: Row;
  t: Copy;
  catalog: Catalog;
  reload: () => void;
  dirty: (flag: boolean) => void;
}) {
  const [nowMs] = useState(() => Date.now());
  const [action, setAction] = useState(()=>initial&&actions(desk,row,nowMs).includes(initial)?initial:"");
  const [hours, setHours] = useState(48);
  const [outcome, setOutcome] = useState("UNKNOWN");
  const [note, setNote] = useState("");
  const def = catalog.categories.find((c) => c.id === row.category)?.department;
  const [dept, setDept] = useState(def);
  const [clips,saveClips]=useState<Attachment[]>([]);
  const [exception,setException]=useState("");
  const repair=!row.protected && /^C0(01|02|03|06|07|08|09|10|11|12|16|20|21|23|27)$/.test(row.category);
  const missing=["before","after"].filter(stage=>!row.photos?.some(x=>x.kind===stage));
  const [worker, setWorker] = useState("");
  const [site, setSite] = useState("");
  const [relation, setRelation] = useState("NEW");
  const [image, setImage] = useState("");
  const [kind, setKind] = useState("before");
  const [capture, setCapture] = useState("");
  const [preview, setPreview] = useState<{
    id: string;
    kind: string;
    capturedAt: string;
    shareable: boolean;
    checksum: string;
  }>();
  const [masks,mask]=useState<Record<string,[number,number][]>>({});
  const [removing,remove]=useState(false);
  const [release, setRelease] = useState<Record<string, string>>({});
  const [view, setView] = useState("");
  useEffect(() => {
    if (!view) return;
    const hide = () => setView("");
    const timer = setTimeout(hide, 60000);
    document.addEventListener("visibilitychange", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [view]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [key, setKey] = useState(()=>initial?String(crypto.randomUUID()):"");
  const mustNote =
    [
      "CHECK",
      "ASK",
      "RETURN",
      "REWORK",
      "SUBMIT",
      "SEND_BACK",
      "BLOCK",
      "UPHOLD",
      "REINSPECT",
      "ADMIN_CLOSE",
      "ESCALATE",
    ].includes(action) ||
    (action === "ASSIGN" && (dept !== def || ["C028", "C029"].includes(row.category))) ||
    (action === "ALLOCATE" && relation === "REINSPECT");
  const needSite =
    action === "ALLOCATE" &&
    !row.job &&
    row.category === "C007" &&
    row.department === "D003" &&
    !row.protected;
  function begin(a: string) {
    setError("");
    saveClips([]);setException("");setAction(a);
    dirty(!!a);
    setNote("");
    setKey(crypto.randomUUID());
    setImage("");
  }
  const choices = desk.roster
    ?.filter((w) => (!row.protected || w.clearance) && desk.loads?.[w.id] !== undefined)
    .sort((a, b) => desk.loads![a.id]! - desk.loads![b.id]!);
  const suggested = choices?.[0];
  async function submit(quick = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api({
        op: "command",
        report: row.report,
        revision: row.revision,
        key: quick ? crypto.randomUUID() : key,
        action: quick ? "START" : action,
        ...(action === "VERIFY" && Object.keys(release).length
          ? { release: Object.values(release) }
          : {}),
        note:action==="VERIFY"&&!note.trim()?t("Work completed","कार्य पूर्ण","काम पूर्ण"):note,
        ...(action==="VERIFY"&&release.before&&release.after?{publish:true,masks}:{}),
        ...(action === "CHECK" ? { hours, outcome } : {}),
        ...(action === "ASSIGN" ? { department: dept } : {}),
        ...(action === "ALLOCATE" ? { worker } : {}),
        ...(needSite ? { site, relation } : {}),
        ...(action==="SUBMIT"?{clip:clips[0]?.src,exception:repair||!missing.length?undefined:exception}:{}),
        ...(action === "PHOTO" ? { image, kind, capturedAt: capture || undefined } : {}),
      });
      begin("");
      reload();
    } catch (e) {
      setError(explain(e, t));
    } finally {
      setBusy(false);
    }
  }
  const list = actions(desk, row, nowMs);
  const hoursLeft=Math.ceil((Date.parse(row.due)-nowMs)/3600000);
  const elapsed=Math.max(0,Math.min(100,Math.round(100*(1-hoursLeft/(24*row.days)))));
  return (
    <section className="rv-card rv-detail" aria-label={t("Case detail","शिकायत विवरण","तक्रारीचा तपशील")}>
      <div className="rv-flex">
        <code>{row.report}</code>
        <span className="rv-status">{word(t, row.stage)}</span>
      </div>
      <h2>{caseHeading(t,row)}</h2>
      <p>
        {[
          row.category,
          catalogLabel(t,row.department??""),
          row.location && t("Routing area", "क्षेत्र", "क्षेत्र") + " · " + row.location,
        ]
          .filter(Boolean)
          .join(" · ")}{" "}
        · {row.days} {t("days", "दिन", "दिवस")}
      </p>
      {row.due&&row.days>0&&row.stage!=="CLOSED"&&Number.isFinite(hoursLeft)&&<div className="pn-clock">
        <span>{t("Service deadline","सेवा समय सीमा","सेवेची मुदत")} · {elapsed}% {t("elapsed","बीता","कालावधी पूर्ण")}</span>
        <progress style={{accentColor:elapsed>=90?"#b94320":"#165b50"}} aria-label={t("Time used","बीता समय","गेलेला वेळ")} value={elapsed} max="100"/>
        <b>{hoursLeft<=0?t("Due or overdue","समय समाप्त","मुदत संपली"):hoursLeft+" "+t("hours left","घंटे शेष","तास शिल्लक")}</b>
      </div>}
      {desk.role==="department"&&suggested&&list.includes("ALLOCATE")&&<div className="pn-fold">
        <strong>{t("Lowest current workload","सबसे कम कार्यभार","सर्वात कमी काम")} · {suggested.person}</strong>
        <p>{desk.loads?.[suggested.id]} {t("active. Confirm availability before allocation.","सक्रिय। उपलब्धता जाँचें।","सक्रिय. उपलब्धता तपासा.")}</p>
      </div>}
      {desk.role==="worker"&&row.stage==="STARTED"&&repair&&<div className="pn-fold">
        <strong>{t("Site evidence","स्थल प्रमाण","स्थळाचा पुरावा")}</strong>
        <div className="pn-controls">{["before","after"].map(k=><span key={k} className={missing.includes(k)?"":"pn-stamp"}>
          {missing.includes(k)?"○ ":"✓ "}{k==="before"?t("Before photo","पहले","आधी"):t("After photo","बाद में","नंतर")}</span>)}</div>
        <small>{t("An officer verifies the repair.","अधिकारी जाँच करेंगे।","अधिकारी तपासणी करतील.")}</small>
      </div>}
      {desk.role === "officer" && row.stage === "ROUTING" && (
        <div className="rv-guidance">
          {row.category==="C001"&&<p>{t("Confirm road ownership before dispatch. If unclear, refer to district coordination.","सड़क का स्वामित्व जाँचें। अस्पष्ट होने पर जिला समन्वय से संपर्क करें।","रस्त्याची मालकी तपासा. शंका असल्यास जिल्हा समन्वयाकडे पाठवा.")}</p>}
          {t("Suggested by category", "श्रेणी के अनुसार", "श्रेणीनुसार")} ·{" "}
          {catalog.departments.find((d) => d.id === def)?.name ?? def}
        </div>
      )}
      {!!row.nearby?.length && (
        <div className="rv-guidance">
          <strong>
            {t(
              "Possible duplicates · same category within 250 m",
              "250 मीटर के भीतर समान शिकायत",
              "२५० मीटरमधील समान तक्रार",
            )}
          </strong>
          {row.nearby.map((x) => (
            <p key={x.report}>
              {x.report} · {x.meters} m · {word(t, x.stage)}
            </p>
          ))}
          <small>
            {t(
              "Compare these reports before assignment. No automatic merge.",
              "भेजने से पहले जाँचें।",
              "वाटपाआधी तपासा.",
            )}
          </small>
        </div>
      )}
      {desk.trainingPeople&&desk.role==="officer"&&!row.protected&&<RoutingReview key={row.report} t={t} row={row} catalog={catalog}/>}
      {row.waitingDay&&<p className="rv-alert">{t("Awaiting your review for over 24 hours","24 घंटे से लंबित","२४ तासांपासून प्रलंबित")}</p>}
      {row.reporter&&desk.role==="officer"&&!row.protected&&<div className="pc-portrait">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {row.portrait?<img width="52" height="52" alt="" src={row.portrait}/>:<strong>{row.reporter.split(" ").map(n=>n[0]).join("")}</strong>}
        {t("Reported by","शिकायतकर्ता","तक्रारदार")} · {row.reporter}</div>}
      {row.description && <blockquote>{row.description}</blockquote>}
      {(row.hasSite||(["APPEAL","DISPUTED"].includes(row.stage)&&desk.role==="officer")) && !row.protected && desk.role !== "admin" && (
        <SiteView report={row.report} t={t} />
      )}
      {row.protected && (
        <p role="note">
          {t(
            "Protected referral. Use the approved specialist channel. Do not attach identifying evidence.",
            "सुरक्षित मामला। निजी जानकारी न जोड़ें।",
            "संरक्षित प्रकरण. वैयक्तिक माहिती देऊ नका.",
          )}
        </p>
      )}
      <dl>
        <dt>{t("Observed", "घटना", "घटना")}</dt>
        <dd>{date(row.observed,t)} IST</dd>
        <dt>{t("Due", "अंतिम तिथि", "अंतिम मुदत")}</dt>
        <dd>{date(row.due,t)}</dd>
        {row.job && (
          <>
            <dt>{t("Work order", "कार्य आदेश", "कामाचा आदेश")}</dt>
            <dd>
              #{row.job.slice(0, 8)} {row.site}
            </dd>
          </>
        )}
        {row.previous && (
          <>
            <dt>{t("Previous work", "पिछला कार्य", "मागील काम")}</dt>
            <dd>#{row.previous.slice(0, 8)}</dd>
          </>
        )}
        {row.note && (
          <>
            <dt>{t("Note", "नोट", "टीप")}</dt>
            <dd>{row.note}</dd>
          </>
        )}
        {row.proof && (
          <>
            <dt>{t("Evidence", "प्रमाण", "पुरावा")}</dt>
            <dd>{row.proof}</dd>
          </>
        )}
        {row.deadline && (
          <>
            <dt>{t("Reply by", "उत्तर तिथि", "उत्तर मुदत")}</dt>
            <dd>{date(row.deadline,t)}</dd>
          </>
        )}
      </dl>
      {row.checks?.map((check) => (
        <p key={check.hours}>
          {check.hours} h · {date(check.due,t)} IST{" "}
          {check.outcome
            ? word(t, check.outcome)
            : check.mine &&
              !row.disputed &&
              !action && (
                <button
                  disabled={!check.ready}
                  onClick={() => {
                    setHours(check.hours);
                    begin("CHECK");
                  }}
                >
                  {word(t, "CHECK")}
                </button>
              )}
        </p>
      ))}
      {row.escalated && (
        <p role="alert">{t("Escalated for attention", "वरिष्ठ समीक्षा", "वरिष्ठ तपासणी")}</p>
      )}
      {row.disputed && (
        <p role="alert">
          {t(
            "Shared proof disputed. Check the site again.",
            "प्रमाण पर आपत्ति। फिर जाँचें।",
            "पुरावा विवादित. पुन्हा तपासा.",
          )}
        </p>
      )}
      {desk.role==="worker"&&row.photos?.length?<ProofPreview key={row.report+row.revision} row={row} t={t}/>:null}
      {desk.role==="worker"&&row.stage==="VERIFY"&&<p className="p9-stamp" role="status">{t("Sent to officer · Awaiting completion","अधिकारी को भेजा","अधिकाऱ्याकडे पाठवले")}</p>}
      {row.photos?.map((p, i) => (
        <button
          key={p.id}
          onClick={async () => {
            try {
              const result = await api<{
                image: string;
                capturedAt: string;
                shareable: boolean;
                checksum: string;
              }>({
                op: "image",
                report: row.report,
                image: p.id,
              });
              setPreview({
                id: p.id,
                kind: p.kind,
                capturedAt: result.capturedAt,
                shareable: result.shareable,
                checksum: result.checksum,
              });
              setView(result.image);
            } catch (e) {
              setError(explain(e, t));
            }
          }}
        >
          {p.kind==="before"?t("before","पहले","पूर्वी"):p.kind==="after"?t("after","बाद","नंतर"):p.kind} · {i + 1}
        </button>
      ))}
      {view && (
        <div>
          {preview && (
            <p>
              {date(preview.capturedAt,t)} IST · SHA-256 {preview.checksum.slice(0, 16)}…
            </p>
          )}
          {preview?.shareable &&
            desk.role === "officer" &&
            row.stage === "VERIFY" &&
            !row.protected && (
              <label className="rv-flex">
                <input
                  type="checkbox"
                  checked={release[preview.kind] === preview.id}
                  onChange={(e) => {
                    const next = { ...release };
                    if (e.target.checked) next[preview.kind] = preview.id;
                    else delete next[preview.kind];
                    setRelease(next);
                    dirty(!!Object.keys(next).length);
                  }}
                />
                {t(
                  "Safe for Community and My Cases. No faces, private documents, addresses or plates.",
                  "निजी विवरण नहीं हैं। समुदाय और नागरिक को दिखाएँ।",
                  "खाजगी माहिती नाही. समुदाय व नागरिकाला दाखवा.",
                )}
              </label>
            )}
          {desk.role==="worker"&&row.stage==="STARTED"&&preview&&<button type="button" disabled={removing} onClick={async()=>{
            if(!confirm(t("Remove this photo? You can add a replacement.","फ़ोटो हटाएँ?","फोटो हटवायचा?")))return;
            remove(true);
            try{await api({op:"command",report:row.report,revision:row.revision,key:crypto.randomUUID(),action:"REMOVE_PHOTO",proofId:preview.id});
              setView("");reload()}catch(e){setError(explain(e,t))}finally{remove(false)}
          }}>{t("Remove photo","फोटो हटाएँ","फोटो हटवा")}</button>}
          <button onClick={() => setView("")}>× {t("Close", "बंद", "बंद")}</button>
          {preview?.shareable&&desk.role==="officer"&&row.stage==="VERIFY"&&<p>
            {t("Tap private details to cover them before publishing.","निजी विवरण ढकने के लिए टैप करें।","खासगी तपशील झाकण्यासाठी टॅप करा.")}
            <button type="button" onClick={()=>mask({...masks,[preview.id]:[]})}>{t("Clear covers","आवरण हटाएँ","आवरण काढा")}</button>
          </p>}
          <div className="p9-mask" onClick={e=>{
            if(!preview?.shareable||desk.role!=="officer"||row.stage!=="VERIFY")return;
            const rect=e.currentTarget.getBoundingClientRect();
            const points=masks[preview.id]??[];
            if(points.length<40)mask({...masks,[preview.id]:[...points,[(e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height]]});
          }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={"data:image/jpeg;base64," + view} alt={t("Private task evidence","निजी कार्य प्रमाण","खाजगी पुरावा")} />
            {preview&&masks[preview.id]?.map(([x,y],i)=><i key={i} style={{top:Math.min(80,Math.max(0,y*100-10))+"%",left:Math.min(80,Math.max(0,x*100-10))+"%"}}/>)}
          </div>
        </div>
      )}
      {desk.role==="worker"&&!action&&!row.protected&&<section className="pc-portrait">
        {(["before","after"] as const).map(stage=><button key={stage} type="button" disabled={!list.includes("PHOTO")} onClick={()=>{begin("PHOTO");setKind(stage)}}>
          {missing.includes(stage)?"+ ":"✓ "}{stage==="before"?t("Before photo","पहले का फोटो","पूर्वीचा फोटो"):t("After photo","बाद का फोटो","नंतरचा फोटो")}</button>)}
        {list.includes("START")&&<small>{t("Start work to add photos","फोटो के लिए काम शुरू करें","फोटोसाठी काम सुरू करा")}</small>}
      </section>}
      {!action ? (
        <div className="rv-flex">
          {list.map((a, i) => (
            <button
              data-action={a}
              key={a}
              className={!i ? "rv-primary" : ""}
              disabled={busy}
              onClick={() => (a === "START" ? void submit(true) : begin(a))}
            >
              {actionLabel(t, a)}
            </button>
          ))}
        </div>
      ) : (
        <form
          className="rv-confirm"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          onChange={() => {dirty(true);setKey(crypto.randomUUID())}}
        >
          <strong>
            {actionLabel(t, action)} · {row.report}
          </strong>
          {action==="SUBMIT"&&<p>{t("Review your evidence above. Approved photos will appear in Community. Avoid faces, plates and private details.","फ़ोटो जाँचें। स्वीकृत फ़ोटो सार्वजनिक होंगे।","फोटो तपासा. मंजूर फोटो सार्वजनिक होतील.")}</p>}
          {action === "VERIFY" && (
            <p>
              {t("Safe photos for Community and My Cases", "स्वीकृत तस्वीरें", "मंजूर फोटो")} ·{" "}
              {Object.keys(release).join(", ") || "0"}
            </p>
          )}
          {action === "ALLOCATE" && suggested && (
            <button
              type="button"
              onClick={() => {
                setWorker(suggested.id);
                setKey(crypto.randomUUID());
              }}
            >
              {t("Use least loaded worker", "कम कार्यभार वाला कर्मचारी", "कमी काम असलेला कर्मचारी")}{" "}
              · {suggested.person} ({desk.loads?.[suggested.id]})
            </button>
          )}
          {action === "CHECK" && (
            <label>
              {hours} h
              <select value={outcome} onChange={(e) => setOutcome(e.target.value)}>
                {["CLEAN", "DIRTY", "UNKNOWN", "MISSED"].map((k) => (
                  <option key={k} value={k}>
                    {word(t, k)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {action === "ASSIGN" && (
            <label>
              {word(t, "department")}
              <select
                disabled={row.protected}
                value={dept}
                onChange={(e) => setDept(e.target.value)}
              >
                {catalog.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.id} · {d.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {action === "ALLOCATE" && (
            <label>
              {word(t, "worker")}
              <select
                required
                name="worker"
                value={worker}
                onChange={(e) => setWorker(e.target.value)}
              >
                <option value="">{t("Select assignee", "कर्मचारी चुनें", "कर्मचारी निवडा")}</option>
                {choices.map((w) => (
                  <option value={w.id} key={w.id}>
                    {w.person}
                  </option>
                ))}
              </select>
            </label>
          )}
          {needSite && (
            <>
              <label>
                {t("Confirmed landmark and entrance", "सटीक स्थान", "नेमके ठिकाण")}
                <input
                  name="site"
                  required
                  minLength={2}
                  maxLength={100}
                  value={site}
                  onChange={(e) => setSite(e.target.value)}
                />
              </label>
              <label>
                {t("Site decision", "स्थान निर्णय", "स्थळ निर्णय")}
                <select
                  value={relation}
                  name="relation"
                  onChange={(e) => setRelation(e.target.value)}
                >
                  <option value="NEW">{t("Separate job", "अलग कार्य", "स्वतंत्र काम")}</option>
                  <option value="SHARE">
                    {t("Same site and active crew", "वही स्थान और दल", "तेच ठिकाण आणि पथक")}
                  </option>
                  <option value="RECUR">
                    {t(
                      "Returned after verified cleanup",
                      "सफाई के बाद फिर आया",
                      "सफाईनंतर पुन्हा आले",
                    )}
                  </option>
                  <option value="REINSPECT">{word(t, "INSPECTION")}</option>
                </select>
              </label>
            </>
          )}
          {action==="SUBMIT"&&<>
            {repair&&missing.length>0&&<p role="alert">{t("Add both before and after photos first.","पहले और बाद के फोटो दें","पूर्वीचा आणि नंतरचा फोटो द्या")}</p>}
            {!repair&&missing.length>0&&<label>{t("Why are photos not applicable?","फ़ोटो क्यों लागू नहीं हैं?","फोटो का लागू नाहीत?")}<input required minLength={5} maxLength={200} value={exception} onChange={e=>setException(e.target.value)}/></label>}
            {!row.protected&&<Evidence t={t} items={clips} change={saveClips} videoOnly/>}
          </>}
          {action === "PHOTO" ? (
            <>
              <label>
                {t("Evidence stage", "प्रमाण प्रकार", "पुरावा प्रकार")}
                <select value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="before">{t("Before","पहले","पूर्वी")}</option>
                  <option value="after">{t("After","बाद","नंतर")}</option>
                </select>
              </label>
              <label>
                {t(
                  "Officers may share approved photos with the citizen. Avoid faces and addresses · max 1.7 MB",
                  "स्वीकृत तस्वीर नागरिक देख सकते हैं। चेहरा या पता न दिखाएँ · 1.7 MB",
                  "मंजूर फोटो नागरिक पाहू शकतात. चेहरे व पत्ते टाळा · 1.7 MB",
                )}
                <input
                  type="file"
                  required={!image}
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    setImage("");
                    const file = e.target.files?.[0];
                    if (!file || file.size > 1700000) {
                      setError("Image exceeds 1.7 MB");
                      return;
                    }
                    const reader = new FileReader();
                    reader.onload = () => {
                      setError("");
                      setImage(String(reader.result));
                      setCapture(new Date().toISOString());
                    };
                    reader.readAsDataURL(file);
                  }}
                />
              </label>
            </>
          ) : (
            <label>
              {["ASK", "VERIFY"].includes(action) && !row.protected
                ? t("Citizen-facing message", "नागरिक संदेश", "नागरिक संदेश")
                : t(
                    "Instructions, reason or service reference",
                    "निर्देश या कारण",
                    "सूचना किंवा कारण",
                  )}
              {mustNote ? " *" : ""}
              <textarea
                name="note"
                required={mustNote}
                maxLength={800}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          )}
          {desk.role === "worker" && (
            <>
              {action === "PHOTO" && image && (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img alt="Review evidence" src={image} style={{ maxHeight: 220 }} />
                </>
              )}
              <Vault
                t={t}
                scope={["work", desk.member, row.report, row.job, action].join(":")}
                data={{ image, kind, capture, note }}
                restore={(d) => {
                  setImage(d.image);
                  setKind(d.kind);
                  setCapture(d.capture);
                  setNote(d.note);
                  setKey(crypto.randomUUID());
                }}
              />
            </>
          )}
          <div className="rv-flex">
            <button
              className="rv-primary"
              disabled={busy || (action==="VERIFY"&&Object.keys(release).length===1) || (action==="SUBMIT"&&repair&&missing.length>0) || (action === "PHOTO" && !image) || (mustNote && !note.trim())}
            >
              {t("Confirm", "पुष्टि करें", "पुष्टी करा")}
            </button>
            <button type="button" disabled={busy} onClick={() => begin("")}>
              {t("Cancel", "रद्द करें", "रद्द करा")}
            </button>
          </div>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {row.job && desk.role === "department" && !action && (
        <TaskList
          desk={desk}
          row={row}
          t={t}
          reload={reload}
          version={row.revision}
          dirty={dirty}
        />
      )}
      <Timeline row={row} t={t} />
    </section>
  );
}
