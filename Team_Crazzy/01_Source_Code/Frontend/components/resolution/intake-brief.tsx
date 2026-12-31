import {useState} from "react";
import {redactContacts} from "@/lib/privacy/redact";
import {api} from "./model";
import type {Copy,Row} from "./model";

/** What the citizen said, shown once. The AI summary and the conversation open on request. */
export function IntakeBrief({row,t,member}:{row:Row;t:Copy;member:string}){
 const [brief,set]=useState<{summary:string;verify:string;quotes:string[]}>();
 const [busy,wait]=useState(false);
 const [failed,fail]=useState(false);
 const [thread,show]=useState(false);
 async function summarize(){
  wait(true);fail(false);
  try{
   set(await api({op:"staff_chat",brief:true,report:row.report,member,revision:row.revision,question:"Summarize",history:[],language:t("en","hi","mr")}));
  }catch{fail(true)}finally{wait(false)}
 }
 const text=row.description||row.dialogue?.filter(x=>x.speaker==="citizen").map(x=>x.body).join("\n")||"";
 const talk=row.protected?[]:row.dialogue??[];
 if(!text&&!talk.length)return null;
 return <section className="oc-block">
  <h3>{t("What the citizen said","नागरिक ने क्या बताया","नागरिकाने काय सांगितले")} <small>· {t("not verified","अपुष्ट","अपुष्ट")}</small></h3>
  {text&&<blockquote dir="auto">{redactContacts(text)}</blockquote>}
  {!!talk.length&&<div className="rv-flex">
   {!brief&&<button type="button" disabled={busy} onClick={()=>void summarize()}>{busy?"…":t("Summarize with AI","एआई से सारांश बनाएँ","एआय सारांश तयार करा")}</button>}
   <button type="button" aria-expanded={thread} onClick={()=>show(!thread)}>{thread?t("Hide conversation","बातचीत छिपाएँ","संवाद लपवा"):t("Show conversation","बातचीत देखें","संवाद पहा")} ({talk.length})</button>
  </div>}
  {brief&&<div className="pc-summary" role="status">
   <strong>AI · {t("Unverified summary","अपुष्ट सारांश","अपुष्ट सारांश")}</strong>
   <p>{brief.summary}</p><p><b>{t("Verify","जाँचें","तपासा")}</b> · {brief.verify}</p>
   {brief.quotes.map((q,i)=><blockquote key={i} dir="auto">“{q}”</blockquote>)}
  </div>}
  {failed&&<p role="status">{t("Summary unavailable. Read the conversation.","मूल संवाद पढ़ें।","मूळ संवाद पाहा.")}</p>}
  {thread&&<div className="oc-thread">{talk.map((x,i)=><p key={i} data-who={x.speaker} dir="auto">
   <b>{x.speaker==="assistant"?"Nivaran":t("Citizen","नागरिक","नागरिक")} {x.via==="voice"?" · "+t("Voice","आवाज़","आवाज"):""}</b>
   <small> · {new Date(x.at).toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit",timeZone:"Asia/Kolkata"})} IST</small><br/>{x.body}
  </p>)}</div>}
 </section>
}
