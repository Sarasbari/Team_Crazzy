import {reportFields} from "@/lib/engines/report-chat";
import {useState} from "react";
import {api} from "./model";
import type {Copy,Row} from "./model";

export function IntakeBrief({row,t,member}:{row:Row;t:Copy;member:string}){
 const [brief,set]=useState<{summary:string;verify:string;quotes:string[]}>();
 const [busy,wait]=useState(false);
 const [failed,fail]=useState(false);
 async function summarize(){
  wait(true);fail(false);
  try{
   set(await api({op:"staff_chat",brief:true,report:row.report,member,revision:row.revision,question:"Summarize",history:[],language:t("en","hi","mr")}));
  }catch{fail(true)}finally{wait(false)}
 }
 if(row.protected||(!row.dialogue?.length&&!row.assessments?.length))return null;
 const text=row.description||row.dialogue?.filter(x=>x.speaker==="citizen").map(x=>x.body).join("\n")||"";
 const {location,since,impact}=reportFields(text);
 return <section className="pn-fold pc-brief">
  <strong>{t("Citizen account · Unverified","नागरिक का विवरण · अपुष्ट","नागरिकाचे म्हणणे · अपुष्ट")}</strong>
  <p>{text.split("\n")[0]?.slice(0,180)}{text.split("\n")[0]!.length>180?"…":""}</p>
  <p>{[location||row.location,since,impact&&impact.count+" "+(impact.unit==="households"?t("households","घर","घरे"):t("people","लोग","लोक"))].filter(Boolean).join(" · ")}</p>
  {row.assessments?.map((x,i)=><p key={i}>{t("File","फ़ाइल","फाइल")} {i+1} · {x.state==="unchecked"?t("Manual review","मानव समीक्षा","मानवी तपासणी"):"AI · "+x.reason}</p>)}
  {!!row.dialogue?.length&&(brief?<div className="pc-summary" role="status">
   <strong>AI · {t("Unverified summary","अपुष्ट सारांश","अपुष्ट सारांश")}</strong>
   <p>{brief.summary}</p><p><b>{t("Verify","जाँचें","तपासा")}</b> · {brief.verify}</p>
   {brief.quotes.map((q,i)=><blockquote key={i} dir="auto">“{q}”</blockquote>)}
  </div>:<button type="button" disabled={busy} onClick={()=>void summarize()}>{busy?"…":t("Summarize with AI","एआई से सारांश बनाएँ","एआय सारांश तयार करा")}</button>)}
  {failed&&<p role="status">{t("Summary unavailable. Read the excerpts.","मूल संवाद पढ़ें।","मूळ संवाद पाहा.")}</p>}
  {!!row.dialogue?.length&&<details><summary>{t("Conversation excerpts","बातचीत के अंश","संवादाचे उतारे")} · {row.dialogue.length}</summary>
   <div className="pc-thread">{row.dialogue.map((x,i)=><p key={i} data-who={x.speaker} dir="auto">
    <b>{x.speaker==="assistant"?"Nivaran":t("Citizen","नागरिक","नागरिक")} {x.via==="voice"?" · "+t("Voice","आवाज़","आवाज"):""}</b>
    <small> · {new Date(x.at).toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit",timeZone:"Asia/Kolkata"})} IST</small><br/>{x.body}
   </p>)}</div></details>}
 </section>
}
