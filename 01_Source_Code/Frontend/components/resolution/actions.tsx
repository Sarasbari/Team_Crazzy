"use client";
import { redactContacts } from "@/lib/privacy/redact";
import { SafetyNotice } from "./safety-notice";
import { LinkedTasks } from "./linked-tasks";
import { CaseSteps, HandOver, useCaseSteps } from "./case-steps";
import { DuplicatePanel, useDuplicate } from "./duplicate";
import {dueDate} from "./staff-copy";
import {IntakeBrief} from "./intake-brief";
import {CaseFacts,DueChip,NextStep,RelatedReports,placeLabel} from "./officer-case";
import {departmentTurn,officerTurn,overdueDays} from "@/lib/engines/related-reports";
import {AssignWorker,departmentHeadline} from "./department-case";
import {CitizenAdditions} from "./citizen-additions";
import {Checklist,NoteHelpers,WorkerCard,WorkerPhoto} from "./worker-case";
import {instructionLines} from "@/lib/engines/work-job";
import {publicLabel} from "../citizen/public-label";
import { caseHeading, catalogLabel } from "@/lib/i18n/catalog";
import { Fragment, useEffect, useState } from "react";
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
import {EvidencePanel,useRepairEvidence} from "./evidence-panel";
import {photosHoldCompletion,repairAdvice,type Language} from "@/lib/engines/evidence-advice";
import { Vault } from "./vault";
import { Timeline } from "./citizen";
import { Evidence,type Attachment } from "../citizen/evidence";
import { SiteView } from "./site";
import { TaskList } from "./operations";

import {RoutingReview} from "./staff-tools";
import {actions,proposals} from "@/lib/engines/staff-actions";
import {CaseGuide} from "./case-guide";
export {actions};
const instructionLabel = (t: Copy, action: NonNullable<Row["instructions"]>[number]["action"]) =>
  ({
    ASSIGN: t("Officer’s instructions", "अधिकारी के निर्देश", "अधिकाऱ्यांच्या सूचना"),
    ALLOCATE: t("Department’s instructions", "विभाग के निर्देश", "विभागाच्या सूचना"),
    REWORK: t("Sent back for rework", "दोबारा काम के लिए लौटाया", "पुन्हा कामासाठी परत पाठवले"),
    REINSPECT: t("Reinspection ordered", "दोबारा जाँच का आदेश", "पुन्हा तपासणीचा आदेश"),
    SEND_BACK: t("Sent back for rework", "दोबारा काम के लिए लौटाया", "पुन्हा कामासाठी परत पाठवले"),
  })[action];
