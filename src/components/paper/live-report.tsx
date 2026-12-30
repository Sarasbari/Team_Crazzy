"use client";
import {useEffect} from "react";
import {Check,Circle,FilePenLine,TriangleAlert,Volume2} from "lucide-react";
import {reportFields} from "@/lib/engines/report-chat";
import {reportChecklist,urgencyAlert,type ChecklistItem,type UrgencyAlert} from "@/lib/engines/report-guide";
import {catalogLabel} from "@/lib/i18n/catalog";
import type {Copy} from "../resolution/model";

type Props={
 text:string;t:Copy;site:string;category:string;attached:number;
 catalog:{id:string;name:string}[];
};

export function LiveReport({text,t,site,category,attached,catalog}:Props){
 const fields=reportFields(text,site,category);
 const alert=urgencyAlert(text);
 const items=reportChecklist(fields,category,attached);
 const done=items.filter(x=>x.done).length;
 const name=category?catalogLabel(t,category,catalog.find(c=>c.id===category)?.name):"";
 const labels:Record<ChecklistItem["key"],string>={
  problem:t("Problem","समस्या","समस्या"),location:t("Location","स्थान","ठिकाण"),since:t("Since","कब से","कधीपासून"),
  impact:t("People affected","प्रभावित लोग","प्रभावित लोक"),evidence:t("Photo or video","फोटो या वीडियो","फोटो किंवा व्हिडिओ"),
 };
 const values:Record<ChecklistItem["key"],string|undefined>={
  problem:name||undefined,location:fields.location,since:fields.since,
  impact:fields.impact?fields.impact.count+" "+(fields.impact.unit==="households"?t("households","घर","घरे"):t("people","लोग","लोक")):undefined,
  evidence:attached?t("Attached","जोड़ा गया","जोडले")+" · "+attached:undefined,
 };
 const tips:Record<UrgencyAlert,string>={
  wire:t("Stay well away from the wire and keep others back.","तार से दूर रहें और दूसरों को भी रोकें।","तारेपासून दूर राहा आणि इतरांनाही थांबवा."),
  gas:t("Move away, and do not light a flame or use switches nearby.","वहाँ से हटें, आग या स्विच न जलाएँ।","तिथून दूर व्हा, आग किंवा स्विच लावू नका."),
  fire:t("Move to safety first.","पहले सुरक्षित जगह जाएँ।","आधी सुरक्षित ठिकाणी जा."),
  flood:t("Do not walk into fast or deep water.","तेज़ या गहरे पानी में न जाएँ।","वेगवान किंवा खोल पाण्यात जाऊ नका."),
  fall:t("Keep people away from the spot.","लोगों को उस जगह से दूर रखें।","लोकांना त्या जागेपासून दूर ठेवा."),
 };
 const readAloud=()=>{
  if(!window.speechSynthesis)return;
  window.speechSynthesis.cancel();
  const parts=[text,...items.filter(x=>values[x.key]).map(x=>labels[x.key]+": "+values[x.key])];
  const speech=new SpeechSynthesisUtterance(parts.join(". "));
  speech.lang=t("en-IN","hi-IN","mr-IN");
  window.speechSynthesis.speak(speech);
 };
 useEffect(()=>()=>window.speechSynthesis?.cancel(),[]);
 return <aside className="pn-fold pc-live" aria-label={t("Your report","आपकी शिकायत","तुमची तक्रार")}>
  <div className="pn-controls"><strong><FilePenLine size={16}/> {t("Your report","आपकी शिकायत","तुमची तक्रार")}</strong><span className="pn-stamp">{t("Private draft","निजी मसौदा","खाजगी मसुदा")}</span></div>
  {!text.trim()?<p>{t("Your answers will appear here. You can edit them before sending.","आपके जवाब यहाँ दिखेंगे। भेजने से पहले आप उन्हें बदल सकते हैं।","तुमची उत्तरे इथे दिसतील. पाठवण्यापूर्वी तुम्ही ती बदलू शकता.")}</p>:<>
   {alert&&<div className="pc-urgent" role="alert"><TriangleAlert size={18}/><p><b>{t("This may be urgent","यह ज़रूरी हो सकता है","हे तातडीचे असू शकते")}</b>{tips[alert]} {t("Sending a report does not call emergency services. Dial 112 if anyone is in danger.","शिकायत भेजने से आपात सेवा नहीं बुलाई जाती। खतरा हो तो 112 पर कॉल करें।","तक्रार पाठवल्याने आपत्कालीन सेवा येत नाही. धोका असल्यास 112 वर कॉल करा.")}</p></div>}
   <ul>{items.map(x=><li key={x.key} data-done={x.done}>{x.done?<Check size={15}/>:<Circle size={15}/>}<span>{labels[x.key]}</span><b dir="auto">{values[x.key]??t("Not yet","अभी नहीं","अजून नाही")}</b></li>)}</ul>
   <small>{done} / {items.length} {t("details collected","जानकारी मिली","माहिती मिळाली")}</small>
   <button type="button" onClick={readAloud}><Volume2 size={16}/>{t("Read my report aloud","मेरी शिकायत सुनाएँ","माझी तक्रार ऐकवा")}</button>
  </>}
 </aside>;
}
