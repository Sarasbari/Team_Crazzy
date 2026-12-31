"use client";
import {publicLabel} from "../citizen/public-label";
import {PolicyQuestions} from "../citizen/policy-questions";
import {relevantTurns} from "@/lib/engines/dialogue";
import {Check} from "../paper/evidence-check";
import { useEffect, useState } from "react";
import {useVoiceRecorder} from "../citizen/use-voice-recorder";
import {ReceiptQuestions} from "../paper/receipt-questions";

import {Issues,splitIssues,useAutoCategory} from "../paper/issues";
import {ReportChat,useDialogue} from "../paper/report-chat";
import {suggestCategory,DraftNote,TrainingFlight,ReceiptUpdates,SentMessages,ContactForm} from "../paper/desk-notes";
import { Journey } from "../paper/journey";
import { catalogLabel } from "@/lib/i18n/catalog";
import { timelineSteps, type TimelineEvent } from "@/lib/engines/timeline";
import {Village} from "../citizen/village";
import {Discovery} from "../citizen/discovery";
import {Evidence,type Attachment} from "../citizen/evidence";
import {Residence,useProfile,Badge} from "../citizen/residence";
import {Community,Pair} from "./completion";
import {PaperNav,Edition,useEdition} from "../citizen/edition";
import { CivicWelcome } from "../paper/civic-welcome";
import type { UiLang } from "@/lib/i18n/ui-labels";
import { ArrowLeft, Paperclip, Ticket } from "lucide-react";
import Link from "next/link";
import { api, actionLabel, word, date, explain, type Row, type Copy, type Catalog } from "./model";
import { reviewDictation } from "@/lib/ai/dictation";
import { Vault, type DraftData } from "./vault";
import { ReplyReminder } from "./followups";
import { EscalationHistory } from "./escalation";
import { CaseProgress } from "./case-steps";
import { OutboxNotice, useOutbox } from "../citizen/outbox";
import { isPrivateReport } from "@/lib/offline/outbox";
import { SiteInput, type Proof } from "./site";