export function CaseActions({
  desk,
  row,
  t,
  catalog,
  reload,
  dirty,
  initial,
  open,
}: {
  initial?: string;
  /** Jumps to another case, when the host can. */
  open?: (report: string) => void;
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
  // Until the officer types, the rework note follows what is wrong with the photos.
  const [typed, setTyped] = useState(false);
  const [category, setCategory] = useState(row.category);
  const def = catalog.categories.find((c) => c.id === category)?.department;
  const [dept, setDept] = useState(def);
  const recategorised = action === "ASSIGN" && category !== row.category;
  const [clips,saveClips]=useState<Attachment[]>([]);
  const [exception,setException]=useState("");
  const mode=catalog.categories.find((c) => c.id === row.category)?.evidence;
  const repair=!row.protected && (mode ? mode==="before_after" : /^C0(01|02|03|06|07|08|09|10|11|12|16|20|21|23|27)$/.test(row.category));
  const missing=["before","after"].filter(stage=>!row.photos?.some(x=>x.kind===stage));
  const [worker, setWorker] = useState("");
  const [site, setSite] = useState("");
  const [relation, setRelation] = useState("NEW");
  const [image, setImage] = useState("");
  const [kind, setKind] = useState("before");
  const [capture, setCapture] = useState("");
  const [device, setDevice] = useState<{latitude:number;longitude:number;accuracy:number}>();
  const [live, setLive] = useState(false);
  const [reassigning, reassign] = useState(false);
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
  const reviewEvidence=desk.role==="officer"&&["VERIFY","UPHOLD"].includes(action)&&row.assessments?.some(x=>x.state!=="related");
  const mustNote = reviewEvidence||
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
    (action === "ASSIGN" && (recategorised || dept !== def || ["C028", "C029"].includes(category))) ||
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
    setTyped(false);
    setCategory(row.category);
    setDept(catalog.categories.find((c) => c.id === row.category)?.department);
    setKey(crypto.randomUUID());
    setImage("");
    setDevice(undefined);
    setLive(false);
  }
  const choices = desk.roster
    ?.filter((w) => (!row.protected || w.clearance) && desk.loads?.[w.id] !== undefined)
    .sort((a, b) => desk.loads![a.id]! - desk.loads![b.id]!);
  const suggested = choices?.[0];
  const language = t("en", "hi", "mr") as Language;
  const evidenceShown = (desk.role === "officer" || desk.role === "department") && !!row.job && !row.protected;
  const evidence = useRepairEvidence(evidenceShown ? row.report : null, row.revision, language);
  const retake = evidence.data ? repairAdvice(evidence.data, caseHeading(t, row), language).retake.join("\n").slice(0, 800) : "";
  const written = desk.role === "officer" && action === "REWORK" && !typed ? retake : note;
  // The officer must not complete a case before the photo comparison has had its say.
  const comparing = action === "VERIFY" && evidence.pending;
  async function photoHold() {
    const fresh = await evidence.refresh();
    if (!fresh || !photosHoldCompletion(fresh)) return "";
    const { problems } = repairAdvice(fresh, caseHeading(t, row), language);
    return [
      t("Not completed.", "पूरा नहीं हुआ।", "पूर्ण झाले नाही."),
      ...problems,
      t("Send it back for rework, or see “Repair evidence check”. No changes saved.",
        "दोबारा काम के लिए लौटाएँ, या “मरम्मत प्रमाण जाँच” देखें। कोई बदलाव सहेजा नहीं गया।",
        "पुन्हा कामासाठी परत पाठवा, किंवा “दुरुस्ती पुरावा तपासणी” पाहा. कोणताही बदल जतन झाला नाही."),
    ].join(" ");
  }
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
        note:action==="VERIFY"&&!reviewEvidence&&!written.trim()?t("Work completed","कार्य पूर्ण","काम पूर्ण"):written,
        ...(action==="VERIFY"&&release.before&&release.after?{publish:true,masks}:{}),
        ...(action === "CHECK" ? { hours, outcome } : {}),
        ...(action === "ASSIGN" ? { department: dept } : {}),
        ...(recategorised ? { category } : {}),
        ...(action === "ALLOCATE" ? { worker } : {}),
        ...(needSite ? { site, relation } : {}),
        ...(action==="SUBMIT"?{clip:clips[0]?.src,exception:repair||!missing.length?undefined:exception}:{}),
        ...(action === "PHOTO" ? { image, kind, capturedAt: capture || undefined, device, ...(live ? { live: true } : {}) } : {}),
      });
      begin("");
      reload();
    } catch (e) {
      // A refusal has several causes; the photos are named only when they are the cause.
      const held = !quick && action === "VERIFY" && e instanceof Error && e.message === "422" ? await photoHold() : "";
      setError(held || explain(e, t));
    } finally {
      setBusy(false);
    }
  }
  // While another department is still to work, the officer hands the case on instead of completing it.
  const relay=useCaseSteps(desk.role==="officer"&&!row.protected?row.report:null,row.revision);
  const handOver=row.stage==="VERIFY"?relay.waiting:undefined;
  const duplicate=useDuplicate(desk.role==="officer"&&!row.protected?row.report:null,row.revision);
  // A duplicate is upheld or reopened; no other move is allowed until it is reopened.
  const list = actions(desk, row, nowMs).filter(a=>!(relay.waiting&&a==="VERIFY")&&!(duplicate?.duplicateOf&&a!=="UPHOLD"));
  const hoursLeft=Math.ceil((Date.parse(row.due)-nowMs)/3600000);
  const place=placeLabel(row.location);
  const unit=row.department&&(desk.role==="officer"||desk.role==="admin")?publicLabel(t,row.department):"";
  // On a duplicate, upholding an appeal keeps it closed; nothing was completed.
  const named=(a:string)=>duplicate?.duplicateOf&&a==="UPHOLD"
    ?t("Keep it closed","बंद ही रखें","बंदच ठेवा"):actionLabel(t,a);
  const actionArea = <>
      {!action ? (
        <div className="rv-flex">
          {list.filter(a=>a!=="PHOTO"||desk.role!=="worker"||row.protected).map((a, i) => (
            <button
              data-action={a}
              key={a}
              className={!i&&!handOver ? "rv-primary" : ""}
              disabled={busy}
              onClick={() => (a === "START" ? void submit(true) : begin(a))}
            >
              {named(a)}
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
            {named(action)} · {row.report}
          </strong>
          {reviewEvidence&&<p role="alert">{t("Check the flagged evidence and explain your decision in the note before confirming.","चिह्नित प्रमाण जाँचें और निर्णय का कारण लिखें।","चिन्हांकित पुरावा तपासा व निर्णयाचे कारण लिहा.")}</p>}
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
          {action === "ASSIGN" && !row.protected && (
            <label>
              {t("Type of problem", "समस्या का प्रकार", "समस्येचा प्रकार")}
              <select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setDept(catalog.categories.find((c) => c.id === e.target.value)?.department);
                }}
              >
                {catalog.categories
                  .filter((c) => c.id === row.category || !c.protected)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {catalogLabel(t, c.id, c.name)}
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
            {!repair&&mode!=="officer_note"&&missing.length>0&&<label>{t("Why are photos not applicable?","फ़ोटो क्यों लागू नहीं हैं?","फोटो का लागू नाहीत?")}<input required minLength={5} maxLength={200} value={exception} onChange={e=>setException(e.target.value)}/></label>}
            {!row.protected&&<Evidence t={t} items={clips} change={saveClips} videoOnly/>}
          </>}
          {desk.role==="worker"&&["SUBMIT","BLOCK"].includes(action)&&<NoteHelpers t={t} blocked={action==="BLOCK"} note={note}
            change={(value)=>{setNote(value);dirty(true);setKey(crypto.randomUUID())}}/>}
          {action === "PHOTO" ? (
            <>
              <label>
                {t("Evidence stage", "प्रमाण प्रकार", "पुरावा प्रकार")}
                <select value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="before">{t("Before","पहले","पूर्वी")}</option>
                  <option value="after">{t("After","बाद","नंतर")}</option>
                </select>
              </label>
              <p>
                {t(
                  "Officers may share approved photos with the citizen. Avoid faces and addresses · max 8 MB",
                  "स्वीकृत तस्वीर नागरिक देख सकते हैं। चेहरा या पता न दिखाएँ · 8 MB",
                  "मंजूर फोटो नागरिक पाहू शकतात. चेहरे व पत्ते टाळा · 8 MB",
                )}
              </p>
              <WorkerPhoto t={t} row={row} kind={kind} image={image}
                shot={live?{takenAt:capture,location:device}:undefined}
                shoot={(taken)=>{setError("");setImage(taken.image);setCapture(taken.takenAt);setDevice(taken.location);setLive(true);dirty(true);setKey(crypto.randomUUID())}}/>
            </>
          ) : (
            <label>
              {desk.role==="worker"&&action==="BLOCK"
                ? t("Why are you stuck?", "क्यों अटके हैं?", "अडचण काय आहे?")
                : desk.role==="worker"&&action==="SUBMIT"
                ? t("What did you do?", "क्या किया?", "काय केले?")
                : ["ASK", "VERIFY"].includes(action) && !row.protected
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
                value={written}
                onChange={(e) => {setNote(e.target.value);setTyped(true)}}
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
                data={{ image, kind, capture, note, device, live }}
                restore={(d) => {
                  setImage(d.image);
                  setKind(d.kind);
                  setCapture(d.capture);
                  setDevice(d.device);
                  setLive(!!d.live);
                  setNote(d.note);
                  setKey(crypto.randomUUID());
                }}
              />
            </>
          )}
          {comparing&&<p role="status">{t("Checking the repair photos…","मरम्मत की फ़ोटो जाँची जा रही हैं…","दुरुस्तीचे फोटो तपासले जात आहेत…")}</p>}
          <div className="rv-flex">
            <button
              className="rv-primary"
              disabled={busy || comparing || (action==="VERIFY"&&Object.keys(release).length===1) || (action==="SUBMIT"&&repair&&missing.length>0) || (action === "PHOTO" && !image) || (mustNote && !written.trim())}
            >
              {t("Confirm", "पुष्टि करें", "पुष्टी करा")}
            </button>
            <button type="button" disabled={busy} onClick={() => begin("")}>
              {t("Cancel", "रद्द करें", "रद्द करा")}
            </button>
          </div>
        </form>
      )}
  </>;
  const checkList = <>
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
  </>;
  const caseGuide = <>
      {!action&&<CaseGuide key={desk.member+"-"+row.report+"-"+row.revision} desk={desk} row={row} t={t}
        review={(proposal)=>{
          if(!busy&&proposals(desk,row).includes(proposal)){
            begin(proposal);
            requestAnimationFrame(()=>document.querySelector(".rv-confirm")?.scrollIntoView({block:"center"}));
          }
        }}/>}
  </>;
  const reportDetails = <>
      <details>
        <summary>{t("Report details","शिकायत का विवरण","तक्रारीचा तपशील")}</summary>
        <dl>
          <dt>{t("Observed","देखा गया","नोंद वेळ")}</dt>
          <dd>{date(row.observed,t)} IST</dd>
          {row.stage==="CLOSED"&&<><dt>{t("Due","समय सीमा","मुदत")}</dt><dd>{date(row.due,t)}</dd></>}
        {row.job && (
          <>
            <dt>{t("Work order", "कार्य आदेश", "कामाचा आदेश")}</dt>
            <dd>
              #{row.job.slice(0, 8)}
            </dd>
          </>
        )}
        {row.previous && (
          <>
            <dt>{t("Previous work", "पिछला कार्य", "मागील काम")}</dt>
            <dd>#{row.previous.slice(0, 8)}</dd>
          </>
        )}
        </dl>
      </details>
  </>;
  // The department reads its latest instruction as the worker's checklist, so it is not repeated.
  const listed=desk.role==="department"&&row.job?instructionLines(row.instructions).since:"";
  const notes=row.instructions?.filter((item)=>!(item.action==="ALLOCATE"&&item.at===listed))??[];
  const staffNotes = <>
      {!!notes.length&&<dl>
        {notes.map((item) => (
          <Fragment key={item.at + item.action}>
            <dt>{instructionLabel(t, item.action)} · {date(item.at, t)}</dt>
            <dd>{item.note}</dd>
          </Fragment>
        ))}
      </dl>}
      {(row.note||row.proof||row.deadline)&&<dl>
        {row.note && !(desk.role==="department"&&row.stage==="BLOCKED") && !row.instructions?.some((item) => item.note === row.note) && (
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
      </dl>}
  </>;
  const proofFiles = <>
      {evidenceShown&&<EvidencePanel key={"evidence-"+row.report+row.revision} report={row.report} job={caseHeading(t,row)} evidence={evidence} t={t}/>}
      {desk.role==="worker"&&row.photos?.length?<ProofPreview key={row.report+row.revision} row={row} t={t}/>:null}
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
  </>;
  if(desk.role==="officer"){
    const turn=officerTurn(row,list);
    const late=overdueDays(row.due,nowMs);
    const suggestedUnit=catalog.departments.find((d) => d.id === def)?.name ?? def;
    const why=row.stage==="ROUTING"
      ?t("Suggested by category","श्रेणी के अनुसार","श्रेणीनुसार")+" · "+suggestedUnit
      :unit&&t(`Why ${unit}: it handles this type of problem.`,`${unit}: इस प्रकार की समस्या इसी विभाग की है।`,`${unit}: या प्रकारची समस्या याच विभागाची आहे.`);
    const siteShown=(row.hasSite||["APPEAL","DISPUTED"].includes(row.stage))&&!row.protected;
    return <section className="rv-card rv-detail oc" aria-label={t("Case detail","शिकायत विवरण","तक्रारीचा तपशील")}>
      <div className="oc-top">
        <span><code>{row.report}</code>{unit&&" · "+unit} <span className="rv-status">{word(t,duplicate?.duplicateOf&&row.stage==="CLOSED"?"DUPLICATE":row.stage)}</span></span>
        <DueChip row={row} late={late} now={nowMs} t={t}/>
      </div>
      <h2>{caseHeading(t,row)}</h2>
      <SafetyNotice key={"safety-"+row.report} report={row.report} t={t}/>
      <NextStep t={t} row={row} turn={turn} unit={unit||suggestedUnit||""} late={late}
        title={(handOver&&t("Check the work, then send it on","काम जाँचें, फिर आगे भेजें","काम तपासा, मग पुढे पाठवा"))
          ||(duplicate?.duplicateOf&&row.stage==="CLOSED"?t("Closed as a duplicate","दोहरी मानकर बंद","दुबार म्हणून बंद"):undefined)}>
        {handOver&&!action&&<HandOver key={"hand-"+handOver.id} step={handOver} revision={row.revision} t={t} dirty={dirty} done={reload}/>}
        {actionArea}
        {error && <p role="alert">{error}</p>}
      </NextStep>
      {relay.ready&&<CaseSteps key={"steps-"+row.report} report={row.report} stage={row.stage} steps={relay.steps}
        reload={relay.reload} catalog={catalog} t={t} language={t("en","hi","mr")}/>}
      {why&&<p className="oc-quiet">{why}{row.ai?.reason&&" "+t("Rule","नियम","नियम")+": "+row.ai.reason}</p>}
      {row.stage==="ROUTING"&&row.category==="C001"&&<p className="rv-guidance">{t("Confirm road ownership before dispatch. If unclear, refer to district coordination.","सड़क का स्वामित्व जाँचें। अस्पष्ट होने पर जिला समन्वय से संपर्क करें।","रस्त्याची मालकी तपासा. शंका असल्यास जिल्हा समन्वयाकडे पाठवा.")}</p>}
      {row.protected&&<p role="note">{t("Protected referral. Use the approved specialist channel. Do not attach identifying evidence.","सुरक्षित मामला। निजी जानकारी न जोड़ें।","संरक्षित प्रकरण. वैयक्तिक माहिती देऊ नका.")}</p>}
      {row.escalated&&<p role="alert">{t("Escalated for attention","वरिष्ठ समीक्षा","वरिष्ठ तपासणी")}</p>}
      {row.disputed&&<p role="alert">{t("Shared proof disputed. Check the site again.","प्रमाण पर आपत्ति। फिर जाँचें।","पुरावा विवादित. पुन्हा तपासा.")}</p>}
      <CaseFacts t={t} row={row}/>
      <RelatedReports key={"related-"+row.report} t={t} row={row} open={open}/>
      {duplicate&&<DuplicatePanel key={"duplicate-"+row.report} report={row.report} revision={row.revision} view={duplicate} t={t} dirty={dirty} done={reload}/>}
      {desk.trainingPeople&&!row.protected&&<RoutingReview key={"routing-"+row.report} t={t} row={row} catalog={catalog}/>}
      <IntakeBrief key={desk.member+row.report+row.revision} member={desk.member} row={row} t={t}/>
      {row.job&&row.site&&<p>{row.site}</p>}
      {(siteShown||!!row.assessments?.length)&&<section className="oc-block">
        <h3>{t("Citizen\u2019s photo or video","नागरिक का फोटो या वीडियो","नागरिकाचा फोटो किंवा व्हिडिओ")}{!!row.assessments?.length&&" · "+row.assessments.length}</h3>
        {row.assessments?.map((x,i)=><p key={i} className="oc-quiet" data-flag={x.state!=="related"}>{t("File","फ़ाइल","फाइल")} {i+1}: {x.state==="unchecked"
          ?t("not checked by AI. Look before relying on it.","एआई ने नहीं जाँचा। देखकर ही भरोसा करें।","एआयने तपासले नाही. पाहूनच विश्वास ठेवा.")
          :"AI · "+x.reason}</p>)}
        {siteShown&&<SiteView report={row.report} t={t}/>}
      </section>}
      <CitizenAdditions key={"added-"+row.report+row.revision} t={t} row={row}/>
      {proofFiles}
      {checkList}
      {staffNotes}
      <details><summary>{t("Linked tasks","जुड़े कार्य","जोडलेली कामे")}</summary>
        <LinkedTasks key={"tasks-"+row.report} report={row.report} t={t} catalog={catalog}/>
      </details>
      {caseGuide}
      <details><summary>{t("Timeline and report details","समयरेखा और विवरण","कालक्रम व तपशील")}</summary>
        {reportDetails}
        <Timeline row={row} t={t}/>
      </details>
    </section>;
  }
  if(desk.role==="department"){
    const late=overdueDays(row.due,nowMs);
    // A case waiting for a worker shows the assign form; an assigned one shows it on request.
    const open=departmentTurn(row.stage)==="yours"||(row.stage==="ALLOCATED"&&reassigning);
    return <section className="rv-card rv-detail oc" aria-label={t("Case detail","शिकायत विवरण","तक्रारीचा तपशील")}>
      <div className="oc-top">
        <span><code>{row.report}</code> <span className="rv-status">{word(t,row.stage)}</span></span>
        <DueChip row={row} late={late} now={nowMs} t={t}/>
      </div>
      <h2>{caseHeading(t,row)}</h2>
      <NextStep t={t} row={row} turn={departmentTurn(row.stage)} unit="" late={late} title={departmentHeadline(t,row,word(t,row.stage),desk.roster.find(w=>w.id===row.worker)?.person)}>
        {row.stage==="BLOCKED"&&row.note&&<p className="oc-reason" dir="auto"><b>{t("Worker’s reason","कर्मचारी का कारण","कर्मचाऱ्याचे कारण")}</b> · {row.note}</p>}
        {action?actionArea:open&&<AssignWorker key={"assign-"+row.report} t={t} row={row} workers={choices??[]} loads={desk.loads??{}}
          photos={repair} done={reload} dirty={dirty} decline={()=>begin("RETURN")}/>}
        {!action&&row.stage==="ALLOCATED"&&<div className="rv-flex">
          <button type="button" onClick={()=>{reassign(!reassigning);if(reassigning)dirty(false)}}>
            {reassigning?t("Keep the current worker","वही कर्मचारी रखें","सध्याचा कर्मचारी ठेवा"):t("Change worker","कर्मचारी बदलें","कर्मचारी बदला")}</button>
        </div>}
        {error && <p role="alert">{error}</p>}
      </NextStep>
      {row.protected&&<p role="note">{t("Protected referral. Use the approved specialist channel. Do not attach identifying evidence.","सुरक्षित मामला। निजी जानकारी न जोड़ें।","संरक्षित प्रकरण. वैयक्तिक माहिती देऊ नका.")}</p>}
      {row.escalated&&<p role="alert">{t("Escalated for attention","वरिष्ठ समीक्षा","वरिष्ठ तपासणी")}</p>}
      {row.disputed&&<p role="alert">{t("Shared proof disputed. Check the site again.","प्रमाण पर आपत्ति। फिर जाँचें।","पुरावा विवादित. पुन्हा तपासा.")}</p>}
      <CaseFacts t={t} row={row}/>
      {staffNotes}
      {row.description&&<section className="oc-block">
        <h3>{t("What the citizen reported","नागरिक ने क्या बताया","नागरिकाने काय सांगितले")} <small>· {t("not verified","अपुष्ट","अपुष्ट")}</small></h3>
        <blockquote dir="auto">{redactContacts(row.description)}</blockquote>
      </section>}
      {row.job&&row.site&&<p>{row.site}</p>}
      {row.hasSite&&!row.protected&&<section className="oc-block">
        <h3>{t("Citizen\u2019s photo or video","नागरिक का फोटो या वीडियो","नागरिकाचा फोटो किंवा व्हिडिओ")}</h3>
        <SiteView report={row.report} t={t}/>
      </section>}
      <CitizenAdditions key={"added-"+row.report+row.revision} t={t} row={row}/>
      {row.job&&<Checklist key={"ticks-"+row.report+row.revision} t={t} row={row} editable={false}/>}
      {proofFiles}
      {checkList}
      {row.job&&!action&&<TaskList desk={desk} row={row} t={t} reload={reload} version={row.revision} dirty={dirty}/>}
      <details><summary>{t("Linked tasks","जुड़े कार्य","जोडलेली कामे")}</summary>
        <LinkedTasks key={"tasks-"+row.report} report={row.report} t={t} catalog={catalog}/>
      </details>
      {caseGuide}
      <details><summary>{t("Timeline and report details","समयरेखा और विवरण","कालक्रम व तपशील")}</summary>
        {reportDetails}
        <Timeline row={row} t={t}/>
      </details>
    </section>;
  }
  if(desk.role==="worker"){
    return <WorkerCard key={"job-"+row.report} t={t} row={row} member={desk.member} now={nowMs} late={overdueDays(row.due,nowMs)}
      photos={repair} actions={list} busy={busy} form={action?actionArea:null} error={error}
      start={()=>void submit(true)} begin={(next,photo)=>{begin(next);if(photo)setKind(photo)}}
      proof={proofFiles} checks={checkList} guide={caseGuide}
      details={<details><summary>{t("Timeline and report details","समयरेखा और विवरण","कालक्रम व तपशील")}</summary>
        {reportDetails}
        {staffNotes}
        <Timeline row={row} t={t}/>
      </details>}/>;
  }
  return (
    <section className="rv-card rv-detail" aria-label={t("Case detail","शिकायत विवरण","तक्रारीचा तपशील")}>
      <div className="rv-flex">
        <code>{row.report}</code>
        <span className="rv-status">{word(t, row.stage)}</span>
      </div>
      <h2>{caseHeading(t,row)}</h2>
      {desk.role==="admin"&&<SafetyNotice key={"safety-"+row.report} report={row.report} t={t}/>}
      {desk.role==="admin"&&<LinkedTasks key={"tasks-"+row.report} report={row.report} t={t} catalog={catalog}/>}
      {(unit||place)&&<p>{[unit,place].filter(Boolean).join(" · ")}</p>}
      {row.due&&row.stage!=="CLOSED"&&Number.isFinite(hoursLeft)&&<div className="pn-clock">
        <b style={{color:hoursLeft<=0?"#a43819":"#165b50"}}>
          {hoursLeft<=0?t("Overdue since","समय सीमा बीती","मुदत संपली"):t("Due","समय सीमा","मुदत")} · {dueDate(t,row.due)} IST
        </b>
      </div>}
      {row.description&&<blockquote>{redactContacts(row.description)}</blockquote>}
      {row.job&&row.site&&<p>{row.site}</p>}
      {row.waitingDay&&<p className="rv-alert">{t("Awaiting your review for over 24 hours","24 घंटे से लंबित","२४ तासांपासून प्रलंबित")}</p>}
      {row.protected && (
        <p role="note">
          {t(
            "Protected referral. Use the approved specialist channel. Do not attach identifying evidence.",
            "सुरक्षित मामला। निजी जानकारी न जोड़ें।",
            "संरक्षित प्रकरण. वैयक्तिक माहिती देऊ नका.",
          )}
        </p>
      )}
      {reportDetails}
      {staffNotes}
      {checkList}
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
      {proofFiles}
      {caseGuide}
      {actionArea}
      {error && <p role="alert">{error}</p>}
      <Timeline row={row} t={t} />
    </section>
  );
}
