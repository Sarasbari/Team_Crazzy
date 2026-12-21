"use client";
import { caseHeading } from "@/lib/i18n/catalog";
import {useState} from "react";
import {Bars} from "../showcase/navigation";
import {caption,type Screen} from "../showcase/screens";

import {actions,CaseActions} from "./actions";
import {GeoMap} from "./geo";
import {SiteView} from "./site";
import {Timeline} from "./citizen";
import {Briefing} from "./briefing";
import {SystemHealth} from "./health";
import {date,word,type Copy,type Desk,type Row,type Catalog} from "./model";
import {ReportPager} from "../ui/report-pager";

export const stages:Partial<Record<Screen,string>>={
  incoming:"ASSIGNED",return:"ASSIGNED",allocate:"ACKNOWLEDGED",blocked:"BLOCKED",reassign:"BLOCKED",
  quality:"QUALITY",inspect:"QUALITY",sendBack:"QUALITY",askDetails:"ROUTING",route:"ROUTING",verify:"VERIFY",
  appeals:"APPEAL",returned:"RETURNED",submitted:"QUALITY",notes:"STARTED",photos:"STARTED",
  submit:"STARTED",checklist:"STARTED",site:"ALLOCATED",
};
const commands:Partial<Record<Screen,string>>={
  askDetails:"ASK",route:"ASSIGN",return:"RETURN",verify:"VERIFY",rework:"REWORK",allocate:"ALLOCATE",
  reassign:"ALLOCATE",inspect:"QUALITY_OK",sendBack:"SEND_BACK",photos:"PHOTO",block:"BLOCK",notes:"SUBMIT",submit:"SUBMIT",escalate:"ESCALATE",
};
type Props={screen:Screen;desk:Desk;t:Copy;catalog:Catalog;selected:string;select:(id:string)=>void;
 reload:()=>void;dirty:(v:boolean)=>void;safe:()=>boolean;page:number;size:number;move:(page:number,size:number)=>void;
 search:string;find:(s:string)=>void};
