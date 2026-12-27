"use client";
import {publicLabel} from "../citizen/public-label";
import {useState,useEffect} from "react";
import {trainingHeaders,type Copy,type Catalog,type Row} from "./model";
import {Village} from "../citizen/village";
import {Residence} from "../citizen/residence";

import type {Screen} from "../showcase/screens";

type Review={deadline?:{event:string;count:number;delivery:string};narration?:string;fallback?:boolean;reason?:string;
 retrieval?:{id:string;similarity:number}[];proposal?:{id:string;intervention:string};trace?:string;rules?:string[];assessment?:{confidence:number;sentiment?:string;summary:string};archive?:{id:string;similarity:number}[];department:string;incident?:string;ai:boolean;suggestion:string|null;
 sla:{risk_band:string;resolved_sample_size:number;open_backlog:number;p75_resolution_days:number};
 related:{id:string;daysDiff:number;scoreTotal:number;status:string}[]};
type Incident={id:string;locality:string;category:string;reports:string[]};

async function tool<T>(name:string,input:object,signal?:AbortSignal):Promise<T>{
 const response=await fetch("/training/"+name,{method:"POST",headers:{"content-type":"application/json",...trainingHeaders()},body:JSON.stringify(input),signal});
 if(!response.ok)throw Error();
 return response.json();
}

export function RoutingReview({row,t,catalog}:{row:Row;t:Copy;catalog:Catalog}){
 const [data,set]=useState<Review>();
 const [error,fail]=useState(false);
 const [busy,wait]=useState(false);
 const [ai,generated]=useState(false);
 async function load(link?:string,model=false){
   if(busy)return;
   wait(true);fail(false);
   try{set(await tool<Review>("review",{report:row.report,link,ai:model}));generated(model)}
   catch{fail(true)}
   finally{wait(false)}
 }
 return <section className="pc-review">
 <button type="button" disabled={busy} onClick={()=>load()}>{t("Review routing and deadline","विभाग और समय सीमा जाँचें","विभाग आणि मुदत तपासा")}</button>
 {error&&<p role="alert">{t("Review unavailable. Check the case manually.","मैन्युअल जाँच करें।","स्वतः तपासा.")}</p>}
 {data&&<div className="pn-fold">
 <b>{t("Why this route?","यह विभाग क्यों?","हा विभाग का?")} · {publicLabel(t,row.category)} → {publicLabel(t,data.department)} · {row.days} {t("days","दिन","दिवस")}</b>
 {data.deadline&&<p role="status">{t("Deadline alerts in demo","डेमो में समय सीमा अलर्ट","डेमोमधील मुदतीच्या सूचना")} · {data.deadline.count}</p>}
 {data.narration&&<p><b>{data.fallback?t("Policy summary","नीति सारांश","धोरण सारांश"):t("AI rationale · Unverified","एआई विवरण · अपुष्ट","एआय स्पष्टीकरण · अप्रमाणित")}</b> {data.narration}</p>}
 {!!data.retrieval?.length&&<details><summary>{t("Similar cases","समान शिकायतें","समान तक्रारी")}</summary>
 {data.retrieval.map(r=><p key={r.id}>{r.id} · {Math.round(r.similarity*100)}%</p>)}</details>}
 <details><summary>{t("Decision record","निर्णय का विवरण","निर्णयाचा तपशील")}</summary>
 <p>{data.reason} · {data.rules?.join(" · ")}</p>
 {data.deadline&&<p>{t("Simulated delivery","डेमो संदेश","डेमो संदेश")} · {data.deadline.event} · {data.deadline.delivery}</p>}
 {data.trace&&<a href={data.trace} target="_blank" rel="noreferrer">{t("View decision trace","निर्णय का विवरण","निर्णयाचा तपशील")} ↗</a>}
 </details>
 {data.proposal&&<p>{t("Review this past intervention before acting","कार्रवाई से पहले पुराना उपाय जाँचें","कारवाईपूर्वी हा पूर्वीचा उपाय तपासा")} · {data.proposal.id} · {data.proposal.intervention}</p>}
 {data.assessment?<p>{t("AI estimate · Unverified","एआई अनुमान · अपुष्ट","एआय अंदाज · अप्रमाणित")} · {Math.round(data.assessment.confidence*100)}% · {data.assessment.sentiment} · {data.assessment.summary}</p>:
 <p>{t("Training match only. Model confidence and sentiment unavailable.","प्रशिक्षण मिलान। एआई अनुमान उपलब्ध नहीं।","सरावातील जुळणी. एआय अंदाज उपलब्ध नाही.")}</p>}
 {data.archive?.length?<details><summary>{t("Other possible matches","जिला संग्रह · शब्द समानता","जिल्हा संग्रह · शब्द साम्य")}</summary>
 {data.archive.map(c=><p key={c.id}>{c.id} · {Math.round(c.similarity*100)}%</p>)}</details>:null}
 <p><strong>{t("Delay risk","समय सीमा जोखिम","मुदतीचा धोका")} {data.sla.risk_band}</strong> · {data.sla.resolved_sample_size} {t("resolved","हल","निकाली")} · {data.sla.open_backlog} {t("open","खुले","खुल्या")}</p>
 {data.suggestion&&<p>{ai?"AI":t("Closest historical category","मिलती हुई श्रेणी","जुळणारी श्रेणी")} · {catalog.categories.find(c=>c.id===data.suggestion)?.name??data.suggestion}</p>}
 {data.ai&&<button type="button" disabled={busy} onClick={()=>load(undefined,true)}>{t("Ask AI to check the category","एआई से श्रेणी जाँचें","एआयने प्रकार तपासा")}</button>}
 <p>{t("Possible repeats in this locality within 90 days. Linking keeps each receipt separate.","90 दिनों के संभावित दोहराव। रसीदें अलग रहेंगी।","९० दिवसांतील संभाव्य पुनरावृत्ती. पावत्या स्वतंत्र राहतील.")}</p>
 {data.incident&&<strong>{data.incident}</strong>}
 {data.related.length===0&&<p>{t("No matches","कोई मेल नहीं","जुळणारे अहवाल नाहीत")}</p>}
 {data.related.map(r=><div className="rv-flex" key={r.id}><code>{r.id}</code><span>{r.status} · {Math.round(100*r.scoreTotal)}% {t("similarity","समानता","साम्य")}</span>
 <button type="button" disabled={busy} onClick={()=>{if(confirm(t("Link these reports?","जोड़ें?","जोडायचे?")+" "+row.report+" + "+r.id))void load(r.id)}}>{t("Link reports","शिकायतें जोड़ें","तक्रारी जोडा")}</button></div>)}
 </div>}
 </section>
}

