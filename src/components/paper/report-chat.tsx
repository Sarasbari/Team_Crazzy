"use client";
import {useState,type ReactNode} from "react";
import {Send,MessagesSquare} from "lucide-react";
import {reportFields} from "@/lib/engines/report-chat";
import {catalogLabel} from "@/lib/i18n/catalog";
import type {Copy} from "../resolution/model";

export function ReportChat({text,t,limit,site,category,change,choose,suggestion,children,attached,protect,check,skips,onSkip}:{
 text:string;t:Copy;limit:number;site?:string;category?:string;change:(v:string)=>void;
 choose?:(v:string)=>void;suggestion?:string;children?:ReactNode;attached?:number;protect?:boolean;check?:(v:string)=>void;skips?:string[];onSkip?:(values:string[])=>void;
}){
 const [reply,set]=useState("");
 const [local,skip]=useState<string[]>([]);
 const skipped=skips??local;
 const fields=reportFields(text,site,category||suggestion,skipped);
 const questions={
  start:t("What happened? Type or speak in your own words.","क्या हुआ? लिखें या बोलें।","काय झाले? लिहा किंवा बोला."),
  location:t("Which village, ward or landmark?","गाँव, वार्ड या पहचान बताएं।","गाव, प्रभाग किंवा खूण सांगा."),
  since:t("When did this start?","यह कब शुरू हुआ?","हे कधी सुरू झाले?"),
  impact:t("How many people or households are affected?","कितने लोग या घर प्रभावित हैं?","किती लोक किंवा घरे प्रभावित आहेत?"),
  extra:t("Anything else? Check the draft before confirming.","कुछ और? दर्ज करने से पहले मसौदा देखें।","आणखी काही? नोंदणीपूर्वी मसुदा तपासा.")
 };
 const labels={start:"",location:t("Location","स्थान","ठिकाण"),since:t("Since","शुरुआत","सुरुवात"),impact:t("Impact","प्रभाव","परिणाम"),extra:""};
 const step=fields.next;
 const next=[text.trim(),(labels[step]?labels[step]+": ":"")+reply.trim()].filter(Boolean).join("\n");
 const send=()=>{
  if(!reply.trim()||next.length>limit)return;
  change(next);set("");check?.(next);
 };
 const restricted=fields.restricted||protect;
 return <section className="pc-chat">
  <strong><MessagesSquare size={18}/> {t("Report assistant","शिकायत सहायक","तक्रार सहाय्यक")}</strong>
  {text.trim()&&<div className="pc-thread">{text.split("\n").filter(Boolean).map((line,i)=><p key={i} dir="auto">{line}</p>)}</div>}
  <div className="pc-prompt" aria-live="polite">
    {questions[step]}
    {restricted?<small>{t("Keep your distance. Leave out names and identifying media.","सुरक्षित रहें। नाम और पहचान वाली तस्वीरें न दें।","सुरक्षित रहा. नावे आणि ओळख दाखवणारी दृश्ये देऊ नका.")}</small>:
     fields.evidence!=="none"&&!!text.trim()&&(!attached?<small>{fields.evidence==="flow"?
       t("Have a photo or short video showing the flow?","बहाव का फोटो या छोटा वीडियो है?","प्रवाहाचा फोटो किंवा छोटा व्हिडिओ आहे का?"):
       t("Have a photo of the affected spot?","स्थान का फोटो है?","त्या ठिकाणाचा फोटो आहे का?")} {t("Optional. Use existing files without faces or number plates.","वैकल्पिक। चेहरे या नंबर प्लेट न दिखाएँ।","ऐच्छिक. चेहरे किंवा नंबर प्लेट दाखवू नका.")}</small>:
       <small>{t("Files attached","फाइलें जोड़ीं","फाइल जोडल्या")} · {attached}</small>)}
  </div>
  {suggestion&&choose&&suggestion!==category&&<button type="button" onClick={()=>choose(suggestion)}>{t("Use suggested category","सुझाया वर्ग चुनें","सुचवलेला वर्ग निवडा")} · {catalogLabel(t,suggestion,suggestion)}</button>}
  <div className="pc-compose-line">
    <input aria-label={questions[step]} placeholder={t("Type a message…","संदेश लिखें…","संदेश लिहा…")} value={reply}
      ref={el=>el?.setCustomValidity(reply.trim()?t("Send or clear this message first.","संदेश भेजें या हटाएँ।","संदेश पाठवा किंवा हटवा."):"")}
      onChange={e=>set(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();send()}}}/>
    <button type="button" disabled={!reply.trim()||next.length>limit} onClick={send}><Send size={16}/>{t("Send","भेजें","पाठवा")}</button>
  </div>
  {reply.trim()&&next.length>limit&&<small role="alert">{t("Shorten your message","संदेश छोटा करें","संदेश लहान करा")} · {next.length}/{limit}</small>}
  {labels[step]&&<button type="button" disabled={!!reply.trim()} onClick={()=>(onSkip??skip)([...skipped,step])}>{t("Skip this question","आगे बढ़ें","प्रश्न वगळा")}</button>}
  {children}
  {children&&text.trim()&&<button type="button" className="pc-jump" onClick={e=>{
    e.currentTarget.form?.querySelector<HTMLElement>(".pj-evidence")?.scrollIntoView({block:"start"});
  }}>{t("Review draft and files","मसौदा और फाइलें देखें","मसुदा आणि फाइल पहा")} ↓</button>}
 </section>
}
