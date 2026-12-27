"use client";
import {useEffect,useState} from "react";
import {reportFields} from "@/lib/engines/report-chat";
import {Send,FilePenLine} from "lucide-react";
import {reportedImpact} from "@/lib/engines/impact";
import {api,type Copy,word,date} from "../resolution/model";
import {catalogLabel} from "@/lib/i18n/catalog";

export function suggestCategory(text:string) {
  const rules:[string,RegExp][]=[
    ["C010",/exposed wire|live wire|खुली तार|उघडी तार/i],
    ["C005",/dirty water|contaminated water|दूषित पाणी|गंदा पानी/i],
    ["C003",/pipe.*(leak|burst)|(leak(?:ing)?|burst)\s+(?:water\s+)?pipe|पाईप.*(?:फुट|गळ)|पाइप.*(?:टूट|लीक|रिस)/i],
    ["C002",/footpath|sidewalk|फुटपाथ/i],
    ["C006",/missed (?:garbage|waste) collection/i],
    ["C001",/pothole|road damage|खड्ड|गड्ढ/i],
    ["C008",/drain|गटार|नाली/i],
    ["C007",/garbage|dumping|कचरा/i],
    ["C009",/street ?light|पथदिव/i],
    ["C004",/water supply|no water|पाणी|पानी/i]
  ];
  return rules.find(([,pattern])=>pattern.test(text))?.[0];
}

export function DraftNote({text,category,t,site,name,choose,access,auto=false}:{auto?:boolean;choose?:(id:string)=>void;access?:string;name?:string;text:string;category?:string;t:Copy;site?:string}){
 const impact=reportedImpact(text);
 const id=category||suggestCategory(text);
 const fields=reportFields(text,site,id);
 const urgent=/(exposed wire|live wire|flood|immediate danger|धोका|खतरा|पूर)/i.test(text);
 return <aside className="pn-fold">
   <div className="pn-controls"><strong><FilePenLine size={16}/> {t("Your report","आपकी शिकायत","तुमची तक्रार")}</strong>
     <span className="pn-stamp">{t("Private draft","निजी मसौदा","खाजगी मसुदा")}</span></div>
   <p><strong>{id?catalogLabel(t,id,name||id):t("Category pending","वर्ग लंबित","वर्ग प्रलंबित")}</strong></p>
   <p>{t("Location","स्थान","ठिकाण")} · {fields.location||"—"}</p>
   <p>{t("Since","शुरुआत","सुरुवात")} · {fields.since||"—"}</p>
   {impact&&<p>{t("Reported impact","बताया गया प्रभाव","नोंदवलेला परिणाम")} · <mark>{impact.count} {impact.unit==="households"?t("households","घर","घरे"):t("people","लोग","लोक")}</mark></p>}
   {urgent?<small>{t("Immediate human review suggested","तत्काल मानवीय जाँच का सुझाव","तातडीची मानवी तपासणी सुचवली")}</small>:
     impact&&impact.count>=100?<small>{t("Large impact reported. Priority is checked at submission.","व्यापक प्रभाव दर्ज है। प्राथमिकता दर्ज करते समय जाँची जाएगी।","मोठा परिणाम नोंदवला. नोंदणीवेळी प्राधान्य तपासले जाईल.")}</small>:null}
   {choose&&!fields.restricted&&text.trim().length>=5&&<DraftCheck auto={auto} key={text} t={t} text={text} choose={choose} access={access}/>}
 </aside>
}

export function Flight({id,stage,t,open}:{id:string;stage:string;t:Copy;open:()=>void}){
 const index=["CLOSED","Closed","Resolved"].includes(stage)?3:["VERIFY","QUALITY","STARTED","ALLOCATED","In Progress","DISPUTED","APPEAL"].includes(stage)?2:["ASSIGNED","ACKNOWLEDGED"].includes(stage)?1:0;
 return <button className="pn-flight" onClick={open} type="button">
   <span><small>{t("My cases","मेरी शिकायतें","माझ्या तक्रारी")}</small><b>{id}</b></span>
   <span className="pn-route"><span style={{width:(index*30+5)+"%"}}><Send size={20}/></span></span>
   <b>{word(t,stage)} →</b>
 </button>
}

export function TrainingFlight({t,open}:{t:Copy;open:(report:string,secret:string)=>void}){
 const [item,set]=useState<{id:string;stage:string;secret:string}>();
 useEffect(()=>{const c=new AbortController();
 fetch("/training/cases",{signal:c.signal,cache:"no-store"}).then(r=>r.ok?r.json():[]).then(rows=>{
 if(Array.isArray(rows))set(rows.find(r=>r.stage!=="CLOSED"&&r.secret))}).catch(()=>{});
 return()=>c.abort()},[]);
 return item?<Flight id={item.id} stage={item.stage} t={t} open={()=>open(item.id,item.secret)}/>:null;
}

