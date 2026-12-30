"use client";
import {useEffect,useRef,useState} from "react";
import {relevantTurns,type Exchange} from "@/lib/engines/dialogue";
import {Check} from "./evidence-check";
import {api,type Copy} from "../resolution/model";
import {suggestCategory} from "./desk-notes";
import {reportFields} from "@/lib/engines/report-chat";
import type {Attachment} from "../citizen/evidence";
import {catalogLabel} from "@/lib/i18n/catalog";

// What a burst or leaking pipe does is the same failure, not a second report.
const effects:Record<string,string[]>={C003:["C004","C027"]};

export function splitIssues(text:string){
 const parts=text.split(/(?:\s+(?:and also|also|and|आणि|और|तसेच|plus)\s+|[।.!?;]\s*|\n+)/iu).map(x=>x.trim()).filter(Boolean);
 const items:{body:string;category:string}[]=[];
 let prefix="";
 for(const part of parts){
  const id=/^(Location|Since|Impact|स्थान|ठिकाण|शुरुआत|सुरुवात|प्रभाव|परिणाम):/.test(part)?undefined:suggestCategory(part);
  const last=items.at(-1);
  if(id&&last?.category!==id&&!effects[last?.category??""]?.includes(id)&&!(last&&/because|due to|caus(?:ing|es)|as a result|जिससे|त्यामुळे/i.test(part))){
    items.push({body:prefix+part,category:id});prefix="";
  }else if(last)last.body+="\n"+part;
  else prefix+=part+" ";
 }
 return items.length>1?items:[];
}
export type Issue={hint?:string;body:string;category:string;receipt?:string;secret?:string};
type Props={initial?:Issue[];turns:Exchange[];update:React.Dispatch<React.SetStateAction<Attachment[]>>;text:string;t:Copy;files:Attachment[];catalog:{id:string;name:string}[];language:string;demo?:boolean;access?:string;protectedVoice:boolean;merge:()=>void;pending:boolean};
export function Issues({initial,turns,update,text,t,files,catalog,language,demo,access,protectedVoice,merge,pending}:Props){
 const [items,set]=useState<Issue[]>(()=>initial??splitIssues(text));
 const [owners,assign]=useState(new Map<string,number>());
 const [busy,wait]=useState(false);
 const [error,fail]=useState("");
 const [locked,lock]=useState<number[]>([]);
 const keys=useRef(new Map<number,{key:string;secret:string;report?:string}>());
 const [same,share]=useState(false);
 const location=reportFields(items[0]?.body??"").location;
 const edit=(i:number,patch:Partial<Issue>)=>set(old=>old.map((x,j)=>j===i?{...x,...patch}:x));
 const description=(item:Issue,i:number)=>item.body+(same&&i&&location&&!reportFields(item.body).location?"\nLocation: "+location:"");
 const ready=files.every((_,k)=>owners.get(files[k]!.src)!==undefined)&&!pending&&!busy;
 async function send(indices:number[]){
  if(!ready||!indices.length||!window.confirm(indices.map(i=>catalogLabel(t,items[i]!.category,catalog.find(c=>c.id===items[i]!.category)?.name)+"\n"+description(items[i]!,i)).join("\n\n")+"\n\n"+t("Confirm submission?","दर्ज करें?","नोंदवायचे?")))return;
  wait(true);fail("");
  try{
   for(const i of indices){
    const item=items[i]!;
    if(item.receipt)continue;
    const issue=description(item,i);
    const id=keys.current.get(i)??{key:crypto.randomUUID(),secret:crypto.randomUUID().replaceAll("-","")+crypto.randomUUID().replaceAll("-",""),report:undefined};
    keys.current.set(i,id);
    lock(Array.from(keys.current.keys()));
    const attachments=files.filter((_,k)=>owners.get(files[k]!.src)===i);
    const input={category:item.category,attachments,dialogue:protectedVoice?[]:relevantTurns(turns,issue)};
    if(!demo&&!id.report){
     const response=await fetch("/api/v1/grievances",{method:"POST",headers:{"content-type":"application/json","x-receipt-token":id.secret,"x-citizen-confirmed":"1","Idempotency-Key":id.key,...(access?{authorization:"Bearer "+access}:{}),...(protectedVoice?{"x-protected-dictation":"1"}:{})},
      body:JSON.stringify({complaint_text:issue,language:language+"-IN",broad_location_taluka:null,broad_location_locality:null})});
     if(!response.ok)throw Error();
     id.report=(await response.json()).grievance_id;
    }
    if(!demo){
      const response=await fetch("/api/v1/grievances/"+id.report+"/analyze",{method:"POST",headers:{"x-receipt-token":id.secret,"x-citizen-category":item.category}});
      if(!response.ok)throw Error();
    }
    const result=await api<{report:string}>(demo?{...input,op:"demo_intake",confirmed:true,description:issue,language,key:id.key,protect:protectedVoice}:{...input,op:"enroll",report:id.report},id.secret,undefined,undefined,access);
    edit(i,{receipt:result.report,secret:id.secret});
   }
  }catch{fail(t("Submission incomplete. Retry outstanding reports only.","बाकी शिकायतें फिर भेजें।","उर्वरित तक्रारी पुन्हा पाठवा."))}
  finally{wait(false)}
 }
 const open=items.flatMap((x,i)=>x.receipt?[]:[i]);
 return <section className="pc-issues">
  <h2>{t("Your reports","आपकी शिकायतें","तुमच्या तक्रारी")} · {items.length}</h2>
  <p>{t("Check the locations, then send one report or all of them.","हर शिकायत का स्थान जाँचें।","प्रत्येक तक्रारीचे ठिकाण तपासा.")}</p>
  {!locked.length&&<button type="button" onClick={merge}>{t("Keep as one report","एक ही समस्या","एकच समस्या")}</button>}
  {location&&items.slice(1).some(x=>!reportFields(x.body).location)&&!items.some(x=>reportFields(x.body,"",x.category).restricted)&&<label><input type="checkbox" disabled={!!locked.length} checked={same} onChange={e=>share(e.target.checked)}/>{t("Use the same location","एक ही स्थान","एकच ठिकाण")} · {location}</label>}
  {files.map((_,k)=><label key={k}>{t("File","फ़ाइल","फाइल")} {k+1}<select disabled={busy||!!items[owners.get(files[k]!.src)??-1]?.receipt} value={owners.get(files[k]!.src)??""} onChange={e=>{assign(new Map(owners).set(files[k]!.src,Number(e.target.value)))}}>
   <option value="" disabled>{t("Choose report","शिकायत चुनें","तक्रार निवडा")}</option>
   {items.map((x,i)=><option disabled={!!x.receipt} key={i} value={i}>{i+1} · {catalogLabel(t,x.category,catalog.find(c=>c.id===x.category)?.name)}</option>)}</select></label>)}
  {items.map((x,i)=><article key={i} className="pn-fold">
   <strong>{i+1} · {catalogLabel(t,x.category,catalog.find(c=>c.id===x.category)?.name)}</strong>
   {x.receipt?<><p className="pn-stamp">{x.receipt}</p><details><summary>{t("Save private code","निजी कोड","खाजगी कोड")}</summary><code style={{overflowWrap:"anywhere"}}>{x.secret}</code></details></>:<>
    {x.hint&&<small>{x.hint}</small>}
    <textarea aria-label={t("Report","शिकायत","तक्रार")+" "+(i+1)} disabled={busy||locked.includes(i)} maxLength={1950} value={x.body} onChange={e=>edit(i,{body:e.target.value})}/>
    <details className="pc-options"><summary>{t("More options","और विकल्प","आणखी पर्याय")}</summary>
    <select aria-label={t("Type of problem","समस्या का प्रकार","समस्येचा प्रकार")+" "+(i+1)} disabled={busy||locked.includes(i)} value={x.category} onChange={e=>edit(i,{category:e.target.value})}>{catalog.map(c=><option key={c.id} value={c.id}>{catalogLabel(t,c.id,c.name)}</option>)}</select></details>
    {!protectedVoice&&files.map((file,index)=>owners.get(file.src)===i&&<Check key={index} file={file} index={index} change={update} category={x.category} text={description(x,i)} t={t} access={access}/>)}
    {!locked.includes(i)&&<div className="pc-chips">
     {!reportFields(description(x,i)).since&&[t("Today","आज","आज"),t("Yesterday","कल","काल"),t("Three days","तीन दिन","तीन दिवस")].map(value=><button type="button" key={value} disabled={busy} onClick={()=>edit(i,{body:x.body+"\n"+t("Since","शुरुआत","सुरुवात")+": "+value})}>{value}</button>)}
     {!reportFields(description(x,i)).location&&<small>{t("Add a village or landmark to this report.","गाँव या आसपास की जगह लिखें।","गाव किंवा जवळची खूण लिहा.")}</small>}
    </div>}
    <small>{[reportFields(description(x,i)).location,reportFields(description(x,i)).since].filter(Boolean).join(" · ")}</small>
    <button type="button" disabled={!ready||x.body.trim().length<5} onClick={()=>void send([i])}>{t("Submit report","दर्ज करें","नोंदवा")} {i+1}</button>
   </>}
  </article>)}
  {error&&<p role="alert">{error}</p>}
  {!!open.length&&<button className="rv-primary" type="button" disabled={!ready||open.some(i=>items[i]!.body.trim().length<5)} onClick={()=>void send(open)}>{busy?"…":t("Review and submit","जाँचें और दर्ज करें","तपासा व नोंदवा")} · {open.length}</button>}
 </section>
}