function Incidents({t,open}:{t:Copy;open:(id:string)=>void}){
 const [groups,set]=useState<Incident[]>();
 const [error,fail]=useState(false);
 useEffect(()=>{const ctrl=new AbortController();tool<Incident[]>("incidents",{},ctrl.signal).then(set).catch(()=>{if(!ctrl.signal.aborted)fail(true)});return ()=>ctrl.abort()},[]);
 return <section className="rv-card">{error?<p role="alert">{t("Refresh to retry","फिर प्रयास करें","पुन्हा प्रयत्न करा")}</p>:groups?.length===0?<p>{t("Select a report in the queue and check routing to link possible repeats.","सूची में शिकायत चुनकर दोहराव जाँचें।","यादीत तक्रार निवडून पुनरावृत्ती तपासा.")}</p>:!groups?"…":groups.map(g=><div className="rv-flex" key={g.id}><strong>{g.id} · {g.locality} · {g.category}</strong>{g.reports.map(id=><button key={id} onClick={()=>open(id)}>{id}</button>)}</div>)}</section>
}

export function StaffDestination({screen,t,back,open}:{screen:Screen;t:Copy;back:()=>void;open:(id:string)=>void}){
 if(screen==="incidents")return <Incidents t={t} open={open}/>;
 if(screen==="residence")return <section className="pc-book"><Residence token="training" t={t}/></section>;
 return <Village t={t} token="training" initialPlace={{taluka:"Nanded",locality:"CIDCO"}} ask={false}
 initialTab={screen==="publish"?"new":screen==="moderation"?"work":"all"} back={back} report={back}/>;
}
