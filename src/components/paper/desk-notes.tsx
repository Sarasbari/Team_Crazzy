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
    ["C017",/harass|छेड़छाड़|छेडछाड/i],["C018",/child (?:abuse|safety)|बाल सुरक्षा/i],
    ["C026",/death threat|जीवे मार|जान से मार/i],["C030",/confidential medical/i],
    ["C011",/health cent(?:re|er)|आरोग्य केंद्र/i],["C012",/public toilet|सार्वजनिक शौचालय/i],
    ["C014",/land record|सातबारा/i],["C013",/certificate|प्रमाणपत्र/i],
    ["C015",/gram panchayat|ग्रामपंचायत/i],["C016",/public park|उद्यान/i],
    ["C019",/welfare scheme|पेंशन|पेन्शन/i],["C020",/school (?:roof|building|infrastructure)/i],
    ["C021",/bus stop|बस स्थानक/i],["C022",/agricultural extension|कृषी सेवा/i],
    ["C023",/canal|irrigation|कालवा|सिंचाई/i],["C024",/veterinary|पशुवैद्य/i],
    // A leaking pipe that floods a road is a pipe fault, not storm damage.
    ["C003",/pipe.*(leak|burst)|(leak(?:ing)?|burst)\s+(?:water\s+)?pipe|पाईप.*(?:फुट|गळ)|पाइप.*(?:टूट|लीक|रिस)/i],
    ["C025",/ration shop|रेशन दुकान|राशन दुकान/i],["C027",/flood|storm damage|जलभराव/i],
    ["C028",/wrong department/i],["C029",/repeated unresolved/i],
    ["C005",/dirty water|contaminated water|दूषित पाणी|गंदा पानी/i],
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
   {!text.trim()&&<p>{t("Your answers will appear here. You can edit them before sending.","आपके जवाब यहाँ दिखेंगे। भेजने से पहले आप उन्हें बदल सकते हैं।","तुमची उत्तरे इथे दिसतील. पाठवण्यापूर्वी तुम्ही ती बदलू शकता.")}</p>}
   {text.trim()&&id&&name&&<p><strong>{catalogLabel(t,id,name)}</strong></p>}
   {fields.location&&<p>{t("Location","स्थान","ठिकाण")} · {fields.location}</p>}
   {fields.since&&<p>{t("Since","शुरुआत","सुरुवात")} · {fields.since}</p>}
   {impact&&<p>{t("Reported impact","बताया गया प्रभाव","नोंदवलेला परिणाम")} · <mark>{impact.count} {impact.unit==="households"?t("households","घर","घरे"):t("people","लोग","लोक")}</mark></p>}
   {urgent&&<small>{t("Please keep a safe distance.","सुरक्षित दूरी बनाए रखें।","सुरक्षित अंतर ठेवा.")}</small>}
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
  GRIEVANCE_QUEUED_FOR_REVIEW:t("Sent to an officer for review.","अधिकारी समीक्षा हेतु भेजा।","अधिकाऱ्यांकडे तपासणीसाठी पाठवली."),
 };
 return <details className="pn-fold"><summary>{t("Demo updates","नमूना संदेश","नमुना संदेश")} · {updates.length}</summary>
 {updates.map((u,i)=><p key={i}>{date(u.at,t)} · {messages[u.event]??(u.event.startsWith("SLA_")||u.event==="RECURRENCE_REVIEW"?t("Supervisor alerted.","अधिकारी को सूचना भेजी।","अधिकाऱ्यांना कळवले."):t("Department assignment updated.","विभाग अपडेट किया।","विभागाची नोंद बदलली."))}</p>)}</details>
}

export function SentMessages({messages,t}:{messages:{channel:string;body:string;status:string;at:string}[];t:Copy}){
 const states:Record<string,string>={
  SENT:t("sent","भेजा गया","पाठवले"),
  FAILED:t("failed","विफल","अयशस्वी"),
  PENDING:t("queued","कतार में","रांगेत"),
  SENDING:t("queued","कतार में","रांगेत"),
  SIMULATED_SENT:t("simulated","नमूना","नमुना"),
 };
 return <details className="pn-fold"><summary>{t("Email and WhatsApp","ईमेल और व्हाट्सऐप","ईमेल आणि व्हॉट्सॲप")} · {messages.length}</summary>
 {messages.map((m,i)=><p key={i}>{date(m.at,t)} · {m.channel==="EMAIL"?"Email":"WhatsApp"} · {states[m.status]??m.status} · {m.body}</p>)}</details>
}