function WorkChecklist({row,t}:{row:Row;t:Copy}){
 const storageKey="visit:"+row.job+":"+row.report;
 const [done,set]=useState<boolean[]>(()=>{
   try{
     const value=JSON.parse(sessionStorage.getItem(storageKey)??"null");
     if(Array.isArray(value)&&value.length===3&&value.every(b=>typeof b==="boolean"))return value;
   }catch{/* Storage may be disabled */}
   return [false,false,false];
 });
 function toggle(index:number){
   const value=done.map((v,k)=>index===k?!v:v);
   set(value);
   try{sessionStorage.setItem(storageKey,JSON.stringify(value))}catch{/* Keep the active view usable */}
 }
 return <section className="js-profile"><h3>{caption("checklist",t)} · {row.report}</h3>
 {[t("Check site access","स्थल तक पहुँच जाँचें","स्थळी पोहोच तपासा"),t("Complete work","काम पूरा करें","काम पूर्ण करा"),t("Check the result","परिणाम जाँचें","परिणाम तपासा")].map((label,i)=>
 <label key={i}><input type="checkbox" checked={done[i]} onChange={()=>toggle(i)}/>{label}</label>)}
 <progress max={3} value={done.filter(Boolean).length}/><small>{t("Visit checklist · this tab","स्थानीय जाँच सूची","स्थानिक तपासणी यादी")}</small></section>
}
export function DeskPage({desk:d,t,catalog,screen:s,selected,select,reload,dirty,safe,page,size,move,search,find}:Props){
 const language=t("en","hi","mr") as "en"|"hi"|"mr";
 const command=commands[s];
 const items=d.cases.filter(x=>{
   if(command)return actions(d,x).includes(command);
   if(s==="escalations")return x.escalated;
   if(s==="cleanup")return x.category==="C007"&&x.department==="D003";
   if(s==="map")return x.hasSite&&!x.protected;
   return true;
 });
 const row=items.find(x=>x.report===selected)??items[0];
 const branch=(id:string)=>catalog.departments.find(x=>x.id===id)?.name??(id==="Routing"?t("Routing","विभाग चयन","विभाग निवड"):id);
 const totals=d.performance??[];
 if(s==="profile"||s==="officerProfile")return <section className="js-home"><div className="pc-district" aria-hidden/><div><h2>{d.person}</h2>
  <strong>{word(t,d.role)} · {d.district}</strong><p>{branch(d.department)}</p>
  {d.memberships.filter(m=>m.active).map(m=><p key={m.id}>{word(t,m.role)} · {m.department?branch(m.department):m.district}</p>)}</div></section>;
 if(s==="health")return <SystemHealth t={t}/>;
 if(s==="team")return <section className="rv-card">
  <h3>{t("Active jobs per worker","प्रति कर्मचारी सक्रिय काम","प्रति कर्मचारी सक्रिय कामे")}</h3>
  <Bars items={d.roster.filter(m=>m.active&&m.role==="worker"&&d.loads?.[m.id]!==undefined).map(m=>[m.person,d.loads![m.id]!])}/></section>;
 if(s==="departments"||s==="reports"||s==="performance"||s==="departmentReport"||s==="insights"){
  return <section className="rv-card"><h3>{s==="performance"?t("Closed (%)","बंद (%)","बंद (%)"):t("Cases","शिकायतें","तक्रारी")}</h3>
    <Bars items={totals.length?totals.map(m=>[branch(m.unit),s==="performance"?Math.round(100*m.closed/(m.total||1)):m.total]):Object.entries(d.counts??{}).map(([k,v])=>[word(t,k),v])}/>
    {totals.map(m=><div className="js-brief" key={m.unit}><strong>{branch(m.unit)}</strong><span>{word(t,"CLOSED")} · {m.closed}/{m.total}</span><span>{t("Overdue","विलंबित","मुदत संपली")} · {m.overdue}</span></div>)}
    {!totals.length&&<Briefing t={t} catalog={catalog} desk={d} selected={selected} open={id=>{if(safe())find(id)}}/>}
  </section>
 }
 if(["publish","notices","moderation","residence","incidents"].includes(s)){
   const office=s==="incidents";
   return <section className="rv-card"><h3>{t("Authorised access","अधिकृत प्रवेश","अधिकृत प्रवेश")}</h3>
    <p>{office?t("Open the district console to review and group related reports.","संबंधित शिकायतें जिला कक्ष में देखें।","संबंधित तक्रारी जिल्हा कक्षात पहा."):
    t("Sign in with your authorised Google account to manage village content or review residence requests.","गाँव के लिए अधिकृत Google खाते से प्रवेश करें।","गावासाठी अधिकृत Google खात्याने प्रवेश करा.")}</p>
    <a className="nv-link" href={"/?desk="+s+"&lang="+language}>{caption(s,t)} ↗</a>
   </section>
 }
 return <>
  {s==="district"&&<section className="rv-card">{d.hotspots?.length?<GeoMap spots={d.hotspots} t={t}/>:<Bars items={totals.map(m=>[branch(m.unit),m.total])}/>}</section>}
  <div className="rv-layout">
    <section className="rv-card sd-queue">
      <input type="search" aria-label={t("Search","खोजें","शोधा")} placeholder={t("Search by ID","क्रमांक खोजें","क्रमांक शोधा")} value={search} onChange={e=>{if(safe())find(e.target.value)}}/>
      {items.map(x=><button className="rv-result" key={x.report} aria-pressed={row===x} onClick={()=>{if(!safe())return;select(x.report);if(innerWidth<900)requestAnimationFrame(()=>document.getElementById("js-selected")?.focus())}}>
       <code>{x.report}</code><strong>{caseHeading(t,x)}</strong><span>{word(t,x.stage)} · {date(x.due,t)}</span>
      </button>)}
      {!items.length&&<p>{t("No matching reports on this page.","इस पृष्ठ पर कोई शिकायत नहीं।","या पानावर तक्रारी नाहीत.")}</p>}
      <ReportPager lang={language} total={d.total} size={size} page={page} onPage={n=>{if(safe())move(n,size)}} onSize={n=>{if(safe())move(1,n)}}/>
    </section>
    {row&&<div id="js-selected" tabIndex={-1} key={row.report+":"+row.revision} className="js-focused">
      {s==="map"?<SiteView report={row.report} t={t}/>:["journey","history","jobHistory","submitted"].includes(s)?
        <section className="rv-card"><h3>{row.report} · {caseHeading(t,row)}</h3><Timeline row={row} t={t}/></section>:
        <>{s==="checklist"&&<WorkChecklist key={row.job??row.report} t={t} row={row}/>}
          <CaseActions desk={d} row={row} catalog={catalog} t={t} reload={reload} dirty={dirty} initial={command}/></>}
    </div>}
  </div>
 </>
}