export type Conversation={issues:Issue[];reply:string;ready:boolean;suggestions:string[]};
export function useAutoCategory(text:string,choose:(v:string)=>void,enabled:boolean,language:string,previous:string,access?:string){
 const [result,set]=useState<{text:string;answer?:Conversation}>();
 const active=enabled&&!!text.trim()&&!reportFields(text,"",suggestCategory(text)).restricted;
 const current=active&&result?.text===text?result:undefined;
 useEffect(()=>{
  if(!text.trim())return;
  const ctrl=new AbortController();
  const timer=setTimeout(async()=>{
   if(!active){choose(suggestCategory(text)??"");return}
   let answer:Conversation|undefined;
   try{
    const v=await api<Conversation>({op:"draft",description:text,conversation:{language,previous:previous.slice(0,400)}},undefined,ctrl.signal,undefined,access);
    if(v.issues?.length)answer=v;
   }catch{/* Keep the original text and allow review after a provider failure. */}
   if(ctrl.signal.aborted)return;
   choose(answer?.issues[0]?.category??suggestCategory(text)??"");
   set({text,answer});
  },active?350:60);
  return ()=>{clearTimeout(timer);ctrl.abort()};
 },[text,choose,active,language,previous,access]);
 return {answer:current?.answer,pending:active&&!current,failed:active&&!!current&&!current.answer};
}
