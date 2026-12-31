"use client";
import {useState,useEffect} from "react";
import {api,type Copy} from "../resolution/model";
import type {Attachment} from "../citizen/evidence";
import {reportFields} from "@/lib/engines/report-chat";

type Props={file:Attachment;index:number;change:React.Dispatch<React.SetStateAction<Attachment[]>>;category:string;text:string;t:Copy;access?:string};
export function Check({file,index,change,category,text,t,access}:Props){
 const [busy,wait]=useState(false);
 const [error,fail]=useState(false);
 if(!category||text.trim().length<5||reportFields(text,"",category).restricted)return null;
 const context=category+" "+text.trim();
 const result=file.checkedFor===context?file.assessment:undefined;
 async function check(){
  wait(true);fail(false);
  try{
   const x=await api<NonNullable<Attachment["assessment"]>>({op:"draft",description:text,visual:{category,src:file.src,language:t("en","hi","mr")}},undefined,AbortSignal.timeout(25000),undefined,access);
   if(!x.signature)throw Error();
   change(old=>old.map(item=>item.src===file.src?{...item,assessment:x,checkedFor:context}:item));
  }catch{fail(true)}finally{wait(false)}
 }
 return <div className="pn-fold" role="status">
 <strong>{t("File","फ़ाइल","फाइल")} {index+1} · {t("AI check","एआई अनुमान","एआय अंदाज")}</strong>
 {result?<p>{result.reason} {result.state!=="related"&&t("Replace this file or submit for human review.","फ़ाइल बदलें या मानव समीक्षा के लिए भेजें।","फाइल बदला किंवा मानवी तपासणीसाठी पाठवा.")}</p>:<>
 <p>{t("AI checks your report and the whole file, including sound. Remove private details first.","एआई शिकायत और आवाज़ सहित पूरी फ़ाइल जाँचेगा। निजी जानकारी हटा दें।","एआय तक्रार व आवाजासह संपूर्ण फाइल तपासेल. खाजगी माहिती काढा.")}</p>
 <button type="button" disabled={busy} onClick={()=>void check()}>{busy?"…":t("Check attachment","प्रमाण जाँचें","पुरावा तपासा")}</button>
 {error&&<p>{t("No assessment. You can still submit.","जाँच नहीं हुई। फिर भी दर्ज करें।","तपासणी झाली नाही. तरीही नोंदवा.")}</p>}</>}
 </div>
}
type Notice={report:string;checks:{state:string;reason:string}[]};
export function EvidenceNotices({access,t,report}:{access?:string;t:Copy;report?:string}){
 const [rows,set]=useState<Notice[]>([]);
 useEffect(()=>{
  const ctrl=new AbortController();
  api<Notice[]>({op:"draft",description:"inbox",notices:true},undefined,ctrl.signal,undefined,access)
   .then(x=>{if(!ctrl.signal.aborted&&Array.isArray(x))set(x)}).catch(()=>{});
  return ()=>ctrl.abort();
 },[access]);
 const notices=rows.filter(r=>!report||report===r.report).flatMap(r=>r.checks.flatMap((x,i)=>x.state==="related"||(!report&&x.state==="unchecked")?[]:[{...x,report:r.report,index:i+1}]));
 if(!notices.length)return null;
 return <details className="pc-options pc-notices" open={!!report}>
 <summary>{t("Attachments for review","समीक्षा के लिए फ़ाइलें","तपासणीसाठी फाइल")} · {notices.length}</summary>
 {notices.map(x=><aside key={x.report+"-"+x.index} className="pn-fold">
 <strong>{x.report} · {t("File","फ़ाइल","फाइल")} {x.index}</strong>
 <p>{x.state==="unchecked"?t("This file was not checked by AI.","एआई ने फ़ाइल नहीं जाँची।","एआयने ही फाइल तपासली नाही."):t("AI check","एआई जाँच","एआय तपासणी")+" · "+x.reason}</p>
 </aside>)}
 <p>{t("Your report was received. An officer can review the attachment.","आपकी शिकायत मिली। अधिकारी फ़ाइल देख सकते हैं।","तक्रार मिळाली. अधिकारी फाइल तपासू शकतात.")}</p>
 </details>
}