export function Timeline({ row, t, milestones = false }: { row: Row; t: Copy; milestones?: boolean }) {
  // Photos and acknowledgements can add events without changing the citizen's stage.
  const steps = timelineSteps(row.timeline ?? []);
  const events = milestones ? [...steps].reverse() : steps;
  const label = (event: TimelineEvent) =>
    event.action === "REWORK" || event.action === "SEND_BACK"
      ? t("Returned for rework", "दोबारा काम के लिए लौटाया", "पुन्हा कामासाठी परत पाठवले")
      : event.action === "ESCALATE"
        ? t("Escalated", "वरिष्ठ को भेजा गया", "वरिष्ठांकडे पाठवले")
        : word(t, event.stage === "CLOSED" && row.outcome === "DUPLICATE" ? "DUPLICATE" : event.stage);
  return (
    <details open className="rv-time">
      <summary>{t("Case timeline", "शिकायत का क्रम", "तक्रारीचा प्रवास")}</summary>
      <ol>
        {events.map((event, i) => (
          <li key={i}>
            <span>{label(event)}</span>
            <time>{date(event.at,t)}</time>
          </li>
        ))}
      </ol>
    </details>
  );
}
export function PrivateReceipt({
  onProgress,
  managed = false,
  siteProof,
  departments,
  trainingReceipt = false,
  siteSaved,
  report,
  secret,
  t,
  back,
  again,
}: {
  report: string;
  managed?: boolean;
  onProgress?: (row: Row) => void;
  siteProof?: Proof;
  trainingReceipt?: boolean;
  departments?: Catalog["departments"];
  siteSaved?: boolean;
  secret: string;
  t: Copy;
  back?: () => void;
  again?: () => void;
}) {
  const [row, setRow] = useState<Row>();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [disputeFiles,files]=useState<Attachment[]>([]);
  const [ready, setReady] = useState("");
  async function load(action: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (action === "enroll") await api({ op: "enroll", report, siteProof }, secret);
      else if (action)
        await api(
          {
            op: "respond",
            report,
            revision: row?.revision,
            attachments:["APPEAL","DISPUTE"].includes(action)?disputeFiles:undefined,
            key: crypto.randomUUID(),
            action,
            note,
          },
          secret,
        );
      const current = await api<Row>({ op: "track", report }, secret);
      setRow(current);files([]);
      onProgress?.(current);
      setReady("");
      setNote("");
    } catch (e) {
      setError(explain(e, t));
    } finally {
      setBusy(false);
    }
  }
  const actions =
    row?.stage === "NEEDS_INFO"
      ? ["CLARIFY"]
      : row?.stage === "RESPONSE"
        ? [...(!row.delivered ? ["READ"] : row.disputed ? [] : ["CONFIRM"]), "DISPUTE"]
        : row?.stage === "CLOSED"
          ? [...(row.outcome==="OFFICER_COMPLETED"?["CONFIRM"]:[]),"APPEAL"]
          : [];
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  useEffect(()=>{
    if(!row||ready||busy||note||row.stage==="CLOSED")return;
    const ctrl=new AbortController();
    const id=setInterval(()=>{
      if(!document.hidden)void api<Row>({op:"track",report},secret,ctrl.signal).then(next=>{
        if(!ctrl.signal.aborted&&next.revision>row.revision){setRow(next);onProgress?.(next)}
      }).catch(()=>{});
    },12000);
    return ()=>{clearInterval(id);ctrl.abort()}
  },[busy,note,ready,report,secret,row,onProgress]);
  return (
    <div className="pj-receipt">
      <Journey
        row={row}
        t={t}
        report={report}
        busy={busy}
        refresh={() => load("")}
        submitted={trainingReceipt || managed}
      />
      {error && <p role="alert">{error}</p>}
      {row && <ReplyReminder report={report} secret={secret} revision={row.revision} t={t} />}
      {row && <CaseProgress report={report} secret={secret} revision={row.revision} t={t} />}
      {row && <EscalationHistory report={report} secret={secret} revision={row.revision} t={t} />}
      {row?.updates?.length ? <ReceiptUpdates updates={row.updates} t={t}/> : null}
      {row?.messages?.length ? <SentMessages messages={row.messages} t={t}/> : null}
      {row?.contactAllowed && <ContactForm subscribed={!!row.subscribed} t={t} save={async(email,phone)=>{
        await api({op:"subscribe",report,email,phone,consent:true},secret);
        const next=await api<Row>({op:"track",report},secret);
        setRow(next);
      }}/>}
      <PolicyQuestions report={report} secret={secret} t={t} />
      <div className="pj-columns">
        <aside className="rv-card pj-ticket">
          <div className="pj-ticket-head">
            <Ticket size={21} />
            {t("Private receipt", "निजी रसीद", "खाजगी पावती")}
          </div>
          <strong className="pj-code">{report}</strong>
          {row && (
            <p>
              {row.department
                ? catalogLabel(t, row.department, departments?.find((d) => d.id === row.department)?.name ?? publicLabel(t,row.department))
                : t("District office", "ज़िला कार्यालय", "जिल्हा कार्यालय")}{" "}
              · {row.days} {t("days", "दिन", "दिवस")}
            </p>
          )}
          {(managed || trainingReceipt) && !row && (
            <p role="status">
              {trainingReceipt
                ? t("Demo report received", "नमूना शिकायत मिली", "नमुना तक्रार मिळाली")
                : t(
                    "Sent to the district office",
                    "जिला अधिकारी को भेजा गया",
                    "जिल्हा अधिकाऱ्यांकडे पाठवले",
                  )}
            </p>
          )}
          {siteProof && !row && <p>{t("Your location will only be shared if you choose to send it.","समाधान प्रक्रिया से जुड़ने पर स्थल का विवरण भेजा जाएगा।","निवारण प्रक्रियेत सहभागी झाल्यावर स्थळाची माहिती पाठवली जाईल.")}</p>}
          {(row?.hasSite || siteSaved) && (
            <p className="pj-attachment">
              <Paperclip size={16} />
              {t("Location details attached", "स्थल का प्रमाण जोड़ा गया", "स्थळाचा पुरावा जोडला")}
            </p>
          )}
          {(siteSaved === false || (siteProof && row && !row.hasSite)) && (
            <p role="status">{t("The report is saved. Site details were withheld for privacy.","शिकायत सहेजी गई। गोपनीयता के लिए स्थल का विवरण नहीं भेजा गया।","तक्रार जतन केली. गोपनीयतेसाठी स्थळाची माहिती पाठवली नाही.")}</p>
          )}
          <details>
            <summary>
              {t("Save your private access code", "निजी कोड सहेजें", "खाजगी कोड जतन करा")}
            </summary>
            <p>
              {t(
                "Save this code to track your report later. Do not share it.",
                "यह कोड गोपनीय रखें।",
                "हा कोड गोपनीय ठेवा.",
              )}
            </p>
            <code>{secret}</code>
          </details>
          <div className="rv-flex">
            {!row && !trainingReceipt && !managed && (
              <button type="button" disabled={busy} onClick={() => setReady("enroll")}>
                {t("Send to the district team", "समाधान प्रक्रिया जोड़ें", "निराकरण प्रक्रिया जोडा")}
              </button>
            )}
            {back && (
              <button type="button" onClick={back}>
                {t("Track another report", "अन्य रसीद", "इतर पावती")}
              </button>
            )}
          </div>
        </aside>
        <div className="pj-updates">
          {!row && <div className="pj-street" aria-hidden="true" />}
          {row && (
            <div className="rv-card pj-response">
              <ReceiptQuestions key={row.report} row={row} t={t}/>
              {row.comparison && (
                <Comparison key={row.revision} report={report} secret={secret} t={t} />
              )}
              {row.automated && (
                <p><strong>{t("Automated answer · not verified by an officer","स्वचालित उत्तर · अधिकारी द्वारा सत्यापित नहीं","स्वयंचलित उत्तर · अधिकाऱ्यांनी पडताळलेले नाही")}</strong></p>
              )}
              {row.publicNote && <blockquote>{row.publicNote}</blockquote>}
              {row.stage === "RESPONSE" && row.disputed && (
                <p role="alert">
                  {t("Evidence under review", "प्रमाण की समीक्षा जारी है", "पुरावा तपासला जात आहे")}
                </p>
              )}
              {row.stage === "RESPONSE" && row.reminder && !row.disputed && (
                <p>
                  {t(
                    "Reminder · Please review the result",
                    "कृपया परिणाम देखें",
                    "कृपया निकाल तपासा",
                  )}
                </p>
              )}
              {row.deadline && row.stage === "RESPONSE" && (
                <p>
                  {t("Reply by", "उत्तर की तिथि", "उत्तर द्या")} {date(row.deadline,t)} IST
                </p>
              )}
              {row.outcome && row.stage === "CLOSED" && (
                <p>
                  {row.outcome==="DUPLICATE"?<strong>{t("Closed as a duplicate. If it is a different problem, say so below.","दोहरी मानकर बंद। समस्या अलग हो तो नीचे बताएँ।","दुबार म्हणून बंद. समस्या वेगळी असल्यास खाली सांगा.")}</strong>:row.outcome==="OFFICER_COMPLETED"?<strong className="p9-stamp">{t("✓ Completed by officer","✓ अधिकारी ने पूरा किया","✓ अधिकाऱ्याने पूर्ण केले")}</strong>:row.outcome === "CITIZEN_CONFIRMED"
                    ? t(
                        "Closed with your confirmation",
                        "आपकी पुष्टि से बंद",
                        "आपल्या पुष्टीने बंद",
                      )
                    : t(
                        "Closed after administrative review",
                        "प्रशासनिक समीक्षा से बंद",
                        "प्रशासकीय तपासणीनंतर बंद",
                      )}
                </p>
              )}
              {row.outcome==="OFFICER_COMPLETED"&&row.stage==="CLOSED"&&<div className="pn-fold">
                <b>{t("Has the issue been resolved?","क्या समस्या हल हुई?","समस्या सुटली का?")}</b>
                <p>{t("If not, describe what remains and reopen for review.","यदि नहीं, कारण लिखकर फिर खोलें।","नसल्यास कारण लिहून पुन्हा उघडा.")}</p></div>}
              {actions.length > 0 && (
                <label>
                  {t("Details or reason", "विवरण या कारण", "तपशील किंवा कारण")}
                  <textarea
                    maxLength={800}
                    value={note}
                    onChange={(e) => {
                      setNote(e.target.value);
                      setReady("");
                    }}
                  />
                </label>
              )}
              <div className="rv-flex">
                {actions.map((a) => (
                  <button
                    type="button"
                    key={a}
                    data-action={a}
                    disabled={
                      busy || (["APPEAL", "DISPUTE", "CLARIFY"].includes(a) && !note.trim())
                    }
                    onClick={() => setReady(a)}
                  >
                    {a==="APPEAL"&&row.outcome==="DUPLICATE"?t("It is a different problem","यह अलग समस्या है","ही वेगळी समस्या आहे")
                      :a==="APPEAL"&&row.outcome==="OFFICER_COMPLETED"?t("Still unresolved","अभी हल नहीं हुआ","अजून सुटले नाही"):actionLabel(t, a)}
                  </button>
                ))}
                {row.stage === "CLOSED" && again && (
                  <button type="button" onClick={again}>
                    {t("Report it again", "फिर दर्ज करें", "पुन्हा नोंदवा")}
                  </button>
                )}
              </div>
            </div>
          )}
              {row&&!row.protected&&["APPEAL","DISPUTE"].includes(ready)&&<Evidence t={t} items={disputeFiles} change={files} privateOnly/>}
          {ready && (
            <div className="rv-confirm">
              <p>
                {ready === "enroll"
                  ? t(
                      "Move this report to named staff review. The old officer controls will be locked.",
                      "नामित कर्मचारी इस शिकायत का प्रबंधन करेंगे।",
                      "नियुक्त कर्मचारी तक्रार हाताळतील.",
                    )
                  : actionLabel(t, ready)}{" "}
                · {report}
              </p>
              <button
                type="button"
                className="rv-primary"
                disabled={busy}
                onClick={() => load(ready)}
              >
                {t("Confirm", "पुष्टि करें", "पुष्टी करा")}
              </button>
              <button type="button" onClick={() => setReady("")}>
                {t("Cancel", "रद्द करें", "रद्द करा")}
              </button>
            </div>
          )}
          {row && <Timeline row={row} t={t} milestones />}
        </div>
      </div>
    </div>
  );
}