export function ContactForm({subscribed,save,t}:{subscribed:boolean;save:(email:string,phone:string)=>Promise<void>;t:Copy}){
 const [email,setEmail]=useState("");
 const [phone,setPhone]=useState("");
 const [consent,setConsent]=useState(false);
 const [state,setState]=useState<"idle"|"busy"|"saved"|"failed">("idle");
 const send=async(mail:string,tel:string)=>{
  setState("busy");
  try{await save(mail,tel);setState("saved")}catch{setState("failed")}
 };
 return <details className="pn-fold"><summary>{t("Get updates by email or WhatsApp","ईमेल या व्हाट्सऐप पर सूचना पाएँ","ईमेल किंवा व्हॉट्सॲपवर सूचना मिळवा")}</summary>
  <form onSubmit={e=>{e.preventDefault();void send(email.trim(),phone)}}>
   <label>{t("Email","ईमेल","ईमेल")}<input type="email" maxLength={160} autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)}/></label>
   <label>{t("WhatsApp number (10 digits)","व्हाट्सऐप नंबर (10 अंक)","व्हॉट्सॲप क्रमांक (10 अंक)")}<input inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} autoComplete="tel-national" value={phone} onChange={e=>setPhone(e.target.value.replace(/\D/g,""))}/></label>
   <label><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> {t("Send me case updates here. Messages carry only the report number.","मुझे यहाँ सूचना भेजें। संदेश में केवल शिकायत क्रमांक होता है।","मला येथे सूचना पाठवा. संदेशात फक्त तक्रार क्रमांक असतो.")}</label>
   <div className="rv-flex">
    <button type="submit" disabled={!consent||(!email.trim()&&!phone)||state==="busy"}>{t("Save","सहेजें","जतन करा")}</button>
    {subscribed&&<button type="button" disabled={state==="busy"} onClick={()=>void send("","")}>{t("Stop updates","सूचना बंद करें","सूचना बंद करा")}</button>}
   </div>
  </form>
  <p role="status">{state==="failed"?t("Could not save. Try again.","सहेज नहीं सके।","जतन झाले नाही."):state==="saved"||subscribed?t("Your preference is saved.","आपकी पसंद सहेजी गई।","तुमची निवड जतन केली."):""}</p>
 </details>
}

type Estimate={manual?:boolean;category:string;place:string;urgency:string;confidence:number;missing:string[]};
export function DraftCheck({text,t,choose,access,auto,selected,name,ready}:{name?:string;ready?:boolean;selected?:string;auto:boolean;text:string;t:Copy;choose:(id:string)=>void;access?:string}){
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
 useEffect(()=>{
   if(auto&&estimate?.category&&!selected&&!estimate.manual)choose(estimate.category);
 },[auto,estimate,selected,choose]);
 async function check(){
   setBusy(true);
   try{set(await api<Estimate>({op:"draft",description:text},undefined,undefined,undefined,access))}
   catch{set(null)}
   finally{setBusy(false)}
 }
 return <div className="pn-controls" aria-live="polite">
   {!estimate&&<button type="button" disabled={busy} onClick={check}>
     {busy?t("Checking…","जाँच जारी…","तपासत आहे…"):t("Check my draft","एआई से जाँचें","एआयने तपासा")}</button>}
   {estimate===null||estimate?.manual?<small>{t("Choose a category for officer review.","अधिकारी समीक्षा के लिए श्रेणी चुनें।","अधिकाऱ्याच्या तपासणीसाठी वर्ग निवडा.")}</small>
    :estimate&&<div>
      <strong>{t("Suggested changes","सुझाव","सूचना")}</strong>
      <p>{[catalogLabel(t,estimate.category,selected===estimate.category&&name?name:t("Suggested category","सुझाई श्रेणी","सुचवलेला वर्ग")),estimate.place].filter(Boolean).join(" · ")}</p>
      <small>{t("Estimated urgency","अनुमानित तात्कालिकता","अंदाजित तातडी")} · {({
        LOW:t("Low","कम","कमी"), MEDIUM:t("Medium","मध्यम","मध्यम"),
        HIGH:t("High","उच्च","उच्च"), CRITICAL:t("Critical","अत्यंत गंभीर","अत्यंत गंभीर")
      } as Record<string,string>)[estimate.urgency]??estimate.urgency}</small>
      {!ready&&estimate.missing.length>0&&<p>{t("Please clarify","जानकारी दें","माहिती द्या")} · {estimate.missing.join(", ")}</p>}
      {selected!==estimate.category&&<button type="button" onClick={()=>choose(estimate.category)}>{t("Use category","श्रेणी चुनें","वर्ग वापरा")}</button>}
    </div>}
 </div>;
}