export function ReceiptUpdates({updates,t}:{updates:{event:string;at:string}[];t:Copy}){
 const messages:Record<string,string>={
  INCIDENT_UPDATE:t("Your linked incident has an update.","संबंधित घटना पर अपडेट है।","संबंधित घटनेची नवी माहिती आली आहे."),
  GRIEVANCE_RESOLVED:t("Work reported complete. Please verify.","कार्य पूरा बताया गया। पुष्टि करें।","काम पूर्ण नोंदवले. खात्री करा."),
  GRIEVANCE_REOPENED:t("Reopened for review.","दोबारा खोला गया।","पुन्हा उघडली."),
  GRIEVANCE_CONFIRMED:t("You confirmed the result.","आपने पुष्टि की।","तुम्ही पुष्टी केली."),
  GRIEVANCE_ESCALATED:t("Escalated for review.","वरिष्ठ समीक्षा हेतु भेजा।","वरिष्ठांकडे पाठवली."),
 };
 return <details className="pn-fold"><summary>{t("Simulated inbox","नमूना संदेश","नमुना संदेश")} · {updates.length}</summary>
 {updates.map((u,i)=><p key={i}>{date(u.at,t)} · {messages[u.event]??(u.event.startsWith("SLA_")||u.event==="RECURRENCE_REVIEW"?t("Supervisor alerted.","अधिकारी को सूचना भेजी।","अधिकाऱ्यांना कळवले."):t("Department assignment updated.","विभाग अपडेट किया।","विभागाची नोंद बदलली."))}</p>)}</details>
}

type Estimate={manual?:boolean;category:string;place:string;urgency:string;confidence:number;missing:string[]};
function DraftCheck({text,t,choose,access,auto}:{auto:boolean;text:string;t:Copy;choose:(id:string)=>void;access?:string}){
 const [busy,setBusy]=useState(auto);
 const [estimate,set]=useState<Estimate|null>();
 useEffect(()=>{
   if(!auto)return;
   const ctrl=new AbortController();
   const timer=setTimeout(()=>{
     setBusy(true);
     api<Estimate>({op:"draft",description:text},undefined,ctrl.signal,undefined,access)
       .then(v=>{if(!ctrl.signal.aborted)set(v)})
       .catch(()=>{if(!ctrl.signal.aborted)set(null)})
       .finally(()=>{if(!ctrl.signal.aborted)setBusy(false)});
   },450);
   return ()=>{clearTimeout(timer);ctrl.abort()};
 },[text,access,auto]);
 async function check(){
   setBusy(true);
   try{set(await api<Estimate>({op:"draft",description:text},undefined,undefined,undefined,access))}
   catch{set(null)}
   finally{setBusy(false)}
 }
 return <div className="pn-controls" aria-live="polite">
   {!estimate&&<button type="button" disabled={busy} onClick={check}>
     {busy?t("Checking…","जाँच जारी…","तपासत आहे…"):t("Check draft with AI","एआई से जाँचें","एआयने तपासा")}</button>}
   {estimate===null||estimate?.manual?<small>{t("Choose a category for officer review.","अधिकारी समीक्षा के लिए श्रेणी चुनें।","अधिकाऱ्याच्या तपासणीसाठी वर्ग निवडा.")}</small>
    :estimate&&<div>
      <strong>{t("AI suggestion","एआई सुझाव","एआयचा अंदाज")} · {Math.round(estimate.confidence*100)}%</strong>
      <p>{[catalogLabel(t,estimate.category,estimate.category),estimate.place].filter(Boolean).join(" · ")}</p>
      <small>{t("Estimated urgency","अनुमानित तात्कालिकता","अंदाजित तातडी")} · {({
        LOW:t("Low","कम","कमी"), MEDIUM:t("Medium","मध्यम","मध्यम"),
        HIGH:t("High","उच्च","उच्च"), CRITICAL:t("Critical","अत्यंत गंभीर","अत्यंत गंभीर")
      } as Record<string,string>)[estimate.urgency]??estimate.urgency}</small>
      {estimate.missing.length>0&&<p>{t("Please clarify","जानकारी दें","माहिती द्या")} · {estimate.missing.join(", ")}</p>}
      <button type="button" onClick={()=>choose(estimate.category)}>{t("Use category","श्रेणी चुनें","वर्ग वापरा")}</button>
    </div>}
 </div>;
}
