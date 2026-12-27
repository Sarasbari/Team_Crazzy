"use client";
import {useEffect,useState} from "react";
import {Send,FilePenLine} from "lucide-react";
import {reportedImpact} from "@/lib/engines/impact";
import {type Copy,word,date} from "../resolution/model";
import {catalogLabel} from "@/lib/i18n/catalog";

export function suggestCategory(text:string) {
  const rules:[string,RegExp][]=[
    ["C010",/exposed wire|live wire|खुली तार|उघडी तार/i],
    ["C005",/dirty water|contaminated water|दूषित पाणी|गंदा पानी/i],
    ["C003",/pipe.*(leak|burst)|पाईप.*फुट|पाइप.*टूट/i],
    ["C004",/water supply|no water|पाणी|पानी/i],
    ["C001",/pothole|road damage|खड्ड|गड्ढ/i],
    ["C008",/drain|गटार|नाली/i],
    ["C007",/garbage|dumping|कचरा/i],
    ["C009",/street ?light|पथदिव/i]
  ];
  return rules.find(([,pattern])=>pattern.test(text))?.[0];
}

type DraftProps={text:string;t:Copy;change:(text:string)=>void;limit:number;site?:string;category?:string;choose?:(id:string)=>void};
export function Conversation({text,t,change,limit,site,category,choose}:DraftProps){
  const [answer,setAnswer]=useState("");
  const [last,setLast]=useState("");
  const [question,ask]=useState("");
  const place=t("Which village, ward or landmark?","गाँव, वार्ड या पहचान बताएं।","गाव, प्रभाग किंवा खूण सांगा.");
  const reach=t("How many people or households are affected, if known?","कितने लोग या घर प्रभावित हैं?","किती लोक किंवा घरे प्रभावित आहेत?");
  const duration=t("When did this start?","यह कब शुरू हुआ?","हे कधी सुरू झाले?");
  const prompt=!site && !/(Location|स्थान|ठिकाण):/.test(text) ? place : !reportedImpact(text)&&!/(Impact|प्रभाव|परिणाम):/.test(text)?reach:!/(Since|शुरुआत|सुरुवात):/.test(text)?duration:"";
  const q=question||prompt;
  const label=q===place?t("Location","स्थान","ठिकाण"):q===reach?t("Impact","प्रभाव","परिणाम"):t("Since","शुरुआत","सुरुवात");
  const value=text.trim()+"\n"+label+": "+answer.trim();
  const suggestion=suggestCategory(text);
  if(!text.trim())return <div className="pn-caption">{t("Start with your own words.","अपने शब्दों में बताएं।","तुमच्या शब्दांत लिहा.")}</div>;
  return <div className="pn-dialogue">
    {last&&text.includes(last)&&<div className="pn-answer">{last}</div>}
    {suggestion&&choose&&suggestion!==category&&<button type="button" onClick={()=>choose(suggestion)}>
      {t("Use suggested category","सुझाया वर्ग चुनें","सुचवलेला वर्ग निवडा")} · {catalogLabel(t,suggestion,suggestion)}</button>}
    {q?<><label>{q}
      <input value={answer} ref={node=>node?.setCustomValidity(answer.trim()?t("Add the reply or clear it.","उत्तर जोड़ें या हटाएँ।","उत्तर जोडा किंवा काढा."):"")} maxLength={Math.max(0,limit-text.length-q.length-2)}
        onChange={e=>{ask(q);setAnswer(e.target.value)}} placeholder={t("Optional reply","वैकल्पिक उत्तर","ऐच्छिक उत्तर")}
        onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();e.currentTarget.parentElement?.nextElementSibling?.querySelector("button")?.click()}}}/>
    </label>
    <div className="pn-controls"><button type="button" disabled={!answer.trim()||value.length>limit}
      onClick={()=>{change(value);setLast(answer);setAnswer("");ask("")}}><Send size={15}/>{t("Add reply","उत्तर जोड़ें","उत्तर जोडा")}</button>
      <small>{t("Add your reply before submitting.","दर्ज करने से पहले उत्तर जोड़ें।","नोंदवण्यापूर्वी उत्तर जोडा.")}</small></div></>:
      <span>{t("Check your draft below.","मसौदा जाँचें।","मसुदा तपासा.")}</span>}
  </div>
}

export function DraftNote({text,category,t,site,name}:{name?:string;text:string;category?:string;t:Copy;site?:string}){
 const impact=reportedImpact(text);
 const id=category||suggestCategory(text);
 const urgent=/(exposed wire|live wire|flood|immediate danger|धोका|खतरा|पूर)/i.test(text);
 return <aside className="pn-fold">
   <div className="pn-controls"><strong><FilePenLine size={16}/> {t("Your report","आपकी शिकायत","तुमची तक्रार")}</strong>
     <span className="pn-stamp">{t("Private draft","निजी मसौदा","खाजगी मसुदा")}</span></div>
   <p><strong>{id?catalogLabel(t,id,name||id):t("Category pending","वर्ग लंबित","वर्ग प्रलंबित")}</strong></p>
   {text.split("\n").slice(1).filter(x=>/^(Location|स्थान|ठिकाण|Since|शुरुआत|सुरुवात|Impact|प्रभाव|परिणाम):/.test(x)).map((x,i)=><p key={i}>{x}</p>)}
   {site&&<p>{site}</p>}
   {impact&&<p>{t("Reported impact","बताया गया प्रभाव","नोंदवलेला परिणाम")} · <mark>{impact.count} {impact.unit==="households"?t("households","घर","घरे"):t("people","लोग","लोक")}</mark></p>}
   <small>{t("Suggested urgency","अनुमानित तात्कालिकता","सुचवलेली तातडी")} · {urgent?t("Immediate review","तत्काल समीक्षा","तातडीची तपासणी"):impact&&impact.count>=100?t("Elevated","उच्च","उच्च"):t("Check at review","समीक्षा आवश्यक","तपासणी आवश्यक")}</small>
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