type DemoDraft = {
  text: string;
  category: string;
  protect: boolean;
  attachments: Attachment[];
  proof?: Proof;
};
/** Everything needed to send the same report again, with the same key and receipt code. */
type DemoSubmission = {
  request: Record<string, unknown>;
  receipt: string;
  prior?: string;
  offDevice: boolean;
  draft: DemoDraft;
};

export function CitizenDesk({
  language,
  isolated=false,
  catalog,
  t,
  demo,
  lang,
}: {
  isolated?:boolean;
  language?:(l:UiLang)=>void;
  lang?: UiLang;
  catalog: Catalog;
  t: Copy;
  demo: boolean;
}) {
  const [receipt, setReceipt] = useState<{
    report: string;
    secret: string;
    trainingReceipt?: boolean;
    analysis?: string;
    siteSaved?: boolean;
  }>();
  const [restored, setRestored] = useState<{ proof?: Proof; version: number }>({ version: 0 });
  const [site, setSite] = useState<{ local?: Proof; proof?: Proof; pending: boolean }>({
    pending: false,
  });
  const [prior, setPrior] = useState<typeof receipt>();
  const [draft, setDraft] = useState("");
  const [cat, setCat] = useState("");
  const [error, setError] = useState("");
  const [mode, setMode] = useState(demo);
  const [original, setOriginal] = useState("");
  const [protect, setProtect] = useState(false);
  const [home, setHome] = useState(!!lang);
  const goHome = () => {
    setRestored({ proof: site.local, version: restored.version + 1 });
    voice.cancelRecording();
    setHome(true);
    window.scrollTo(0, 0);
  };
  const [skips,setSkips]=useState<string[]>([]);
  const [sent,setSent]=useState("");
  const [speech,enableSpeech]=useState(!isolated);
  const [analysis,enableAnalysis]=useState(false);
  useEffect(()=>{
    if(!isolated)return;
    const ctrl=new AbortController();
    fetch("/training/features",{signal:ctrl.signal}).then(r=>r.json()).then(x=>{enableSpeech(x.speech===true);enableAnalysis(x.analysis===true)}).catch(()=>{});
    return ()=>ctrl.abort();
  },[isolated]);
  const dialogue=useDialogue();
  const voice=useVoiceRecorder({lang:lang??"en",errMicDenied:t("Microphone unavailable","माइक्रोफ़ोन उपलब्ध नहीं","मायक्रोफोन उपलब्ध नाही"),onTranscript:(text,_,__,protectedCase)=>{
    dialogue.record(text);
    if(protectedCase)setProtect(true);
  }});
  const [merged,merge]=useState("");
  const ai=useAutoCategory(draft,setCat,sent===draft&&analysis&&!protect,lang??"en",dialogue.turns.at(-2)?.body??"");
  const multiple=!ai.pending&&merged!==draft&&(ai.answer?.issues.length??splitIssues(draft).length)>1;
  const [section,visit]=useState<"village"|"ask"|"profile"|"nearby"|"inbox">();
  // The local gateway supplies the actual training identity server-side.
  const resident="training";
  const profile=useProfile(isolated?resident:undefined);
  const [attachments,attach]=useState<Attachment[]>([]);
  const edition=useEdition();
  const offDevice = isPrivateReport(draft, { protect, category: cat });
  const fill = (saved: DemoDraft) => {
    setDraft(saved.text);
    setCat(saved.category);
    setProtect(saved.protect);
    attach(saved.attachments);
    setRestored({ proof: saved.proof, version: restored.version + 1 });
    setMode(true);
    setHome(false);
  };
  const outbox = useOutbox<DemoDraft, DemoSubmission, { report: string; siteSaved?: boolean; analysis?: string }>({
    scope: demo ? "citizen-demo" : null,
    draft: draft.trim() ? { text: draft, category: cat, protect, attachments, proof: site.local } : null,
    secret: offDevice,
    send: ({ request, receipt, prior }) => api(request, receipt, undefined, prior),
    sent: (result, { receipt }) => {
      setError("");
      setReceipt({
        analysis: result.analysis,
        report: result.report,
        secret: receipt,
        trainingReceipt: true,
        siteSaved: result.siteSaved,
      });
      setHome(false);
      attach([]);
      setSite({ pending: false });
      setRestored({ version: 0 });
      setDraft("");
      setOriginal("");
      setSent("");
      setSkips([]);
      dialogue.log([]);
      setPrior(undefined);
      setProtect(false);
    },
    refused: (e, payload) => {
      fill(payload.draft);
      setError(explain(e, t));
    },
  });
  const busy = outbox.sending;
  const notice = demo && !receipt && (
    <OutboxNotice
      t={t}
      outbox={outbox}
      resume={() => {
        if (outbox.resumable) fill(outbox.resumable);
        outbox.resumed();
      }}
      edit={(payload) => fill(payload.draft)}
    />
  );
  useEffect(()=>{
    if(!isolated||new URLSearchParams(location.search).get("section")!=="report")return;
    const frame=requestAnimationFrame(()=>{
      history.replaceState(null,"","/?lang="+lang);
      setMode(true);setHome(false);
    });
    return ()=>cancelAnimationFrame(frame)
  },[isolated,lang]);
  const back=()=>{visit(undefined);edition.open("home")};
  const compose=()=>{back();setMode(true);setHome(false)};
  function show(place:typeof section){edition.open("home");visit(place)}
  const active=edition.tab==="nearby"?"nearby":section;
  const bar=isolated&&<PaperNav t={t} casebook="entry" current={active??edition.tab} report={compose} visit={tab=>{
    visit(undefined);edition.open(tab);
  }}>
    <button className="ed-person" aria-label={t("My profile","मेरी प्रोफ़ाइल","माझी माहिती")} onClick={()=>show("profile")}><Badge profile={profile}/></button>
    <select className="ed-lang" aria-label="Language" value={lang} onChange={e=>language?.(e.target.value as UiLang)}>
      <option value="en">EN</option><option value="hi">हिंदी</option><option value="mr">मराठी</option>
    </select>
  </PaperNav>;
  if(home&&isolated&&(edition.tab==="news"||edition.tab==="announcements"))return <>{bar}<Edition demo t={t} token={resident} manage={()=>show("village")}/></>;
  if(home&&isolated&&active){
    if(active==="profile")return <>{bar}<section className="pc-book">
      <button onClick={back}>← {t("Home","होम","मुख्यपृष्ठ")}</button>
      <Residence token={resident} t={t}/>
    </section></>;
    if(active==="village"||active==="ask")return <>{bar}<Village token={resident} t={t} initialPlace={{taluka:"Nanded",locality:"CIDCO"}}
      ask={active==="ask"} back={back} report={(_,reference)=>{setDraft(reference);compose()}}/></>;
    if(active==="nearby")return <>{bar}<Community t={t} token={resident}><Discovery token={resident} t={t} report={compose} initialMode="nearby" back={back}/></Community></>;
    return <>{bar}<Discovery key={active} token={resident} t={t} report={compose} initialMode={active} back={back}/></>;
  }
  if(isolated&&!home&&!receipt&&mode&&!profile?.complete)return <>{bar}<section className="pc-book">
    <button onClick={()=>setHome(true)}>← {t("Home","होम","मुख्यपृष्ठ")}</button>
    {profile===undefined?<progress/>:<Residence token={resident} t={t}/>}</section></>;
  if (home && lang)
    return (
      <>{bar}
      {notice}
      {isolated&&<div className="ed-tools"><span>{t("Demo edition","नमूना संस्करण","नमुना आवृत्ती")}</span>
        <button onClick={()=>show("village")}>{t("My Village","मेरा गाँव","माझे गाव")}</button>
        <button onClick={()=>show("ask")}>{t("Ask Nivaran","निवारण से पूछें","निवारणला विचारा")}</button>
        <button onClick={()=>show("inbox")}>{t("Inbox","इनबॉक्स","इनबॉक्स")}</button>
      </div>}
      <CivicWelcome t={t} lang={lang} demo training={!speech}
        start={(choice) => {
          setMode(choice !== "track");
          if(choice==="voice"&&speech)void voice.toggleVoiceRecording();
          setHome(false);
          window.scrollTo(0, 0);
        }}
      />
      {isolated&&<TrainingFlight t={t} open={(report,secret)=>{setReceipt({report,secret,trainingReceipt:true});setHome(false)}}/>}
      {isolated&&<Edition home demo t={t} token={resident} manage={()=>show("village")}/>}</>
    );
  if (receipt)
    return (
      <div className="rv-shell pc-desk">
        {lang && (
          <button
            className="pc-return"
            onClick={() => {
              setReceipt(undefined);
              goHome();
            }}
          >
            <ArrowLeft size={16} />
            {t("Home", "मुख्य पृष्ठ", "मुख्यपृष्ठ")}
          </button>
        )}
        {receipt.analysis==="manual" && <p role="status">{t("An officer will review your report.","एआई उपलब्ध नहीं है। अधिकारी समीक्षा करेंगे।","एआय उपलब्ध नाही. अधिकारी तपासणी करतील.")}</p>}
        <PrivateReceipt
          key={receipt.report}
          {...receipt}
          departments={catalog.departments}
          t={t}
          back={() => {
            setReceipt(undefined);
            voice.cancelRecording();
            setMode(false);
          }}
          again={
            demo
              ? () => {
                  setPrior(receipt);
                  setReceipt(undefined);
                  setMode(true);
                }
              : undefined
          }
        />
      </div>
    );
  return (
    <section className="rv-shell pc-desk">
      <div className="rv-flex pj-nav">
        {lang && (
          <button className="pc-return" disabled={busy} onClick={goHome}>
            <ArrowLeft size={16} />
            {t("Home", "मुख्य पृष्ठ", "मुख्यपृष्ठ")}
          </button>
        )}
        {demo ? (
          <button aria-pressed={mode} onClick={() => setMode(true)}>
            {t("New report", "नई शिकायत", "नवीन तक्रार")}
          </button>
        ) : (
          <Link href="/">{t("New report", "नई शिकायत", "नवीन तक्रार")}</Link>
        )}
        <button
          aria-pressed={!mode}
          onClick={() => {
            setRestored({ proof: site.local, version: restored.version + 1 });
            voice.cancelRecording();
            setMode(false);
          }}
        >
          {t("Track a report", "शिकायत की स्थिति", "तक्रार तपासा")}
        </button>
      </div>
      {notice}
      {mode && demo ? (
        <form
          className="pj-compose"
          onSubmit={async (e) => {
            e.preventDefault();
            if (ai.pending || multiple || site.pending || busy || outbox.waiting || voice.recording || voice.transcribing) return;
            if (!window.confirm([draft,catalog.categories.find(c=>c.id===cat)?.name,
              t("Confirm and submit?", "शिकायत दर्ज करें?", "तक्रार नोंदवायची का?")].join("\n"))) return;
            setError("");
            const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
              b.toString(16).padStart(2, "0"),
            ).join("");
            await outbox.submit({
              request: {
                op: "demo_intake", confirmed: true,
                dialogue: protect?[]:relevantTurns(dialogue.turns,draft),
                description: draft,
                category: cat,
                siteProof: site.proof, attachments,
                key: crypto.randomUUID(), language: lang,
                origin: prior?.report,
                protect,
              },
              receipt: secret,
              prior: prior?.secret,
              offDevice,
              draft: { text: draft, category: cat, protect, attachments, proof: site.local },
            });
          }}
        >
          <div className="pj-description">
            <h1>{t("Report a problem", "समस्या बताएँ", "समस्या सांगा")}</h1>
            <p>
              {t(
                "Demo only. Please use made-up details.",
                "प्रशिक्षण के लिए केवल काल्पनिक जानकारी दें।",
                "प्रशिक्षणासाठी फक्त काल्पनिक माहिती द्या.",
              )}
            </p>
            <div className="pj-town" aria-hidden="true" />
            <div className="rv-card">
              {prior && <p>{t("Related to","संबंधित शिकायत","संबंधित तक्रार")} {prior.report}</p>}
              <ReportChat ai={ai} split={multiple} dialogue={dialogue} voice={voice} enabled={speech} text={draft} t={t} limit={2000} category={cat} choose={setCat} change={setDraft}
                check={setSent} skips={skips} onSkip={setSkips} protect={protect} suggestion={suggestCategory(draft)} attached={attachments.length}>
                <Evidence t={t} items={attachments} change={attach}/>{!multiple&&!protect&&attachments.map((file,index)=><Check key={index} index={index} file={file} change={attach} category={cat} text={draft} t={t}/>)}
              </ReportChat>
            </div>
          </div>
          <div className="rv-card pj-evidence">
            {multiple?<Issues initial={ai.answer?.issues} turns={dialogue.turns} update={attach} key={draft} text={draft} t={t} files={attachments} catalog={catalog.categories} language={lang??"en"} demo protectedVoice={protect} merge={()=>merge(draft)} pending={!!dialogue.reply||voice.recording||voice.transcribing}/>:<>
            <DraftNote choose={analysis&&sent!==draft&&!protect?setCat:undefined} text={draft} t={t} category={cat} name={catalog.categories.find(c=>c.id===cat)?.name}/>
              <label>
                {t("Your description", "समस्या लिखें", "समस्या लिहा")}
                <textarea
                  name="description" placeholder={t("Write here or use the assistant.","यहाँ लिखें या सहायक का उपयोग करें।","इथे लिहा किंवा सहाय्यक वापरा.")}
                  required
                  minLength={5}
                  maxLength={2000}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
              </label>

            <details className="pc-options" open={sent===draft&&!!draft.trim()&&!cat&&!ai.pending}>
              <summary>{t("More options","और विकल्प","आणखी पर्याय")}</summary>
              <label>
                {t("Type of problem","सुझाई श्रेणी","सुचवलेला वर्ग")}
                <select onInvalid={e=>{const panel=e.currentTarget.closest("details");if(panel)panel.open=true}} required value={cat} onChange={(e) => setCat(e.target.value)}>
                  <option value="">{t("Choose a category","श्रेणी चुनें","वर्ग निवडा")}</option>
                  {catalog.categories.map((c) => (
                    <option value={c.id} key={c.id}>
                      {catalogLabel(t,c.id,c.name)}
                    </option>
                  ))}
                </select>
              </label>
            <SiteInput key={restored.version} initial={restored.proof} onChange={setSite} t={t} protect={offDevice} />
            <Vault<DraftData>
              scope="citizen-demo"
              data={{ text: draft, category: cat, proof: site.local, protect }}
              t={t}
              restore={(d) => {
                setDraft(d.text);
                setCat(d.category);
                setProtect(!!d.protect);
                setRestored({ proof: d.proof, version: restored.version + 1 });
              }}
            />
            {(original||dialogue.turns.some(turn=>turn.via==="voice"))&&<div className="rv-flex">
              <button
                type="button"
                onClick={() => {
                  const clean = reviewDictation(draft);
                  setOriginal(draft);
                  setDraft(clean.draft);
                  setProtect((v) => v || clean.protected);
                  setError(
                    clean.needs_confirmation
                      ? t("Review the wording before saving.", "विवरण जाँचें।", "तपशील तपासा.")
                      : "",
                  );
                }}
              >
                {t("Check voice text", "आवाज़ जाँचें", "मजकूर तपासा")}
              </button>
              {original && (
                <button
                  type="button"
                  onClick={() => {
                    setDraft(original);
                    setOriginal("");
                  }}
                >
                  {t("Use original", "मूल पाठ", "मूळ वापरा")}
                </button>
              )}
            </div>}
            </details>
            {site.pending&&<p role="status">{t("Open More options to finish or remove the location.","स्थान जाँचने या हटाने के लिए और विकल्प खोलें।","ठिकाण तपासण्यासाठी किंवा काढण्यासाठी आणखी पर्याय उघडा.")}</p>}
            {site.proof&&<small>{t("Location details added. Change them in More options.","स्थान जोड़ा गया। और विकल्प में बदलें।","ठिकाण जोडले. आणखी पर्यायांमध्ये बदला.")}</small>}
            <div className="rv-flex">
              <button disabled={!draft.trim() || ai.pending || busy || !!outbox.waiting || site.pending} className="rv-primary">
                {t("Review & confirm", "जाँचें और दर्ज करें", "तपासा व नोंदवा")}
              </button>
            </div>
          </>}
          </div>
        </form>
      ) : (
        <div className="pj-compose pj-track">
          <div>
            <h1>{t("Track a report", "शिकायत की स्थिति", "तक्रारीची स्थिती")}</h1>
            <div className="pj-map" aria-hidden="true" />
          </div>
          <form
            className="rv-card"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              setReceipt({
                report: String(f.get("id")).toUpperCase(),
                secret: String(f.get("token")),
              });
            }}
          >
            <label>
              {t("Report number", "रसीद", "पावती")}
              <input name="id" required pattern="GRV-[0-9]{5,}" placeholder="GRV-00801" />
            </label>
            <label>
              {t("Private access code", "निजी कोड", "खाजगी कोड")}
              <input name="token" type="password" required pattern="[a-f0-9]{64}" />
            </label>
            <button className="rv-primary">{t("View report", "रसीद खोलें", "पावती उघडा")}</button>
          </form>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function Comparison({ report, secret, t }: { report: string; secret: string; t: Copy }) {
  const [show, setShow] = useState(false);
  const [photos, setPhotos] = useState<{ image: string; kind: string; at: string }[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!show) return;
    const ctrl = new AbortController();
    const close = () => {
      ctrl.abort();
      setPhotos([]);
      setShow(false);
    };
    const timer = setTimeout(close, 60000);
    document.addEventListener("visibilitychange", close);
    api<{ photos: typeof photos }>({ op: "comparison", report }, secret, ctrl.signal)
      .then((r) => {
        if (!ctrl.signal.aborted) setPhotos(r.photos);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(explain(e, t));
      });
    return () => {
      ctrl.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", close);
    };
  }, [show, report, secret, t]);
  return (
    <div>
      <button
        type="button"
        onClick={() => {
          setError("");
          setPhotos([]);
          setShow(!show);
        }}
      >
        {show
          ? t("Hide photos", "फ़ोटो छिपाएँ", "फोटो लपवा")
          : t("Review repair photos", "मरम्मत की तस्वीरें", "दुरुस्तीचे फोटो")}
      </button>
      {show && error && <p role="alert">{error}</p>}
      <Pair photos={photos} t={t}/>
      <div className="rv-compare">
        {photos.map((p) => (
          <figure key={p.kind}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={"data:image/jpeg;base64," + p.image} alt={p.kind} />
            <figcaption>
              {p.kind === "before" ? t("Before", "पहले", "आधी") : t("After", "बाद में", "नंतर")} ·{" "}
              {date(p.at,t)} IST
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
