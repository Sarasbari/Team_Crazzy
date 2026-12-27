"use client";
import {useState} from "react";
import {type Copy, type Row, word,date} from "../resolution/model";
import {catalogLabel} from "@/lib/i18n/catalog";

// All answers are derived from the already-authorized receipt. Questions stay in memory.
export function ReceiptQuestions({row,t}:{row:Row;t:Copy}){
 const [input,change]=useState("");
 const [asked,ask]=useState("");
 const status=t("Where is my report?","स्थिति क्या है?","तक्रारीची स्थिती काय?");
 const owner=t("Who has it?","किस विभाग के पास है?","कोणत्या विभागाकडे आहे?");
 const when=t("When did it change?","आखिरी अपडेट कब हुआ?","शेवटचा बदल कधी झाला?");
 const last=row.timeline?.at(-1);
 const answer=()=>{
   if(/dispute|reopen|not fixed|unresolved|फिर खोल|आक्षेप|सुटले नाही|हल नहीं/i.test(asked))
     return ["CLOSED","RESPONSE"].includes(row.stage)?
       t("Explain the problem below and select the unresolved or appeal option. A question alone does not reopen a case.","नीचे कारण लिखकर आपत्ति दर्ज करें। केवल सवाल से मामला नहीं खुलता।","खाली कारण लिहून आक्षेप नोंदवा. फक्त प्रश्नाने तक्रार पुन्हा उघडत नाही."):
       t("The report is still active.","शिकायत सक्रिय है।","तक्रार सुरू आहे.");
   if(asked===owner||/who|department|विभाग|किसके|कोणाकडे/i.test(asked))
     return row.protected?t("Protected review","सुरक्षित समीक्षा","संरक्षित तपासणी"):row.department?catalogLabel(t,row.department,row.department):t("District office","जिला कार्यालय","जिल्हा कार्यालय");
   if(asked===when||/last|update|बदल|कब|कधी/i.test(asked))
     return last?word(t,last.stage)+" · "+date(last.at,t)+" IST":t("No update recorded.","अपडेट नहीं है।","नोंद उपलब्ध नाही.");
   if(asked===status||/status|where|track|स्थिति|स्थिती|कुठे/i.test(asked))return row.report+" · "+word(t,row.stage);
   return t("I can check status, department or last update.","स्थिति, विभाग या आखिरी अपडेट पूछें।","स्थिती, विभाग किंवा शेवटचा बदल विचारा.");
 };
 return <details className="pn-dialogue">
   <summary>{t("Ask about this report","इस शिकायत के बारे में पूछें","या तक्रारीबद्दल विचारा")}</summary>
   <div className="pn-controls">{[status,owner,when].map(q=><button type="button" key={q} onClick={()=>ask(q)}>{q}</button>)}</div>
   <div aria-live="polite">{asked&&<><div className="pn-answer">{asked}</div><p>{answer()}</p></>}</div>
   <form onSubmit={e=>{e.preventDefault();ask(input.trim());change("")}}>
     <input aria-label={status} placeholder={status} value={input} maxLength={180} onChange={e=>change(e.target.value)}/>
     <button disabled={!input.trim()}>{t("Ask","पूछें","विचारा")}</button>
   </form>
 </details>
}
